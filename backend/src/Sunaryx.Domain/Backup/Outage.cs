using Sunaryx.Domain.Plants;

namespace Sunaryx.Domain.Backup;

/// <summary>
/// A grid outage and how the house got through it. <see cref="End"/> null = ongoing.
/// Energy in kWh, power in W, state of charge in %. <see cref="MinSocPct"/> is null when no frame had a state of charge.
/// </summary>
public sealed record Outage(
    DateTimeOffset Start,
    DateTimeOffset? End,
    double BatteryKwh,
    double SolarKwh,
    double? MinSocPct,
    double PeakLoadW)
{
    public bool IsOngoing => End is null;

    public TimeSpan? Duration => End - Start;

    /// <summary>Everything the house drew during the outage.</summary>
    public double EnergyUsedKwh => BatteryKwh + SolarKwh;
}

/// <summary>How long the battery can carry the house.</summary>
public static class BackupCalculator
{
    /// <summary>
    /// Time until the battery reaches its reserve at a constant <paramref name="loadW"/>, with
    /// <paramref name="solarW"/> covering part of it. Null when the load is fully covered (no limit).
    /// </summary>
    public static TimeSpan? TimeLeft(BatterySpec battery, double socPct, double loadW, double solarW = 0)
    {
        ArgumentNullException.ThrowIfNull(battery);
        var netW = loadW - Math.Max(0, solarW);
        if (netW <= 0)
        {
            return null;
        }

        var hours = battery.UsableKwhAt(socPct) * 1000 / netW;
        return TimeSpan.FromHours(hours);
    }

    /// <summary>Whether the battery alone covers <paramref name="duration"/> at <paramref name="loadW"/>.</summary>
    public static bool Covers(BatterySpec battery, double socPct, double loadW, TimeSpan duration) =>
        TimeLeft(battery, socPct, loadW) is not { } left || left >= duration;
}
