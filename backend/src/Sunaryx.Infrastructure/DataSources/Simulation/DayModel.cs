using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Infrastructure.DataSources.Simulation;

/// <summary>One simulated minute. Power in kW (converted to W at the boundary), SoC as 0–1.</summary>
internal readonly record struct MinuteSample(
    double PvKw,
    double Pv1Kw,
    double Pv2Kw,
    double LoadKw,
    double BatteryKw,
    double GridKw,
    double Soc,
    bool Outage);

/// <summary>Energy counters since local midnight (kWh), like the inverter's daily registers.</summary>
internal readonly record struct Counters(
    double Production, double Export, double Import, double Consumption,
    double Charge, double Discharge, double Pv1, double Pv2)
{
    public Counters Add(in MinuteSample s, double hours) => new(
        Production + s.PvKw * hours,
        Export + Math.Max(0, s.GridKw) * hours,
        Import + Math.Max(0, -s.GridKw) * hours,
        Consumption + s.LoadKw * hours,
        Charge + Math.Max(0, s.BatteryKw) * hours,
        Discharge + Math.Max(0, -s.BatteryKw) * hours,
        Pv1 + s.Pv1Kw * hours,
        Pv2 + s.Pv2Kw * hours);

    public EnergyTotals ToTotals() => new(
        Round(Production), Round(Export), Round(Import), Round(Consumption),
        Round(Charge), Round(Discharge), Round(Pv1), Round(Pv2));

    // inverter registers have 0.01 kWh resolution
    private static double Round(double kwh) => Math.Round(kwh, 2);
}

/// <summary>A whole simulated day at 1-minute resolution.</summary>
/// <param name="Totals">Totals[i] = counters at the start of minute i; Totals[1440] = end of day.</param>
internal sealed record SimulatedDay(DayScenario Scenario, MinuteSample[] Minutes, Counters[] Totals, double? EndSoc);

/// <summary>
/// Port of the T1 prototype simulator (<c>design/zenith-fa/sim.js</c>) to minute steps.
/// <b>export-sale</b>: solar tops up the battery (≤1 kW), the rest is sold; the inverter's own load is a few
/// watts; during an outage the whole house moves onto the inverter's backup port and runs on battery + solar.
/// <b>self-consumption</b>: solar feeds the home first, then the battery, then the grid; battery then grid cover the rest.
/// </summary>
internal static class DayModel
{
    public const int MinutesPerDay = 1440;
    private const double Dt = 1 / 60.0;                 // hours per step

    public static double DefaultStartSoc(PlantProfile profile) => profile == PlantProfile.ExportSale ? 0.97 : 0.31;

    public static SimulatedDay Simulate(Plant plant, DayScenario sc, double startSoc)
    {
        var p = Parameters.For(plant);
        var minutes = new MinuteSample[MinutesPerDay];
        var totals = new Counters[MinutesPerDay + 1];
        var soc = Math.Clamp(startSoc, 0, 1);
        var cap = p.CapacityKwh;

        for (var i = 0; i < MinutesPerDay; i++)
        {
            var h = (i + 0.5) / 60;                        // mid-minute
            var pvAvail = sc.ClearAt(h) * sc.SkyFactorAt(h);
            var down = sc.Outage is { } o && o.Contains(h);
            var room = cap > 0 ? Math.Max(0, (1 - soc) * cap / Dt) : 0;
            var avail = cap > 0 ? Math.Max(0, (soc - p.Reserve) * cap / Dt) : 0;
            double pv, load, batt, grid;

            if (down)
            {
                // off-grid: no export; solar limited to what the house + battery can take
                var demand = plant.Profile == PlantProfile.ExportSale ? HouseLoad(h, sc) : HomeLoad(h);
                var sh = Math.Min(pvAvail, demand);
                var sb = Math.Min(pvAvail - sh, Math.Min(p.ChargeLimitKw, room));
                var bh = Math.Min(demand - sh, Math.Min(p.DischargeLimitKw, avail));
                pv = sh + sb;
                batt = sb - bh;
                load = sh + bh;                             // anything beyond this goes dark
                grid = 0;
            }
            else if (plant.Profile == PlantProfile.ExportSale)
            {
                load = StandbyKw;
                var sh = Math.Min(pvAvail, load);
                var sb = soc < 0.995 ? Math.Max(0, Math.Min(pvAvail - sh, Math.Min(p.ChargeLimitKw, room))) : 0;
                // Simulate a small balancing charge in daylight.
                if (sb == 0 && cap > 0 && pvAvail - sh > 0.3)
                {
                    sb = BalancingKw;
                }

                var sg = Math.Max(0, pvAvail - sh - sb);
                pv = pvAvail;
                // float: a few watts of self-discharge when there is no sun
                batt = sb > 0 ? sb : pvAvail < 0.05 ? -Math.Min(FloatKw, avail) : 0;
                // DC-to-AC conversion loss on grid exports.
                grid = sg * ExportEfficiency - (load - sh);
            }
            else
            {
                load = HomeLoad(h);
                pv = pvAvail;
                var net = pv - load;
                batt = net > 0 ? Math.Min(net, Math.Min(p.ChargeLimitKw, room)) : -Math.Min(-net, Math.Min(p.DischargeLimitKw, avail));
                grid = net - batt;
            }

            batt = Snap(batt);
            grid = Snap(grid);
            var (pv1, pv2) = SplitStrings(pv, h);
            minutes[i] = new MinuteSample(pv, pv1, pv2, load, batt, grid, soc, down);
            totals[i + 1] = totals[i].Add(minutes[i], Dt);
            if (cap > 0)
            {
                soc = Math.Clamp(soc + batt * Dt / cap, 0, 1);
            }
        }

        return new SimulatedDay(sc, minutes, totals, cap > 0 ? soc : null);
    }

