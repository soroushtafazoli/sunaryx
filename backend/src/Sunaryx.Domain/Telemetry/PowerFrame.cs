namespace Sunaryx.Domain.Telemetry;

/// <summary>What the grid connection is doing at a moment.</summary>
public enum GridState
{
    Unknown,
    /// <summary>Selling to the grid.</summary>
    Exporting,
    /// <summary>Buying from the grid.</summary>
    Importing,
    /// <summary>Connected, no meaningful flow.</summary>
    Idle,
    /// <summary>Grid is down; the house runs on battery (+ solar in daytime).</summary>
    Outage,
}

/// <summary>
/// One sample of the plant's power flows. Every data source normalises to these units and signs:
/// power in <b>W</b>, state of charge in <b>%</b>;
/// <see cref="BatteryPowerW"/> &gt; 0 = charging, &lt; 0 = discharging;
/// <see cref="GridPowerW"/> &gt; 0 = exporting (selling), &lt; 0 = importing (buying).
/// Frames are never interpolated: a missing frame is a gap.
/// </summary>
public sealed record PowerFrame(
    DateTimeOffset Timestamp,
    double PvPowerW,
    double? Pv1PowerW,
    double? Pv2PowerW,
    double LoadPowerW,
    double BatteryPowerW,
    double GridPowerW,
    double? BatterySocPct,
    GridState GridState)
{
    /// <summary>Flows smaller than this are treated as zero when classifying the grid state.</summary>
    public const double GridDeadbandW = 20;

    /// <summary>Classifies a grid flow. <paramref name="gridAvailable"/> = false always means an outage.</summary>
    public static GridState ClassifyGrid(double gridPowerW, bool gridAvailable) =>
        !gridAvailable ? GridState.Outage
        : gridPowerW > GridDeadbandW ? GridState.Exporting
        : gridPowerW < -GridDeadbandW ? GridState.Importing
        : GridState.Idle;
}

/// <summary>The latest frame plus today's counters and readings that only the live view needs.</summary>
/// <param name="Frame">Most recent power sample. Its timestamp tells how fresh the data is.</param>
/// <param name="Today">Energy counters since local midnight, as counted by the inverter (trust these over integrated frames).</param>
public sealed record LiveSnapshot(
    PowerFrame Frame,
    EnergyTotals Today,
    double? BatteryTemperatureC,
    double? InverterTemperatureC,
    double? GridVoltageV,
    double? GridFrequencyHz);
