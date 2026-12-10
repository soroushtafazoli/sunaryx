using Sunaryx.Application.Abstractions;
using Sunaryx.Domain.Devices;

namespace Sunaryx.Application.Devices;

/// <summary>Use case: the inverter, logger and other devices as last reported by the source.</summary>
public sealed class GetDevicesHandler(ITelemetryReader reader)
{
    public Task<IReadOnlyList<Device>> HandleAsync(CancellationToken cancellationToken = default) =>
        reader.GetDevicesAsync(cancellationToken);
}

/// <summary>Use case: alarms that started in a period, newest first.</summary>
public sealed class GetAlarmsHandler(ITelemetryReader reader, TimeProvider time)
{
    public const int MaxDays = 400;

    public Task<IReadOnlyList<Alarm>> HandleAsync(DateTimeOffset? from, DateTimeOffset? to, bool activeOnly, CancellationToken cancellationToken = default)
    {
        var end = to ?? time.GetUtcNow().AddMinutes(1);
        return reader.GetAlarmsAsync(from ?? end.AddDays(-30), end, activeOnly, cancellationToken);
    }
}

/// <summary>Use case: the owner saw an alarm. Returns false when it does not exist.</summary>
public sealed class AcknowledgeAlarmHandler(ITelemetryStore store, TimeProvider time)
{
    public Task<bool> HandleAsync(string alarmId, CancellationToken cancellationToken = default) =>
        store.AcknowledgeAlarmAsync(alarmId, time.GetUtcNow(), cancellationToken);
}