    private const double StandbyKw = 0.006;            // inverter self-use on the backup port
    private const double FloatKw = 0.012;
    private const double BalancingKw = 0.08;
    private const double ExportEfficiency = 0.955;

    /// <summary>Whole-house draw — only flows through the inverter during an outage (export plant).</summary>
    private static double HouseLoad(double h, DayScenario sc)
    {
        var l = 0.82 + 0.1 * Math.Sin(h * 4.1) + 0.05 * Math.Sin(h * 13.3 + 2) + 0.35 * Bump(h, 17.3, 21.5);
        if (sc.HeavyLoad && sc.Outage is { } o)
        {
            l += 2.7 * Bump(h, o.Start + 0.8, o.Start + 1.45, 0.05);   // someone switches a heater on mid-outage
        }

        return l;
    }

    /// <summary>Generic household (self-consumption profile): morning, lunch and evening peaks.</summary>
    private static double HomeLoad(double h) =>
        0.34 + 0.05 * Math.Sin(h * 5.3) + 0.04 * Math.Sin(h * 17.7 + 1)
        + 0.85 * Bump(h, 6.9, 8.4) + 1.25 * Bump(h, 12.1, 13.9) + 1.5 * Bump(h, 18.0, 22.4) + 0.6 * Bump(h, 19.5, 20.3);

    /// <summary>PV2 (east side) loses ~7 % before 10:00 to morning shade, ~1.5 % the rest of the day.</summary>
    private static (double Pv1, double Pv2) SplitStrings(double pv, double h)
    {
        var d = h < 10 ? 0.07 * (1 - Math.Max(0, (h - 8.5) / 1.5)) + 0.015 : 0.015;
        var pv1 = pv / (2 - d);
        return (pv1, pv - pv1);
    }

    private static double Bump(double x, double a, double b, double s = 0.18) =>
        1 / (1 + Math.Exp(-(x - a) / s)) / (1 + Math.Exp((x - b) / s));

    private static double Snap(double kw) => Math.Abs(kw) < 0.005 ? 0 : kw;

    private sealed record Parameters(double CapacityKwh, double Reserve, double ChargeLimitKw, double DischargeLimitKw)
    {
        public static Parameters For(Plant plant)
        {
            var cap = plant.Battery?.CapacityKwh ?? 0;
            var reserve = (plant.Battery?.ReserveSocPct ?? 0) / 100;
            return plant.Profile == PlantProfile.ExportSale
                ? new Parameters(cap, reserve, ChargeLimitKw: 1.0, DischargeLimitKw: plant.InverterRatedPowerKw)
                : new Parameters(cap, reserve, ChargeLimitKw: 2.5, DischargeLimitKw: 2.5);
        }
    }
}
