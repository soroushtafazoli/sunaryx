namespace Sunaryx.Domain.Telemetry;

/// <summary>Energy over a period, all in <b>kWh</b>. String values are null when the source cannot split by string.</summary>
public sealed record EnergyTotals(
    double ProductionKwh,
    double ExportKwh,
    double ImportKwh,
    double ConsumptionKwh,
    double ChargeKwh,
    double DischargeKwh,
    double? Pv1Kwh = null,
    double? Pv2Kwh = null)
{
    public static EnergyTotals Zero { get; } = new(0, 0, 0, 0, 0, 0);

    /// <summary>
    /// Adds up periods. Starts from the first element, not from <see cref="Zero"/>, so the string totals stay known when every
    /// part has them. No elements = <see cref="Zero"/>.
    /// </summary>
    public static EnergyTotals Sum(IEnumerable<EnergyTotals> parts)
    {
        ArgumentNullException.ThrowIfNull(parts);
        return parts.Aggregate((EnergyTotals?)null, (sum, p) => sum is null ? p : sum + p) ?? Zero;
    }

    /// <summary>Share of production that was sold (0–1), or null without production.</summary>
    public double? ExportRatio => ProductionKwh > 0 ? Math.Min(1, ExportKwh / ProductionKwh) : null;

    /// <summary>Share of consumption not bought from the grid (0–1), or null without consumption.</summary>
    public double? SelfSufficiency => ConsumptionKwh > 0 ? Math.Clamp(1 - ImportKwh / ConsumptionKwh, 0, 1) : null;

    public static EnergyTotals operator +(EnergyTotals a, EnergyTotals b) => new(
        a.ProductionKwh + b.ProductionKwh,
        a.ExportKwh + b.ExportKwh,
        a.ImportKwh + b.ImportKwh,
        a.ConsumptionKwh + b.ConsumptionKwh,
        a.ChargeKwh + b.ChargeKwh,
        a.DischargeKwh + b.DischargeKwh,
        SumNullable(a.Pv1Kwh, b.Pv1Kwh),
        SumNullable(a.Pv2Kwh, b.Pv2Kwh));

    // a string total is only meaningful if every part has it
    private static double? SumNullable(double? a, double? b) => a is { } x && b is { } y ? x + y : null;
}

/// <summary>One plant-local day. <see cref="Totals"/> is null when the source has no record for the day (shown as a gap, never as zero).</summary>
public sealed record EnergyDay(DateOnly Date, EnergyTotals? Totals)
{
    public bool IsMissing => Totals is null;

    public static EnergyDay Missing(DateOnly date) => new(date, null);
}

/// <summary>One calendar month, aggregated from the days that have data.</summary>
public sealed record EnergyMonth(int Year, int Month, EnergyTotals Totals, int DaysWithData, int DaysMissing)
{
    /// <summary>Groups days into months. Missing days are counted, not summed.</summary>
    public static IReadOnlyList<EnergyMonth> FromDays(IEnumerable<EnergyDay> days) =>
        days.GroupBy(d => (d.Date.Year, d.Date.Month))
            .OrderBy(g => g.Key)
            .Select(g => new EnergyMonth(
                g.Key.Year,
                g.Key.Month,
                EnergyTotals.Sum(g.Where(d => !d.IsMissing).Select(d => d.Totals!)),
                g.Count(d => !d.IsMissing),
                g.Count(d => d.IsMissing)))
            .ToList();
}

/// <summary>One calendar year, aggregated from the days that have data.</summary>
public sealed record EnergyYear(int Year, EnergyTotals Totals, int DaysWithData, int DaysMissing)
{
    /// <summary>Groups days into years. Missing days are counted, not summed.</summary>
    public static IReadOnlyList<EnergyYear> FromDays(IEnumerable<EnergyDay> days) =>
        days.GroupBy(d => d.Date.Year)
            .OrderBy(g => g.Key)
            .Select(g => new EnergyYear(
                g.Key,
                EnergyTotals.Sum(g.Where(d => !d.IsMissing).Select(d => d.Totals!)),
                g.Count(d => !d.IsMissing),
                g.Count(d => d.IsMissing)))
            .ToList();
}
