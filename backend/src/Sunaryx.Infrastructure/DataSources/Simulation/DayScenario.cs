using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Solar;

namespace Sunaryx.Infrastructure.DataSources.Simulation;

/// <summary>A passing cloud: Gaussian dip in production centred on <see cref="CenterHour"/>.</summary>
internal readonly record struct CloudDip(double CenterHour, double WidthHours, double Depth);

/// <summary>[start, end) in plant-local decimal hours.</summary>
internal readonly record struct HourRange(double Start, double End)
{
    public bool Contains(double hour) => hour >= Start && hour < End;
}

/// <summary>Everything that makes one simulated day different from another. Pure function of (plant, options, date).</summary>
internal sealed record DayScenario(
    DateOnly Date,
    SunTimes Sun,
    double ClearPeakKw,
    double ClipKw,
    double Clearness,
    IReadOnlyList<CloudDip> Dips,
    HourRange? Outage,
    bool HeavyLoad,
    HourRange? Gap,
    bool IsMissingDay)
{
    // Smooth production curve between sunrise and sunset.
    internal const double ShapeExponent = 0.78;
    private static readonly double ShapeIntegral = IntegrateShape();
    private static readonly double[] OutageStarts = [10, 12, 14, 16.5, 16.5, 18.5, 20];
    private static readonly double[] OutageHours = [1.5, 2, 2, 2, 2.5];

    /// <summary>Clear-sky production, before clouds (kW).</summary>
    public double ClearAt(double hour)
    {
        if (!Sun.IsDaylight(hour))
        {
            return 0;
        }

        var x = (hour - Sun.SunriseHour) / Sun.DaylightHours;
        return Math.Min(ClipKw, ClearPeakKw * Math.Pow(Math.Sin(Math.PI * x), ShapeExponent));
    }

    /// <summary>Cloud / temperature factor 0–1.</summary>
    public double SkyFactorAt(double hour)
    {
        var k = Clearness;
        foreach (var dip in Dips)
        {
            var z = (hour - dip.CenterHour) / dip.WidthHours;
            k *= 1 - dip.Depth * Math.Exp(-z * z);
        }

        return k * (0.965 + 0.015 * Math.Sin(hour * 8.3));   // panel temperature ripple
    }

    public static DayScenario Create(Plant plant, SimulatorOptions options, DateOnly date)
    {
        var sun = SolarCalculator.For(plant, date);
        var peak = ClearDayYieldKwh(plant, date) / (sun.DaylightHours * ShapeIntegral);
        var clip = plant.InverterRatedPowerKw * 0.92;

        return options.Mode == SimulatorMode.ReferenceDay
            ? Reference(date, sun, peak, clip)
            : Varied(options, date, sun, peak, clip);
    }

    /// <summary>A deterministic reference day with a scheduled outage and a telemetry gap.</summary>
    private static DayScenario Reference(DateOnly date, SunTimes sun, double peak, double clip) => new(
        date, sun, peak, clip,
        Clearness: 1,
        Dips: [new(10.6, 0.35, 0.10), new(14.2, 0.18, 0.22)],
        Outage: new HourRange(16.5, 18.5),
        HeavyLoad: true,
        Gap: new HourRange(9 + 5 / 60.0, 9 + 50 / 60.0),
        IsMissingDay: false);

    private static DayScenario Varied(SimulatorOptions o, DateOnly date, SunTimes sun, double peak, double clip)
    {
        // System.Random with an explicit seed is stable across .NET versions; HashCode is not (randomised per process)
        var r = new Random(unchecked(o.Seed * 1_000_003 + date.DayNumber));
        double Between(double a, double b) => a + (b - a) * r.NextDouble();

        // ~68 % clear, ~20 % partly cloudy, ~12 % overcast.
        var sky = r.NextDouble();
        var (clearness, dipCount, depth, width) = sky switch
        {
            < 0.68 => (Between(0.96, 1.0), 2, (0.05, 0.22), (0.15, 0.35)),
            < 0.88 => (Between(0.72, 0.90), 4, (0.15, 0.40), (0.20, 0.60)),
            _ => (Between(0.25, 0.55), 3, (0.10, 0.30), (0.30, 0.80)),
        };
        var dips = new CloudDip[dipCount];
        for (var i = 0; i < dipCount; i++)
        {
            dips[i] = new CloudDip(
                Between(sun.SunriseHour + 1.5, sun.SunsetHour - 1.5),
                Between(width.Item1, width.Item2),
                Between(depth.Item1, depth.Item2));
        }

        HourRange? outage = null;
        var heavy = false;
        var outageRoll = r.NextDouble();
        var startPick = r.Next(OutageStarts.Length);
        var lengthPick = r.Next(OutageHours.Length);
        var heavyRoll = r.NextDouble();
        if (outageRoll < o.OutageProbability)
        {
            var start = OutageStarts[startPick];
            outage = new HourRange(start, start + OutageHours[lengthPick]);
            heavy = heavyRoll < o.HeavyLoadProbability;
        }

        HourRange? gap = null;
        var gapRoll = r.NextDouble();
        var gapStart = Math.Round(Between(7, 15) * 12) / 12;           // on a 5-minute boundary
        var gapLength = r.Next(4, 13) * 5 / 60.0;                      // 20–60 min
        if (gapRoll < o.GapProbability)
        {
            gap = new HourRange(gapStart, gapStart + gapLength);
        }

        var missing = r.NextDouble() < o.MissingDayProbability;
        return new DayScenario(date, sun, peak, clip, clearness, dips, outage, heavy, gap, missing);
    }

    /// <summary>
    /// Synthetic clear-day yield, scaled by the configured panel capacity and season.
    /// </summary>
    internal static double ClearDayYieldKwh(Plant plant, DateOnly date)
    {
        var doy = date.DayOfYear;
        var kwhPerKwp = (34.5 + 1.5 * Math.Cos(2 * Math.PI * (doy - 172) / 365.0)) / 5.0;
        return kwhPerKwp * plant.PeakPowerKw;
    }

    private static double IntegrateShape()
    {
        const int n = 2000;
        var sum = 0.0;
        for (var i = 0; i < n; i++)
        {
            sum += Math.Pow(Math.Sin(Math.PI * (i + 0.5) / n), ShapeExponent);
        }

        return sum / n;
    }
}
