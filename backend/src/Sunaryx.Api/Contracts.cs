using System.Text.Json;
using System.Text.Json.Serialization;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Api;

/// <summary>Wire format shared by REST and SignalR: camelCase properties, kebab-case enum strings (<c>export-sale</c>, <c>outage</c>).</summary>
public static class ApiJson
{
    public static void Configure(JsonSerializerOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower));
        options.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
    }
}

/// <summary>
/// Energy over a period, in kWh. During a day this is what the inverter's counters say; for months and years it is the sum of
/// the days that have data (missing days are counted separately, never added as zero).
/// </summary>
/// <param name="ExportRatio">Share of production that was sold (0–1).</param>
/// <param name="SelfSufficiency">Share of consumption not bought (0–1); only for the self-consumption profile, where it means something.</param>
public sealed record EnergyDto(
    double ProductionKwh,
    double ExportKwh,
    double ImportKwh,
    double ConsumptionKwh,
    double ChargeKwh,
    double DischargeKwh,
    double? Pv1Kwh,
    double? Pv2Kwh,
    double? ExportRatio,
    double? SelfSufficiency)
{
    internal static EnergyDto From(EnergyTotals e, PlantProfile profile) => new(
        e.ProductionKwh, e.ExportKwh, e.ImportKwh, e.ConsumptionKwh, e.ChargeKwh, e.DischargeKwh, e.Pv1Kwh, e.Pv2Kwh,
        Round3(e.ExportRatio),
        profile == PlantProfile.SelfConsumption ? Round3(e.SelfSufficiency) : null);

    private static double? Round3(double? x) => x is { } v ? Math.Round(v, 3) : null;
}

/// <summary>One power sample. <c>t</c> is in plant-local time (with its UTC offset).</summary>
/// <param name="BatteryW">&gt; 0 charging, &lt; 0 discharging.</param>
/// <param name="GridW">&gt; 0 exporting (selling), &lt; 0 importing.</param>
public sealed record FrameDto(
    DateTimeOffset T,
    double PvW,
    double? Pv1W,
    double? Pv2W,
    double LoadW,
    double BatteryW,
    double GridW,
    double? SocPct,
    GridState GridState)
{
    internal static FrameDto From(PowerFrame f, Plant plant) =>
        new(plant.ToLocal(f.Timestamp), f.PvPowerW, f.Pv1PowerW, f.Pv2PowerW, f.LoadPowerW, f.BatteryPowerW, f.GridPowerW, f.BatterySocPct, f.GridState);
}

/// <summary>Price used for the income figures: the current tariff setting, applied to every period (not historical rates).</summary>
/// <param name="IsApproximate">True while the tariff is unconfirmed.</param>
public sealed record IncomeInfo(string Currency, decimal PricePerKwh, bool IsApproximate)
{
    internal static IncomeInfo? From(Tariff? tariff) =>
        tariff is null ? null : new IncomeInfo(tariff.Currency, tariff.PricePerKwh, !tariff.IsConfirmed);
}
