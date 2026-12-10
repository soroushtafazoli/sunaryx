using System.Globalization;
using System.Text.RegularExpressions;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Infrastructure.DataSources.Solarman;

/// <summary>
/// Turns Solarman's payloads into domain units (W, kWh and %) and normalizes signed power.
/// </summary>
internal static partial class SolarmanMapper
{
    // Inverter and data logger data-point keys.
    private const string KeyPv1Power = "DP1";
    private const string KeyPv2Power = "DP2";
    private const string KeyPvTotalPower = "PVTP";
    private const string KeyLoadPower = "E_Puse_t1";
    private const string KeyBatteryPower = "B_P1";
    private const string KeyBatterySoc = "B_left_cap1";
    private const string KeyGridPower = "PG_Pt1";
    private const string KeyGridStatus = "ST_PG1";
    private const string KeyGridFrequency = "PG_F1";
    private const string KeyGridVoltage = "AV1";
    private const string KeyInverterStatus = "INV_ST1";
    private const string KeyBatteryTemp = "T_BAP1";
    private const string KeyCellTemp = "CAT";
    private const string KeyRadiatorTemp = "T_RDT2";
    private const string KeyModuleTemp = "T_MDU1";
    private const string KeyDailyProduction = "Etdy_ge1";
    private const string KeyDailyExport = "t_gc_tdy1";
    private const string KeyDailyImport = "Etdy_pu1";
    private const string KeyDailyConsumption = "Etdy_use1";
    private const string KeyDailyCharge = "Etdy_cg1";
    private const string KeyDailyDischarge = "Etdy_dcg1";
    private const string KeyInverterModel = "D_M";
    private const string KeyInverterFirmware = "FWv2";
    private const string KeyInverterFirmwareAlt = "M_S_V";
    private const string KeyCollectorModule = "MDUv1";
    private const string KeyCollectorSignal = "SGits1";

    /// <summary>Grid below this frequency (Hz) is treated as absent: the inverter reports 0 when the grid is gone.</summary>
    private const double MinGridFrequencyHz = 40;

    // ---- live ----

    /// <summary>Null when neither source has ever reported a time.</summary>
    public static LiveSnapshot? ToLive(RealTimeResponse station, CurrentDataResponse inverter)
    {
        var points = Index(inverter.DataList);
        var stamp = station.LastUpdateTime ?? inverter.CollectionTime;
        if (stamp is null or <= 0)
        {
            return null;
        }

        var gridPower = station.WirePower
            ?? Num(points, KeyGridPower)
            ?? (station.GridPower is { } g ? g - (station.PurchasePower ?? 0) : 0);
        var available = GridAvailable(points);
        var frame = new PowerFrame(
            DateTimeOffset.FromUnixTimeSeconds(stamp.Value),
            PvPowerW: station.GenerationPower ?? Num(points, KeyPvTotalPower) ?? 0,
            Pv1PowerW: Num(points, KeyPv1Power),
            Pv2PowerW: Num(points, KeyPv2Power),
            LoadPowerW: station.UsePower ?? Num(points, KeyLoadPower) ?? 0,
            BatteryPowerW: station.BatteryPower ?? Num(points, KeyBatteryPower) ?? 0,
            GridPowerW: gridPower,
            BatterySocPct: station.BatterySoc ?? Num(points, KeyBatterySoc),
            GridState: PowerFrame.ClassifyGrid(gridPower, available));

        var today = new EnergyTotals(
            ProductionKwh: Num(points, KeyDailyProduction) ?? 0,
            ExportKwh: Num(points, KeyDailyExport) ?? 0,
            ImportKwh: Num(points, KeyDailyImport) ?? 0,
            ConsumptionKwh: Num(points, KeyDailyConsumption) ?? 0,
            ChargeKwh: Num(points, KeyDailyCharge) ?? 0,
            DischargeKwh: Num(points, KeyDailyDischarge) ?? 0);

        var frequency = Num(points, KeyGridFrequency);
        return new LiveSnapshot(
            frame,
            today,
            BatteryTemperatureC: Num(points, KeyBatteryTemp) ?? Num(points, KeyCellTemp),
            InverterTemperatureC: Num(points, KeyRadiatorTemp) ?? Num(points, KeyModuleTemp),
            GridVoltageV: available ? Num(points, KeyGridVoltage) : null,
            GridFrequencyHz: available && frequency is > 0 ? frequency : null);
    }

