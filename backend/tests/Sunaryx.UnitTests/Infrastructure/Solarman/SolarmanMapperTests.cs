using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Telemetry;
using Sunaryx.Infrastructure.DataSources.Solarman;

namespace Sunaryx.UnitTests.Infrastructure.Solarman;

public class SolarmanMapperTests
{
    private static DataPoint P(string key, string? value) => new() { Key = key, Value = value };

    [Fact]
    public void Live_snapshot_from_the_demo_fixtures_uses_plant_units_and_signs()
    {
        var live = SolarmanMapper.ToLive(
            Fixtures.Read<RealTimeResponse>("02_station_realtime"),
            Fixtures.Read<CurrentDataResponse>("10_inverter_current"))!;

        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1794923400), live.Frame.Timestamp);
        Assert.Equal(0, live.Frame.PvPowerW);
        Assert.Equal(0, live.Frame.Pv1PowerW);
        Assert.Equal(20, live.Frame.BatteryPowerW);       // + = charging
        Assert.Equal(-10, live.Frame.GridPowerW);         // - = buying
        Assert.Equal(96, live.Frame.BatterySocPct);
        Assert.Equal(GridState.Idle, live.Frame.GridState); // 10 W is inside the dead band
        Assert.Equal(22.5, live.Today.ProductionKwh);
        Assert.Equal(18.5, live.Today.ExportKwh);
        Assert.Equal(0.5, live.Today.ImportKwh);
        Assert.Equal(3, live.Today.ConsumptionKwh);
        Assert.Equal(1.00, live.Today.ChargeKwh);
        Assert.Equal(0.25, live.Today.DischargeKwh);
        Assert.Equal(19, live.BatteryTemperatureC);
        Assert.Equal(40, live.InverterTemperatureC);
        Assert.Equal(230, live.GridVoltageV);
        Assert.Equal(49.91, live.GridFrequencyHz);
    }

    [Fact]
    public void Live_snapshot_without_any_timestamp_is_null()
    {
        var live = SolarmanMapper.ToLive(new RealTimeResponse(), new CurrentDataResponse());
        Assert.Null(live);
    }

    [Fact]
    public void Frames_keep_the_gap_and_the_battery_sign()
    {
        var frames = SolarmanMapper.ToFrames(Fixtures.Read<StationHistoryResponse>("03_station_history_frames_today").StationDataItems);
        var tehran = TimeSpan.FromHours(3.5);

        Assert.Equal(4, frames.Count);
        Assert.Equal(frames.OrderBy(f => f.Timestamp), frames);
        // The mapper keeps the first reported frame without filling the morning gap.
        Assert.Equal(new TimeSpan(9, 50, 0), frames[0].Timestamp.ToOffset(tehran).TimeOfDay);
        Assert.Equal(3800, frames[0].PvPowerW);
        Assert.Equal(3630, frames[0].GridPowerW);
        Assert.Equal(GridState.Exporting, frames[0].GridState);

        // 11:55 — battery topping up: positive power, SoC rising
        var charging = frames.Single(f => f.Timestamp.ToOffset(tehran).TimeOfDay == new TimeSpan(11, 55, 0));
        Assert.Equal(550, charging.BatteryPowerW);
        Assert.Equal(99, charging.BatterySocPct);

        // 17:15 — dusk, buying a trickle: wirePower is signed, purchasePower is not
        var last = frames[^1];
        Assert.Equal(-10, last.GridPowerW);
        Assert.Null(last.Pv1PowerW);
    }

    [Fact]
    public void Daily_energy_marks_the_days_without_a_record_as_missing()
    {
        var items = Fixtures.Read<StationHistoryResponse>("04_station_history_days_30").StationDataItems;
        var days = SolarmanMapper.ToDays(items, new DateOnly(2026, 10, 19), new DateOnly(2026, 11, 17));

        Assert.Equal(30, days.Count);
        Assert.Equal(new DateOnly(2026, 10, 19), days[0].Date);
        Assert.Equal(15, days[0].Totals!.ProductionKwh);
        Assert.Equal(12, days[0].Totals!.ExportKwh);
        Assert.Equal(0.5, days[0].Totals!.ImportKwh);
        Assert.Equal(2, days[0].Totals!.ConsumptionKwh);
        Assert.Equal(1, days[0].Totals!.ChargeKwh);
        Assert.Equal(0.25, days[0].Totals!.DischargeKwh);
        Assert.Null(days[0].Totals!.Pv1Kwh);

        // the simulated 21–25 October gap: absent from the API, so Missing — never zero
        var missing = days.Where(d => d.IsMissing).Select(d => d.Date).ToList();
        Assert.Equal(Enumerable.Range(21, 5).Select(d => new DateOnly(2026, 10, d)), missing);
    }

    [Fact]
    public void Monthly_energy_comes_from_the_month_records()
    {
        var items = Fixtures.Read<StationHistoryResponse>("05_station_history_months_12").StationDataItems;
        var months = SolarmanMapper.ToMonths(items, 2026, new DateOnly(2026, 11, 17));

        Assert.Equal([9, 10, 11], months.Select(m => m.Month)); // online since September
        Assert.Equal(450, months[1].Totals.ProductionKwh);
        Assert.Equal(400, months[1].Totals.ExportKwh);
        Assert.Equal(235, months[2].Totals.ProductionKwh);
        Assert.Equal(31, months[1].DaysWithData);
        Assert.Equal(17, months[2].DaysWithData); // the month is not over yet
    }

    [Fact]
    public void Devices_get_model_firmware_status_and_signal_from_their_data_points()
    {
        var list = Fixtures.Read<DeviceListResponse>("06_station_devices").DeviceListItems!;
        var collector = SolarmanMapper.ToDevice(list[0], Fixtures.Read<CurrentDataResponse>("10_collector_current"));
        var inverter = SolarmanMapper.ToDevice(list[1], Fixtures.Read<CurrentDataResponse>("10_inverter_current"));

        Assert.Equal(DeviceKind.Collector, collector.Kind);
        Assert.Equal("LOGGER", collector.Model);
        Assert.Equal("LOGGER_DEMO_1.0", collector.FirmwareVersion);
        Assert.Equal(DeviceStatus.Online, collector.Status);
        Assert.Equal(54, collector.SignalStrengthPct);

        Assert.Equal(DeviceKind.Inverter, inverter.Kind);
        Assert.Equal("DEMO-5K", inverter.Model);
        Assert.Equal("DEMO-1.2", inverter.FirmwareVersion);
        Assert.Equal(DeviceStatus.Alarm, inverter.Status); // fixture has connectStatus 2
        Assert.Null(inverter.SignalStrengthPct);
        Assert.Equal(DateTimeOffset.FromUnixTimeSeconds(1794923400), inverter.LastSeenAt);
    }

    [Fact]
    public void Alarms_are_point_in_time_events_with_a_severity()
    {
        var alarms = SolarmanMapper.ToAlarms(
        [
            new AlertItem { DeviceSn = "INV0001", RuleId = "2", ShowName = "Grid overvoltage", Addr = "ERR1", Code = "1", Level = 2, AlertTime = 1580621658 },
            new AlertItem { DeviceSn = "INV0001", RuleId = "3", ShowName = "Fan", Level = 1, AlertTime = 1580621000 },
            new AlertItem { DeviceSn = "INV0001", RuleId = "4", Level = 0, AlertTime = 0 },
        ]);

        Assert.Equal(2, alarms.Count);
        Assert.Equal(AlarmSeverity.Warning, alarms[0].Severity);
        Assert.Equal(AlarmSeverity.Fault, alarms[1].Severity);
        Assert.Equal("Grid overvoltage", alarms[1].Message);
        Assert.Equal("1", alarms[1].Code);
        Assert.Equal(alarms[1].StartedAt, alarms[1].EndedAt);
        Assert.False(alarms[1].IsActive);
    }

    [Theory]
    [InlineData("Purchasing energy", "49.91", "Grid connected", true)]
    [InlineData("Selling energy", "50.02", "Grid connected", true)]
    [InlineData("Grid off", "50.00", "Grid connected", false)]
    [InlineData("Purchasing energy", "0", "Grid connected", false)]
    [InlineData("Purchasing energy", "49.9", "Off-grid mode", false)]
    [InlineData(null, null, null, true)]
    public void Grid_availability_heuristic(string? status, string? hz, string? inverterStatus, bool expected)
    {
        var points = SolarmanMapper.Index([P("ST_PG1", status), P("PG_F1", hz), P("INV_ST1", inverterStatus)]);
        Assert.Equal(expected, SolarmanMapper.GridAvailable(points));
    }

    [Fact]
    public void A_lost_grid_becomes_an_outage_without_grid_voltage()
    {
        var inverter = new CurrentDataResponse
        {
            CollectionTime = 1794923233,
            DataList = [P("ST_PG1", "Grid off"), P("PG_F1", "0.00"), P("AV1", "0.00"), P("E_Puse_t1", "1200"), P("B_P1", "-1100"), P("B_left_cap1", "88")],
        };

        var live = SolarmanMapper.ToLive(new RealTimeResponse { LastUpdateTime = 1794923233, UsePower = 1200, BatteryPower = -1100, BatterySoc = 88 }, inverter)!;

        Assert.Equal(GridState.Outage, live.Frame.GridState);
        Assert.Equal(-1100, live.Frame.BatteryPowerW);
        Assert.Equal(1200, live.Frame.LoadPowerW);
        Assert.Null(live.GridVoltageV);
        Assert.Null(live.GridFrequencyHz);
    }
}
