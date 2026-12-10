using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Infrastructure.Storage;

// Table rows (ADR 0003). Persistence shapes only — the domain records are mapped in TelemetryMapper.
// Instants are UTC; plant-local days (DateOnly) are computed by the application with the plant's time zone.

/// <summary>Hypertable <c>power_frames</c>: one inverter sample. A gap is simply a missing row.</summary>
internal sealed class PowerFrameRow
{
    public DateTimeOffset Ts { get; set; }
    public string Source { get; set; } = "";
    public double PvW { get; set; }
    public double? Pv1W { get; set; }
    public double? Pv2W { get; set; }
    public double LoadW { get; set; }
    public double BatteryW { get; set; }
    public double GridW { get; set; }
    public double? SocPct { get; set; }
    public GridState GridState { get; set; }
}

/// <summary>
/// <c>energy_days</c>: the source's counters for one plant day. A day the source has no record for is
/// <see cref="Missing"/> with all totals null (never zeros); a database check keeps the two in step.
/// </summary>
internal sealed class EnergyDayRow
{
    public DateOnly Date { get; set; }
    public string Source { get; set; } = "";
    public bool Missing { get; set; }
    public double? ProductionKwh { get; set; }
    public double? ExportKwh { get; set; }
    public double? ImportKwh { get; set; }
    public double? ConsumptionKwh { get; set; }
    public double? ChargeKwh { get; set; }
    public double? DischargeKwh { get; set; }
    public double? Pv1Kwh { get; set; }
    public double? Pv2Kwh { get; set; }
}

/// <summary>Hypertable <c>readings</c>: slow measurements (grid voltage, temperatures) — ADR 0003's narrow series.</summary>
internal sealed class ReadingRow
{
    public DateTimeOffset Ts { get; set; }
    public string Source { get; set; } = "";
    public ReadingMetric Metric { get; set; }
    public double Value { get; set; }
}

/// <summary><c>outages</c>: derived from the frames by <c>OutageDetector</c>; keyed by the start instant. <see cref="EndTs"/> null = ongoing.</summary>
internal sealed class OutageRow
{
    public string Source { get; set; } = "";
    public DateTimeOffset StartTs { get; set; }
    public DateTimeOffset? EndTs { get; set; }
    public double BatteryKwh { get; set; }
    public double SolarKwh { get; set; }
    public double? MinSocPct { get; set; }
    public double PeakLoadW { get; set; }
}

internal sealed class AlarmRow
{
    public string Source { get; set; } = "";
    public string Id { get; set; } = "";
    public string DeviceId { get; set; } = "";
    public string Code { get; set; } = "";
    public string Message { get; set; } = "";
    public AlarmSeverity Severity { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset? EndedAt { get; set; }
    public DateTimeOffset? AcknowledgedAt { get; set; }
}

internal sealed class DeviceRow
{
    public string Source { get; set; } = "";
    public string Id { get; set; } = "";
    public DeviceKind Kind { get; set; }
    public string Model { get; set; } = "";
    public string? FirmwareVersion { get; set; }
    public DeviceStatus Status { get; set; }
    public DateTimeOffset? LastSeenAt { get; set; }
    public int? SignalStrengthPct { get; set; }
}

/// <summary><c>settings</c>: a key and a JSON document (the owner's settings live under the key <c>user</c>).</summary>
internal sealed class SettingRow
{
    public string Key { get; set; } = "";
    public string Value { get; set; } = "{}";
    public DateTimeOffset UpdatedAt { get; set; }
}

/// <summary><c>live_snapshots</c>: the latest snapshot per source as one JSON document (what <c>GET /live</c> reads).</summary>
internal sealed class LiveSnapshotRow
{
    public string Source { get; set; } = "";
    public DateTimeOffset ObservedAt { get; set; }
    public string Snapshot { get; set; } = "{}";
    public DateTimeOffset UpdatedAt { get; set; }
}