    /// <summary>
    /// Grid presence from the inverter. UNVERIFIED for outages (no outage sample exists yet, see the findings doc):
    /// the grid counts as down when the frequency reads below <see cref="MinGridFrequencyHz"/>, or the grid status /
    /// inverter status text says so. Normal texts seen so far: "Purchasing energy", "Grid connected".
    /// </summary>
    internal static bool GridAvailable(IReadOnlyDictionary<string, DataPoint> points)
    {
        if (Num(points, KeyGridFrequency) is { } hz && hz < MinGridFrequencyHz)
        {
            return false;
        }

        return !(Text(points, KeyGridStatus) is { } st && GridLostText().IsMatch(st))
            && !(Text(points, KeyInverterStatus) is { } inv && GridLostText().IsMatch(inv));
    }

    [GeneratedRegex(@"off[\s-]?grid|grid[\s_-]*(off|lost|loss|fail|fault|abnormal|disconnect)|(power|mains)[\s_-]*(off|loss|lost|fail)|outage|no\s+grid", RegexOptions.IgnoreCase)]
    private static partial Regex GridLostText();

    // ---- frames / days / months ----

    /// <summary>One frame per record that has a timestamp, ordered and de-duplicated. Gaps are not filled.</summary>
    public static IReadOnlyList<PowerFrame> ToFrames(IEnumerable<StationHistoryItem>? items) =>
        (items ?? [])
            .Where(i => i.DateTime is > 0)
            .Select(i =>
            {
                var grid = i.WirePower ?? ((i.GridPower ?? 0) - (i.PurchasePower ?? 0));
                return new PowerFrame(
                    DateTimeOffset.FromUnixTimeSeconds(i.DateTime!.Value),
                    PvPowerW: i.GenerationPower ?? 0,
                    Pv1PowerW: null,
                    Pv2PowerW: null,
                    LoadPowerW: i.UsePower ?? 0,
                    BatteryPowerW: i.BatteryPower ?? 0,
                    GridPowerW: grid,
                    BatterySocPct: i.BatterySoc,
                    GridState: PowerFrame.ClassifyGrid(grid, gridAvailable: true));
            })
            .GroupBy(f => f.Timestamp)
            .Select(g => g.First())
            .OrderBy(f => f.Timestamp)
            .ToList();

    /// <summary>One entry per day in [from, to]; days the API has no (or an empty) record for are <see cref="EnergyDay.Missing"/>.</summary>
    public static IReadOnlyList<EnergyDay> ToDays(IEnumerable<StationHistoryItem>? items, DateOnly from, DateOnly to)
    {
        var byDate = new Dictionary<DateOnly, StationHistoryItem>();
        foreach (var i in items ?? [])
        {
            if (i is { Year: { } y, Month: { } m, Day: { } d } && d > 0 && IsDate(y, m, d))
            {
                byDate[new DateOnly(y, m, d)] = i;
            }
        }

        var days = new List<EnergyDay>();
        for (var date = from; date <= to; date = date.AddDays(1))
        {
            days.Add(byDate.TryGetValue(date, out var item) && ToTotals(item) is { } totals
                ? new EnergyDay(date, totals)
                : EnergyDay.Missing(date));
        }

        return days;
    }

    /// <summary>
    /// Months with data. Solarman's month records carry no day counts, so <c>DaysWithData</c> is the number of days of
    /// the month that have elapsed (up to <paramref name="today"/>) and <c>DaysMissing</c> is 0; the real counts come
    /// from stored daily rows once T5 has them.
    /// </summary>
    public static IReadOnlyList<EnergyMonth> ToMonths(IEnumerable<StationHistoryItem>? items, int year, DateOnly today) =>
        (items ?? [])
            .Where(i => i.Year == year && i.Month is >= 1 and <= 12 && new DateOnly(year, i.Month!.Value, 1) <= today)
            .Select(i => (Item: i, Totals: ToTotals(i)))
            .Where(x => x.Totals is not null)
            .GroupBy(x => x.Item.Month!.Value)
            .OrderBy(g => g.Key)
            .Select(g =>
            {
                var elapsed = today.Year == year && today.Month == g.Key ? today.Day : DateTime.DaysInMonth(year, g.Key);
                return new EnergyMonth(year, g.Key, g.Last().Totals!, elapsed, 0);
            })
            .ToList();

