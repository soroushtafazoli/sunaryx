using Sunaryx.Application.Live;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Application.Abstractions;

/// <summary>Which data source the stored data belongs to. Rows from another source (e.g. the Simulator before switching to the real plant) are never mixed in.</summary>
public sealed record ActiveSource(string Name);

/// <summary>
/// Write side of the telemetry store, scoped to the <see cref="ActiveSource"/>. Everything is an idempotent upsert, so
/// re-ingesting the same window is harmless (ADR 0003). Instants are stored in UTC.
/// </summary>
public interface ITelemetryStore
{
    /// <summary>
    /// Stores the snapshot as the latest one, together with its frame, its readings and today's counters.
    /// Returns false (and stores nothing) when it is not newer than what is stored — e.g. the logger is offline and the
    /// source keeps serving its last upload.
    /// </summary>
    Task<bool> SaveSnapshotAsync(LiveSnapshot snapshot, CancellationToken cancellationToken = default);

    Task UpsertFramesAsync(IReadOnlyCollection<PowerFrame> frames, CancellationToken cancellationToken = default);

    /// <summary>A missing day never overwrites a day that has data.</summary>
    Task UpsertDaysAsync(IReadOnlyCollection<EnergyDay> days, CancellationToken cancellationToken = default);

    Task UpsertDevicesAsync(IReadOnlyCollection<Device> devices, CancellationToken cancellationToken = default);

    /// <summary>Keeps the acknowledgement the owner already gave.</summary>
    Task UpsertAlarmsAsync(IReadOnlyCollection<Alarm> alarms, CancellationToken cancellationToken = default);

    /// <summary>Keyed by the outage start: a later run that sees the end of an ongoing outage updates it.</summary>
    Task UpsertOutagesAsync(IReadOnlyCollection<Outage> outages, CancellationToken cancellationToken = default);

    /// <summary>False when no such alarm exists. Acknowledging twice keeps the first time.</summary>
    Task<bool> AcknowledgeAlarmAsync(string alarmId, DateTimeOffset at, CancellationToken cancellationToken = default);
}

/// <summary>Read side of the telemetry store, scoped to the <see cref="ActiveSource"/>. Gaps are returned as gaps.</summary>
public interface ITelemetryReader
{
    Task<LiveSnapshot?> GetLatestSnapshotAsync(CancellationToken cancellationToken = default);

    /// <summary>Frames in [<paramref name="from"/>, <paramref name="to"/>), ordered by time.</summary>
    Task<IReadOnlyList<PowerFrame>> GetFramesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default);

    /// <summary>Stored plant days in [from, to] (inclusive), ordered; days the source reported as missing are <see cref="EnergyDay.Missing"/>. Days never stored are absent.</summary>
    Task<IReadOnlyList<EnergyDay>> GetDaysAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default);

    /// <summary>The first plant day the store has any record of (monitoring start), or null when empty.</summary>
    Task<DateOnly?> GetFirstDayAsync(CancellationToken cancellationToken = default);

    Task<IReadOnlyList<Device>> GetDevicesAsync(CancellationToken cancellationToken = default);

    /// <summary>Alarms that started in [<paramref name="from"/>, <paramref name="to"/>), newest first.</summary>
    Task<IReadOnlyList<Alarm>> GetAlarmsAsync(DateTimeOffset from, DateTimeOffset to, bool activeOnly, CancellationToken cancellationToken = default);

    /// <summary>Outages that overlap [<paramref name="from"/>, <paramref name="to"/>), newest first.</summary>
    Task<IReadOnlyList<Outage>> GetOutagesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default);

    Task<Outage?> GetOutageAsync(DateTimeOffset start, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<ReadingPoint>> GetReadingsAsync(ReadingMetric metric, DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default);
}

/// <summary>Where the owner's settings document lives. Null = never saved (defaults apply).</summary>
public interface ISettingsStore
{
    Task<UserSettings?> GetAsync(CancellationToken cancellationToken = default);

    Task SaveAsync(UserSettings settings, CancellationToken cancellationToken = default);
}

/// <summary>Pushes a freshly stored snapshot to connected browsers (SignalR in the API). Failures must not break ingest.</summary>
public interface ILiveNotifier
{
    Task PublishAsync(LiveView view, CancellationToken cancellationToken = default);
}

/// <summary>Used when nobody listens (tests, worker without a web host).</summary>
public sealed class NullLiveNotifier : ILiveNotifier
{
    public Task PublishAsync(LiveView view, CancellationToken cancellationToken = default) => Task.CompletedTask;
}
