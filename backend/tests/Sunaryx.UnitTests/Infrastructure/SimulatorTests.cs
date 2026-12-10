using Sunaryx.Domain.Telemetry;
using Sunaryx.Infrastructure.DataSources;

namespace Sunaryx.UnitTests.Infrastructure;

public class SimulatorTests
{
    private static readonly DateOnly Nov17 = new(2026, 11, 17);

    [Fact]
    public async Task Reference_day_has_expected_yield_and_outage_consumption()
    {
        // the day after Nov 17, so Nov 17 is complete
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 18, 12)), o => o.Mode = SimulatorMode.ReferenceDay);

        var day = (await sim.GetDailyEnergyAsync(Nov17, Nov17)).Single().Totals!;

        Assert.InRange(day.ProductionKwh, 29, 33);
        Assert.InRange(day.ExportRatio!.Value, 0.80, 0.95);
        Assert.InRange(day.ChargeKwh, 3, 5);                       // refills what yesterday's evening outage used
        Assert.InRange(day.ConsumptionKwh, 1.5, 5);                 // the house during the outage
        Assert.Equal(day.ProductionKwh, day.Pv1Kwh!.Value + day.Pv2Kwh!.Value, 1);
    }

    [Fact]
    public async Task Clear_days_without_outages_export_most_of_their_production()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 18, 12)),
            o => { o.OutageProbability = 0; o.GapProbability = 0; o.MissingDayProbability = 0; });

        var days = (await sim.GetDailyEnergyAsync(Nov17.AddDays(-10), Nov17)).Select(d => d.Totals!).ToList();
        var clear = days.Where(t => t.ProductionKwh > 29).ToList();

        Assert.NotEmpty(clear);
        Assert.All(clear, t => Assert.InRange(t.ExportRatio!.Value, 0.90, 0.95));
        Assert.All(clear, t => Assert.InRange(t.ChargeKwh, 0.6, 1.5));
        Assert.All(days.Skip(1), t => Assert.InRange(t.DischargeKwh, 0.05, 0.4));
        Assert.All(days, t => Assert.InRange(t.ConsumptionKwh, 0.05, 0.25));
    }

    [Fact]
    public async Task Data_gaps_stay_gaps()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 18, 12)), o => o.Mode = SimulatorMode.ReferenceDay);

        var frames = await sim.GetFramesAsync(Nov17);

        Assert.Equal(288 - 9, frames.Count);                       // 09:05–09:45 missing
        Assert.DoesNotContain(frames, f => f.Timestamp > TestPlants.Tehran(2026, 11, 17, 9, 0) && f.Timestamp < TestPlants.Tehran(2026, 11, 17, 9, 50));
        Assert.Equal(TimeSpan.FromMinutes(50), frames.Zip(frames.Skip(1), (a, b) => b.Timestamp - a.Timestamp).Max());
    }

    [Fact]
    public async Task During_an_outage_the_house_runs_on_battery_and_nothing_is_sold()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 18, 12)), o => o.Mode = SimulatorMode.ReferenceDay);

        var frames = await sim.GetFramesAsync(Nov17);
        var outage = frames.Where(f => f.GridState == GridState.Outage).ToList();

        Assert.Equal(24, outage.Count);                            // 16:30–18:30
        Assert.All(outage, f => Assert.Equal(0, f.GridPowerW));
        Assert.All(outage, f => Assert.True(f.BatterySocPct >= 20));
        Assert.Contains(outage, f => f.LoadPowerW > 3000);          // heater spike
        Assert.Contains(outage, f => f.BatteryPowerW < -500);
    }

    [Fact]
    public async Task Today_is_only_simulated_up_to_now()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 17, 11, 32)), o => o.Mode = SimulatorMode.ReferenceDay);

        var frames = await sim.GetFramesAsync(Nov17);
        var live = await sim.GetLiveAsync();
        var today = (await sim.GetDailyEnergyAsync(Nov17.AddDays(-3), Nov17.AddDays(3)))[^1];

        Assert.Equal(TestPlants.Tehran(2026, 11, 17, 11, 30), frames[^1].Timestamp);
        Assert.Equal(TestPlants.Tehran(2026, 11, 17, 11, 32), live!.Frame.Timestamp);
        Assert.Equal(Nov17, today.Date);
        Assert.InRange(today.Totals!.ProductionKwh, 8, 16);
        Assert.InRange(live.Frame.PvPowerW, 3500, 4600);
        Assert.Empty(await sim.GetFramesAsync(Nov17.AddDays(1)));
    }

    [Fact]
    public async Task Same_seed_gives_the_same_history_and_another_seed_does_not()
    {
        var clock = TestPlants.Clock(TestPlants.Tehran(2026, 11, 17, 12));
        var from = Nov17.AddDays(-30);

        var a = await TestPlants.Simulator(TestPlants.Export(), clock).GetDailyEnergyAsync(from, Nov17);
        var b = await TestPlants.Simulator(TestPlants.Export(), clock).GetDailyEnergyAsync(from, Nov17);
        var c = await TestPlants.Simulator(TestPlants.Export(), clock, o => o.Seed = 7).GetDailyEnergyAsync(from, Nov17);

        Assert.Equal(a, b);
        Assert.NotEqual(a, c);
    }

    [Fact]
    public async Task Varied_history_is_plausible_for_a_year()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 17, 23, 59)));
        var from = Nov17.AddDays(-364);

        var days = await sim.GetDailyEnergyAsync(from, Nov17);
        var withData = days.Where(d => !d.IsMissing).Select(d => d.Totals!).ToList();

        Assert.Equal(365, days.Count);
        Assert.InRange(days.Count(d => d.IsMissing), 1, 20);
        Assert.All(withData, t => Assert.InRange(t.ProductionKwh, 3, 37.5));
        Assert.InRange(withData.Average(t => t.ProductionKwh), 24, 33);   // ≈ 1,600–1,900 kWh/kWp/year
        Assert.InRange(withData.Average(t => t.ExportRatio!.Value), 0.85, 0.95);

        var months = await sim.GetMonthlyEnergyAsync(2026);
        Assert.Equal(11, months.Count);
        Assert.Equal(days.Where(d => d.Date.Year == 2026 && d.Date.Month == 3).Count(d => d.IsMissing), months[2].DaysMissing);
    }

    [Fact]
    public async Task Battery_never_goes_below_the_reserve()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 17, 23, 59)), o => o.HeavyLoadProbability = 1);

        for (var d = Nov17.AddDays(-40); d <= Nov17; d = d.AddDays(1))
        {
            var frames = await sim.GetFramesAsync(d);
            Assert.All(frames, f => Assert.InRange(f.BatterySocPct!.Value, 20, 100));
        }
    }

    [Fact]
    public async Task Self_consumption_profile_uses_its_own_solar_first()
    {
        var sim = TestPlants.Simulator(TestPlants.SelfConsumption(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 18, 12)),
            o => { o.Mode = SimulatorMode.ReferenceDay; });

        var day = (await sim.GetDailyEnergyAsync(Nov17, Nov17)).Single().Totals!;

        Assert.InRange(day.ConsumptionKwh, 10, 25);
        Assert.InRange(day.SelfSufficiency!.Value, 0.6, 1);
        Assert.True(day.ExportRatio < 0.7);
    }

    [Fact]
    public async Task Alarms_report_outages_and_logger_gaps_without_inventing_the_future()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 17, 17, 0)), o => o.Mode = SimulatorMode.ReferenceDay);

        var alarms = await sim.GetAlarmsAsync(TestPlants.Tehran(2026, 11, 16, 0), TestPlants.Tehran(2026, 11, 18, 0));

        Assert.Equal(["LOGGER_OFFLINE", "GRID_LOST", "LOGGER_OFFLINE", "GRID_LOST"], alarms.Select(a => a.Code));
        Assert.True(alarms[^1].IsActive);                          // today's outage is still going on at 17:00
        Assert.All(alarms.SkipLast(1), a => Assert.False(a.IsActive));
    }

    [Fact]
    public async Task Devices_show_the_logger_offline_during_a_gap()
    {
        var sim = TestPlants.Simulator(TestPlants.Export(), TestPlants.Clock(TestPlants.Tehran(2026, 11, 17, 9, 20)), o => o.Mode = SimulatorMode.ReferenceDay);

        var devices = await sim.GetDevicesAsync();

        Assert.All(devices, d => Assert.Equal(Sunaryx.Domain.Devices.DeviceStatus.Offline, d.Status));
    }
}