    private static EnergyTotals? ToTotals(StationHistoryItem i) =>
        i.GenerationValue is null
            ? null
            : new EnergyTotals(
                ProductionKwh: i.GenerationValue.Value,
                ExportKwh: i.GridValue ?? 0,
                ImportKwh: i.BuyValue ?? 0,
                ConsumptionKwh: i.UseValue ?? 0,
                ChargeKwh: i.ChargeValue ?? 0,
                DischargeKwh: i.DischargeValue ?? 0);

    private static bool IsDate(int y, int m, int d) =>
        y is >= 1 and <= 9999 && m is >= 1 and <= 12 && d >= 1 && d <= DateTime.DaysInMonth(y, m);

    // ---- devices / alarms ----

    public static Device ToDevice(DeviceItem item, CurrentDataResponse? current)
    {
        var points = Index(current?.DataList);
        var isCollector = string.Equals(item.DeviceType, "COLLECTOR", StringComparison.OrdinalIgnoreCase);
        var kind = isCollector ? DeviceKind.Collector
            : string.Equals(item.DeviceType, "INVERTER", StringComparison.OrdinalIgnoreCase) ? DeviceKind.Inverter
            : string.Equals(item.DeviceType, "BATTERY", StringComparison.OrdinalIgnoreCase) ? DeviceKind.Battery
            : DeviceKind.Meter;

        // The logger can report its model as the prefix of a module version, before the first underscore.
        var module = Text(points, KeyCollectorModule);
        var model = isCollector
            ? (module?.Split('_')[0] is { Length: > 0 } stick ? stick : "Data logger")
            : Text(points, KeyInverterModel) ?? item.DeviceType ?? "Device";
        var firmware = isCollector ? module : Text(points, KeyInverterFirmware) ?? Text(points, KeyInverterFirmwareAlt);

        return new Device(
            Id: item.DeviceSn ?? "unknown",
            Kind: kind,
            Model: model,
            FirmwareVersion: string.IsNullOrWhiteSpace(firmware) ? null : firmware,
            Status: item.ConnectStatus switch { 1 => DeviceStatus.Online, 2 => DeviceStatus.Alarm, _ => DeviceStatus.Offline },
            LastSeenAt: item.CollectionTime is > 0 ? DateTimeOffset.FromUnixTimeSeconds(item.CollectionTime.Value) : null,
            SignalStrengthPct: isCollector && Num(points, KeyCollectorSignal) is { } s ? (int)Math.Round(Math.Clamp(s, 0, 100)) : null);
    }

    /// <summary>
    /// Solarman only reports when an alert last fired, not when it cleared, so every alarm is a point-in-time event
    /// (<c>EndedAt</c> = <c>StartedAt</c>); "an alarm is active now" comes from the device status (<see cref="DeviceStatus.Alarm"/>).
    /// </summary>
    public static IReadOnlyList<Alarm> ToAlarms(IEnumerable<AlertItem>? items) =>
        (items ?? [])
            .Where(a => a.AlertTime is > 0)
            .Select(a =>
            {
                var at = DateTimeOffset.FromUnixTimeSeconds(a.AlertTime!.Value);
                var code = a.Code ?? a.Addr ?? a.RuleId ?? "?";
                return new Alarm(
                    Id: $"{a.DeviceSn}-{a.RuleId ?? code}-{a.AlertTime}",
                    DeviceId: a.DeviceSn ?? "unknown",
                    Code: code,
                    Message: a.ShowName ?? a.Addr ?? "Alarm",
                    Severity: a.Level switch { >= 2 => AlarmSeverity.Fault, 1 => AlarmSeverity.Warning, _ => AlarmSeverity.Info },
                    StartedAt: at,
                    EndedAt: at);
            })
            .DistinctBy(a => a.Id)
            .OrderBy(a => a.StartedAt)
            .ToList();

    // ---- data points ----

    public static IReadOnlyDictionary<string, DataPoint> Index(IEnumerable<DataPoint>? points)
    {
        var map = new Dictionary<string, DataPoint>(StringComparer.Ordinal);
        foreach (var p in points ?? [])
        {
            if (p.Key is { Length: > 0 } key)
            {
                map[key] = p;
            }
        }

        return map;
    }

    internal static double? Num(IReadOnlyDictionary<string, DataPoint> points, string key) =>
        points.TryGetValue(key, out var p)
        && double.TryParse(p.Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var v)
        && double.IsFinite(v)
            ? v
            : null;

    internal static string? Text(IReadOnlyDictionary<string, DataPoint> points, string key) =>
        points.TryGetValue(key, out var p) && !string.IsNullOrWhiteSpace(p.Value) ? p.Value.Trim() : null;
}
