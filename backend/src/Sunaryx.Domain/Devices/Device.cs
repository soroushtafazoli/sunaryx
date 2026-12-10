namespace Sunaryx.Domain.Devices;

public enum DeviceKind
{
    Inverter,
    /// <summary>The Wi-Fi logger / dongle that uploads inverter data.</summary>
    Collector,
    Battery,
    Meter,
}

public enum DeviceStatus
{
    Online,
    Offline,
    Alarm,
}

/// <param name="SignalStrengthPct">Wi-Fi signal as the source reports it (0–100, not dBm); null if not applicable.</param>
public sealed record Device(
    string Id,
    DeviceKind Kind,
    string Model,
    string? FirmwareVersion,
    DeviceStatus Status,
    DateTimeOffset? LastSeenAt,
    int? SignalStrengthPct);

public enum AlarmSeverity
{
    Info,
    Warning,
    Fault,
}

/// <summary>
/// An alarm or event raised by a device (or detected by Sunaryx). <see cref="EndedAt"/> null = still active.
/// <see cref="AcknowledgedAt"/> is set by the owner in Sunaryx; it is never part of what a data source reports.
/// </summary>
public sealed record Alarm(
    string Id,
    string DeviceId,
    string Code,
    string Message,
    AlarmSeverity Severity,
    DateTimeOffset StartedAt,
    DateTimeOffset? EndedAt,
    DateTimeOffset? AcknowledgedAt = null)
{
    public bool IsActive => EndedAt is null;

    public bool IsAcknowledged => AcknowledgedAt is not null;
}
