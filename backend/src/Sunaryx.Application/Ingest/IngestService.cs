using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Live;
using Sunaryx.Application.Polling;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Sunaryx.Application.Ingest;

/// <summary>What the worker remembers between cycles (in memory: after a restart everything is simply due again).</summary>
public sealed class IngestState
{
    private readonly Dictionary<string, DateTimeOffset> _lastSuccess = [];

    public bool Backfilled { get; set; }

    /// <summary>Plant day of the last successful frames sync; a new day also re-syncs yesterday (its final frames).</summary>
    public DateOnly? FramesDay { get; set; }

    /// <summary>Plant day of the last successful daily-energy sync.</summary>
    public DateOnly? EnergyDay { get; set; }

    public DateTimeOffset? LastPollAt { get; set; }

    public string? LastError { get; set; }

    public bool IsDue(string job, TimeSpan every, DateTimeOffset now) =>
        !_lastSuccess.TryGetValue(job, out var last) || now - last >= every;

    public void MarkDone(string job, DateTimeOffset now) => _lastSuccess[job] = now;
}

/// <summary>
/// The only caller of <see cref="IInverterDataSource"/> (ADR 0001, 0004). One call to <see cref="RunCycleAsync"/> is one
/// wake-up of the worker: poll live, then whatever periodic job is due. A failing job is logged and retried next cycle —
/// it never stops the others, and the data source's own gate keeps retries inside the quota.
/// </summary>
public sealed partial class IngestService(
    IInverterDataSource source,
    ITelemetryStore store,
    ITelemetryReader reader,
    GetLiveSnapshotHandler live,
    ILiveNotifier notifier,
    Plant plant,
    PollingPolicy policy,
    IOptions<IngestOptions> options,
    IngestState state,
    TimeProvider time,
    ILogger<IngestService> logger)
{
    private const string FramesJob = "frames";
    private const string DevicesJob = "devices";
    private const string AlarmsJob = "alarms";
    private readonly IngestOptions _o = options.Value;

    /// <summary>Runs one cycle and returns how long the worker should sleep before the next one.</summary>
    public async Task<TimeSpan> RunCycleAsync(CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var today = plant.LocalDate(now);

        if (!state.Backfilled && await TryAsync("backfill", BackfillAsync, cancellationToken).ConfigureAwait(false))
        {
            state.Backfilled = true;
        }

        await TryAsync("live poll", PollLiveAsync, cancellationToken).ConfigureAwait(false);

        if (state.IsDue(FramesJob, TimeSpan.FromMinutes(_o.FramesSyncMinutes), now)
            && await TryAsync("frames sync", ct => SyncFramesAsync(today, ct), cancellationToken).ConfigureAwait(false))
        {
            state.MarkDone(FramesJob, now);
            state.FramesDay = today;
        }

        if (state.EnergyDay != today
            && await TryAsync("daily energy sync", ct => SyncDailyEnergyAsync(today.AddDays(-2), today, ct), cancellationToken).ConfigureAwait(false))
        {
            state.EnergyDay = today;
        }

        if (state.IsDue(DevicesJob, TimeSpan.FromMinutes(_o.DevicesSyncMinutes), now)
            && await TryAsync("devices sync", SyncDevicesAsync, cancellationToken).ConfigureAwait(false))
        {
            state.MarkDone(DevicesJob, now);
        }

        if (state.IsDue(AlarmsJob, TimeSpan.FromMinutes(_o.AlarmsSyncMinutes), now)
            && await TryAsync("alarms sync", SyncAlarmsAsync, cancellationToken).ConfigureAwait(false))
        {
            state.MarkDone(AlarmsJob, now);
        }

        return policy.IntervalAt(now);
    }

    /// <summary>Fetches the live snapshot, stores it and — when it is new — checks for outages and tells connected browsers.</summary>
    public async Task PollLiveAsync(CancellationToken cancellationToken = default)
    {
        var snapshot = await source.GetLiveAsync(cancellationToken).ConfigureAwait(false);
        state.LastPollAt = time.GetUtcNow();
        if (snapshot is null)
        {
            LogNoSnapshot(source.Name);
            return;
        }

        if (!await store.SaveSnapshotAsync(snapshot, cancellationToken).ConfigureAwait(false))
        {
            LogStaleSnapshot(snapshot.Frame.Timestamp);
            return;
        }

        await RefreshOutagesAsync(null, cancellationToken).ConfigureAwait(false);
        await PublishAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task SyncFramesAsync(DateOnly day, CancellationToken cancellationToken = default)
    {
        // after midnight the last frames of yesterday arrive late: fetch them once more
        var first = state.FramesDay is { } done && done < day ? done : day;
        for (var d = first; d <= day; d = d.AddDays(1))
        {
            var frames = await source.GetFramesAsync(d, cancellationToken).ConfigureAwait(false);
            await store.UpsertFramesAsync(frames, cancellationToken).ConfigureAwait(false);
        }

        await RefreshOutagesAsync(null, cancellationToken).ConfigureAwait(false);
    }

    public async Task SyncDailyEnergyAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
    {
        var days = await source.GetDailyEnergyAsync(from, to, cancellationToken).ConfigureAwait(false);
        var kept = await DropDaysBeforeMonitoringAsync(days, cancellationToken).ConfigureAwait(false);
        await store.UpsertDaysAsync(kept, cancellationToken).ConfigureAwait(false);
    }

    public async Task SyncDevicesAsync(CancellationToken cancellationToken = default)
    {
        var devices = await source.GetDevicesAsync(cancellationToken).ConfigureAwait(false);
        await store.UpsertDevicesAsync(devices, cancellationToken).ConfigureAwait(false);
    }

    public async Task SyncAlarmsAsync(CancellationToken cancellationToken = default)
    {
        var now = time.GetUtcNow();
        var alarms = await source.GetAlarmsAsync(now.AddDays(-_o.AlarmLookbackDays), now.AddMinutes(1), cancellationToken).ConfigureAwait(false);
        await store.UpsertAlarmsAsync(alarms, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// First start: fills the daily energy history and the last few days of frames. Only asks the source for what the store
    /// does not have, so a restart costs (almost) no API calls.
    /// </summary>
    public async Task BackfillAsync(CancellationToken cancellationToken = default)
    {
        var today = plant.LocalDate(time.GetUtcNow());

        if (_o.BackfillEnergyDays > 0)
        {
            var wanted = today.AddDays(-_o.BackfillEnergyDays);
            var first = await reader.GetFirstDayAsync(cancellationToken).ConfigureAwait(false);
            var from = wanted;
            if (first is { } f)
            {
                // days before the first record are "before monitoring": only fill holes after it
                var stored = (await reader.GetDaysAsync(f, today.AddDays(-1), cancellationToken).ConfigureAwait(false)).Select(d => d.Date).ToHashSet();
                from = Enumerable.Range(0, today.DayNumber - f.DayNumber).Select(i => f.AddDays(i)).FirstOrDefault(d => !stored.Contains(d), today);
            }

            if (from < today)
            {
                await SyncDailyEnergyAsync(from, today, cancellationToken).ConfigureAwait(false);
            }
        }

        for (var back = _o.BackfillFrameDays; back >= 1; back--)
        {
            var day = today.AddDays(-back);
            var (start, end) = plant.DayBounds(day);
            if ((await reader.GetFramesAsync(start, end, cancellationToken).ConfigureAwait(false)).Count > 0)
            {
                continue;
            }

            await store.UpsertFramesAsync(await source.GetFramesAsync(day, cancellationToken).ConfigureAwait(false), cancellationToken).ConfigureAwait(false);
        }

        if (_o.BackfillFrameDays > 0)
        {
            await RefreshOutagesAsync(plant.DayBounds(today.AddDays(-_o.BackfillFrameDays)).Start, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>
    /// Re-derives outages from the stored frames (<see cref="OutageDetector"/>) and upserts them. Default window: the last
    /// <see cref="IngestOptions.OutageLookbackHours"/> hours, reaching back to the start of an outage that is still open.
    /// </summary>
    private async Task RefreshOutagesAsync(DateTimeOffset? from, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var start = from ?? now.AddHours(-_o.OutageLookbackHours);
        if (from is null)
        {
            // an outage that is still open may have begun before the window: reach back to its start
            var recent = await reader.GetOutagesAsync(now.AddDays(-7), now.AddMinutes(1), cancellationToken).ConfigureAwait(false);
            foreach (var open in recent.Where(o => o.IsOngoing))
            {
                var reach = open.Start - TimeSpan.FromMinutes(30);
                start = reach < start ? reach : start;
            }
        }

        var frames = await reader.GetFramesAsync(start, now.AddMinutes(1), cancellationToken).ConfigureAwait(false);
        var outages = OutageDetector.Detect(frames, now);
        if (outages.Count > 0)
        {
            await store.UpsertOutagesAsync(outages, cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>
    /// Days before the first day with data are "before monitoring" (the plant was not on the cloud yet), not missing days.
    /// A missing day is only kept after the first real record, in the store or in this batch.
    /// </summary>
    private async Task<IReadOnlyCollection<EnergyDay>> DropDaysBeforeMonitoringAsync(IReadOnlyList<EnergyDay> days, CancellationToken cancellationToken)
    {
        var stored = await reader.GetFirstDayAsync(cancellationToken).ConfigureAwait(false);
        var batch = days.Where(d => !d.IsMissing).Select(d => (DateOnly?)d.Date).Min();
        var first = stored is { } s && batch is { } b ? (s < b ? s : b) : stored ?? batch;
        return first is { } f ? days.Where(d => d.Date >= f).ToList() : [];
    }

    private async Task PublishAsync(CancellationToken cancellationToken)
    {
        try
        {
            if (await live.HandleAsync(cancellationToken).ConfigureAwait(false) is { } view)
            {
                await notifier.PublishAsync(view, cancellationToken).ConfigureAwait(false);
            }
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            LogPublishFailed(ex);
        }
    }

    private async Task<bool> TryAsync(string job, Func<CancellationToken, Task> run, CancellationToken cancellationToken)
    {
        try
        {
            await run(cancellationToken).ConfigureAwait(false);
            return true;
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            state.LastError = $"{job}: {ex.GetType().Name}";
            LogJobFailed(ex, job);
            return false;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "The data source {Source} has not reported a live snapshot yet")]
    private partial void LogNoSnapshot(string source);

    [LoggerMessage(Level = LogLevel.Debug, Message = "Snapshot from {At} is not newer than the stored one (logger offline?)")]
    private partial void LogStaleSnapshot(DateTimeOffset at);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Could not push the new snapshot to connected clients")]
    private partial void LogPublishFailed(Exception exception);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Ingest job '{Job}' failed; it will be retried on the next cycle")]
    private partial void LogJobFailed(Exception exception, string job);
}
