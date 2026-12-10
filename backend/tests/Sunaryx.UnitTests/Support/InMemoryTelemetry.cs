using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Live;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.UnitTests.Support;

/// <summary>
/// Dictionary-backed stand-in for the database so Application logic can be tested without Postgres. It keeps the
/// semantics the real store promises (newer-only snapshots, a missing day never replaces a real one, acknowledgements survive
/// upserts); the real store is covered by the integration tests.
/// </summary>
internal sealed class InMemoryTelemetry(Plant plant) : ITelemetryStore, ITelemetryReader
{
    public LiveSnapshot? Latest { get; set; }
    public Dictionary<DateTimeOffset, PowerFrame> Frames { get; } = [];
    public Dictionary<DateOnly, EnergyDay> Days { get; } = [];
    public Dictionary<DateTimeOffset, Outage> Outages { get; } = [];
    public Dictionary<string, Alarm> Alarms { get; } = [];
    public List<Device> Devices { get; } = [];

    public Task<bool> SaveSnapshotAsync(LiveSnapshot snapshot, CancellationToken cancellationToken = default)
    {
        if (Latest is not null && Latest.Frame.Timestamp >= snapshot.Frame.Timestamp)
        {
            return Task.FromResult(false);
        }

        Latest = snapshot;
        Frames[snapshot.Frame.Timestamp.ToUniversalTime()] = snapshot.Frame;
        Days[plant.LocalDate(snapshot.Frame.Timestamp)] = new EnergyDay(plant.LocalDate(snapshot.Frame.Timestamp), snapshot.Today);
        return Task.FromResult(true);
    }

    public Task UpsertFramesAsync(IReadOnlyCollection<PowerFrame> frames, CancellationToken cancellationToken = default)
    {
        foreach (var f in frames)
        {
            Frames[f.Timestamp.ToUniversalTime()] = f;
        }

        return Task.CompletedTask;
    }

    public Task UpsertDaysAsync(IReadOnlyCollection<EnergyDay> days, CancellationToken cancellationToken = default)
    {
        foreach (var d in days)
        {
            if (!d.IsMissing || !Days.ContainsKey(d.Date))
            {
                Days[d.Date] = d;
            }
        }

        return Task.CompletedTask;
    }

    public Task UpsertDevicesAsync(IReadOnlyCollection<Device> devices, CancellationToken cancellationToken = default)
    {
        Devices.Clear();
        Devices.AddRange(devices);
        return Task.CompletedTask;
    }

    public Task UpsertAlarmsAsync(IReadOnlyCollection<Alarm> alarms, CancellationToken cancellationToken = default)
    {
        foreach (var a in alarms)
        {
            Alarms[a.Id] = a with { AcknowledgedAt = Alarms.GetValueOrDefault(a.Id)?.AcknowledgedAt };
        }

        return Task.CompletedTask;
    }

    public Task UpsertOutagesAsync(IReadOnlyCollection<Outage> outages, CancellationToken cancellationToken = default)
    {
        foreach (var o in outages)
        {
            Outages[o.Start.ToUniversalTime()] = o;
        }

        return Task.CompletedTask;
    }

    public Task<bool> AcknowledgeAlarmAsync(string alarmId, DateTimeOffset at, CancellationToken cancellationToken = default)
    {
        if (!Alarms.TryGetValue(alarmId, out var alarm))
        {
            return Task.FromResult(false);
        }

        Alarms[alarmId] = alarm with { AcknowledgedAt = alarm.AcknowledgedAt ?? at };
        return Task.FromResult(true);
    }

    public Task<LiveSnapshot?> GetLatestSnapshotAsync(CancellationToken cancellationToken = default) => Task.FromResult(Latest);

    public Task<IReadOnlyList<PowerFrame>> GetFramesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<PowerFrame>>(Frames.Values.Where(f => f.Timestamp >= from && f.Timestamp < to).OrderBy(f => f.Timestamp).ToList());

    public Task<IReadOnlyList<EnergyDay>> GetDaysAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<EnergyDay>>(Days.Values.Where(d => d.Date >= from && d.Date <= to).OrderBy(d => d.Date).ToList());

    public Task<DateOnly?> GetFirstDayAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult(Days.Count == 0 ? null : (DateOnly?)Days.Keys.Min());

    public Task<IReadOnlyList<Device>> GetDevicesAsync(CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<Device>>(Devices.ToList());

    public Task<IReadOnlyList<Alarm>> GetAlarmsAsync(DateTimeOffset from, DateTimeOffset to, bool activeOnly, CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<Alarm>>(Alarms.Values
            .Where(a => a.StartedAt >= from && a.StartedAt < to && (!activeOnly || a.IsActive))
            .OrderByDescending(a => a.StartedAt).ToList());

    public Task<IReadOnlyList<Outage>> GetOutagesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<Outage>>(Outages.Values
            .Where(o => o.Start < to && (o.End is null || o.End >= from))
            .OrderByDescending(o => o.Start).ToList());

    public Task<Outage?> GetOutageAsync(DateTimeOffset start, CancellationToken cancellationToken = default) =>
        Task.FromResult(Outages.Values.FirstOrDefault(o => o.Start.ToUnixTimeSeconds() == start.ToUnixTimeSeconds()));

    public Task<IReadOnlyList<ReadingPoint>> GetReadingsAsync(ReadingMetric metric, DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyList<ReadingPoint>>([]);
}

internal sealed class InMemorySettings : ISettingsStore
{
    public UserSettings? Stored { get; private set; }

    public Task<UserSettings?> GetAsync(CancellationToken cancellationToken = default) => Task.FromResult(Stored);

    public Task SaveAsync(UserSettings settings, CancellationToken cancellationToken = default)
    {
        Stored = settings;
        return Task.CompletedTask;
    }
}

internal sealed class RecordingNotifier : ILiveNotifier
{
    public List<LiveView> Published { get; } = [];

    public bool Throw { get; set; }

    public Task PublishAsync(LiveView view, CancellationToken cancellationToken = default)
    {
        if (Throw)
        {
            throw new InvalidOperationException("hub is down");
        }

        Published.Add(view);
        return Task.CompletedTask;
    }
}
