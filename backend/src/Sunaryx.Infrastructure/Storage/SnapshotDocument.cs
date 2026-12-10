using System.Text.Json;
using System.Text.Json.Serialization;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Infrastructure.Storage;

/// <summary>
/// The JSON stored in <c>live_snapshots.snapshot</c>. A separate shape from <see cref="LiveSnapshot"/> so the stored
/// document stays readable if the domain record is refactored; new fields must be optional.
/// </summary>
internal sealed record SnapshotDocument
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
    };

    public DateTimeOffset ObservedAt { get; init; }
    public double PvW { get; init; }
    public double? Pv1W { get; init; }
    public double? Pv2W { get; init; }
    public double LoadW { get; init; }
    public double BatteryW { get; init; }
    public double GridW { get; init; }
    public double? SocPct { get; init; }
    public GridState GridState { get; init; }
    public double ProductionKwh { get; init; }
    public double ExportKwh { get; init; }
    public double ImportKwh { get; init; }
    public double ConsumptionKwh { get; init; }
    public double ChargeKwh { get; init; }
    public double DischargeKwh { get; init; }
    public double? Pv1Kwh { get; init; }
    public double? Pv2Kwh { get; init; }
    public double? BatteryTemperatureC { get; init; }
    public double? InverterTemperatureC { get; init; }
    public double? GridVoltageV { get; init; }
    public double? GridFrequencyHz { get; init; }

    public static string Serialize(LiveSnapshot s)
    {
        var f = s.Frame;
        var t = s.Today;
        return JsonSerializer.Serialize(new SnapshotDocument
        {
            ObservedAt = f.Timestamp.ToUniversalTime(),
            PvW = f.PvPowerW,
            Pv1W = f.Pv1PowerW,
            Pv2W = f.Pv2PowerW,
            LoadW = f.LoadPowerW,
            BatteryW = f.BatteryPowerW,
            GridW = f.GridPowerW,
            SocPct = f.BatterySocPct,
            GridState = f.GridState,
            ProductionKwh = t.ProductionKwh,
            ExportKwh = t.ExportKwh,
            ImportKwh = t.ImportKwh,
            ConsumptionKwh = t.ConsumptionKwh,
            ChargeKwh = t.ChargeKwh,
            DischargeKwh = t.DischargeKwh,
            Pv1Kwh = t.Pv1Kwh,
            Pv2Kwh = t.Pv2Kwh,
            BatteryTemperatureC = s.BatteryTemperatureC,
            InverterTemperatureC = s.InverterTemperatureC,
            GridVoltageV = s.GridVoltageV,
            GridFrequencyHz = s.GridFrequencyHz,
        }, Json);
    }

    public static LiveSnapshot? Deserialize(string json)
    {
        var d = JsonSerializer.Deserialize<SnapshotDocument>(json, Json);
        return d is null
            ? null
            : new LiveSnapshot(
                new PowerFrame(d.ObservedAt, d.PvW, d.Pv1W, d.Pv2W, d.LoadW, d.BatteryW, d.GridW, d.SocPct, d.GridState),
                new EnergyTotals(d.ProductionKwh, d.ExportKwh, d.ImportKwh, d.ConsumptionKwh, d.ChargeKwh, d.DischargeKwh, d.Pv1Kwh, d.Pv2Kwh),
                d.BatteryTemperatureC,
                d.InverterTemperatureC,
                d.GridVoltageV,
                d.GridFrequencyHz);
    }
}
