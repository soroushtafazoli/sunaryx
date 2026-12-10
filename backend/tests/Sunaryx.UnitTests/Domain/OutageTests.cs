using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.UnitTests.Domain;

public class OutageTests
{
    private static readonly DateTimeOffset T0 = TestPlants.Tehran(2026, 11, 17, 16, 0);

    private static PowerFrame Frame(int minute, GridState grid, double loadW = 1000, double batteryW = -1000, double pvW = 0, double? soc = 90) =>
        new(T0.AddMinutes(minute), pvW, null, null, loadW, batteryW, grid == GridState.Outage ? 0 : 500, soc, grid);

    private static PowerFrame Up(int minute) => Frame(minute, GridState.Exporting, 6, 0, 3000);

    private static PowerFrame Down(int minute, double loadW = 1000, double batteryW = -1000, double pvW = 0, double? soc = 90) =>
        Frame(minute, GridState.Outage, loadW, batteryW, pvW, soc);

    [Fact]
    public void A_run_of_outage_frames_ends_at_the_first_frame_with_the_grid_back()
    {
        var frames = new[] { Up(0), Up(5), Down(10), Down(15), Down(20), Up(25), Up(30) };

        var outage = Assert.Single(OutageDetector.Detect(frames, T0.AddMinutes(40)));

        Assert.Equal(T0.AddMinutes(10), outage.Start);
        Assert.Equal(T0.AddMinutes(25), outage.End);
        Assert.Equal(TimeSpan.FromMinutes(15), outage.Duration);
    }

    [Fact]
    public void Energy_is_integrated_frame_by_frame_and_split_into_battery_and_solar()
    {
        // 15 min on battery at 1 kW, then 15 min at 1 kW of which 0.4 kW solar
        var frames = new[] { Down(0), Down(5), Down(10), Down(15, 1000, -600, 400), Down(20, 1000, -600, 400), Down(25, 1000, -600, 400), Up(30) };

        var outage = Assert.Single(OutageDetector.Detect(frames, T0.AddHours(2)));

        Assert.Equal(0.25 + 0.15, outage.BatteryKwh, 3);
        Assert.Equal(0.10, outage.SolarKwh, 3);
        Assert.Equal(0.50, outage.EnergyUsedKwh, 3);
        Assert.Equal(1000, outage.PeakLoadW);
    }

    [Fact]
    public void Min_soc_and_peak_load_cover_the_whole_outage()
    {
        var frames = new[] { Down(0, 800, -800, 0, 96), Down(5, 2400, -2400, 0, 91), Down(10, 800, -800, 0, 88), Up(15) };

        var outage = Assert.Single(OutageDetector.Detect(frames, T0.AddHours(1)));

        Assert.Equal(88, outage.MinSocPct);
        Assert.Equal(2400, outage.PeakLoadW);
    }

    [Fact]
    public void Without_a_state_of_charge_the_minimum_is_unknown_not_zero()
    {
        var outage = Assert.Single(OutageDetector.Detect([Down(0, soc: null), Up(5)], T0.AddHours(1)));

        Assert.Null(outage.MinSocPct);
    }

    [Fact]
    public void An_outage_whose_last_frame_is_recent_is_ongoing()
    {
        var frames = new[] { Up(0), Down(5), Down(10) };

        var outage = Assert.Single(OutageDetector.Detect(frames, T0.AddMinutes(12)));

        Assert.True(outage.IsOngoing);
        Assert.Null(outage.End);
        Assert.Equal(0.0 + 5 / 60.0 * 1 + 2 / 60.0 * 1, outage.EnergyUsedKwh, 3);   // 5 min + 2 min since the last frame
    }

    [Fact]
    public void When_the_data_just_stops_the_outage_ends_at_its_last_frame()
    {
        var frames = new[] { Up(0), Down(5), Down(10) };

        var outage = Assert.Single(OutageDetector.Detect(frames, T0.AddHours(5)));

        Assert.Equal(T0.AddMinutes(10), outage.End);   // a lower bound, not "still ongoing" five hours later
    }

    [Fact]
    public void A_long_hole_in_the_data_splits_one_outage_into_two()
    {
        var frames = new[] { Down(0), Down(5), Down(90), Down(95), Up(100) };

        var outages = OutageDetector.Detect(frames, T0.AddHours(3));

        Assert.Equal(2, outages.Count);
        Assert.Equal(T0.AddMinutes(5), outages[0].End);   // lower bound before the hole
        Assert.Equal(T0.AddMinutes(100), outages[1].End);
    }

    [Fact]
    public void Detection_is_idempotent_and_ignores_input_order()
    {
        var frames = new[] { Up(0), Down(5), Down(10), Up(15) };

        var first = OutageDetector.Detect(frames, T0.AddHours(1));
        var again = OutageDetector.Detect(frames.Reverse(), T0.AddHours(1));

        Assert.Equal(first, again);
    }

    [Fact]
    public void No_outage_frames_means_no_outages()
    {
        Assert.Empty(OutageDetector.Detect([Up(0), Up(5)], T0.AddHours(1)));
        Assert.Empty(OutageDetector.Detect([], T0));
    }

    [Fact]
    public void Typical_load_is_the_median_of_the_recent_outages_so_a_heater_spike_does_not_skew_it()
    {
        var outages = new[] { 1000.0, 1100, 1050, 4000, 1000 }
            .Select((w, i) => new Outage(T0.AddDays(-i), T0.AddDays(-i).AddHours(2), w * 2 / 1000, 0, 80, w))
            .ToList();

        var typical = TypicalOutageLoad.Learn(outages, fallbackW: 700);

        Assert.True(typical.IsLearned);
        Assert.Equal(5, typical.SampleCount);
        Assert.Equal(1050, typical.LoadW);
    }

    [Fact]
    public void Typical_load_falls_back_until_there_are_enough_finished_outages_of_a_useful_length()
    {
        var tooShort = new Outage(T0, T0.AddMinutes(5), 0.1, 0, 90, 1000);
        var ongoing = new Outage(T0.AddDays(-1), null, 1, 0, 90, 1000);
        var good = new Outage(T0.AddDays(-2), T0.AddDays(-2).AddHours(2), 2, 0, 80, 1000);

        var typical = TypicalOutageLoad.Learn([tooShort, ongoing, good, good with { Start = T0.AddDays(-3), End = T0.AddDays(-3).AddHours(2) }], fallbackW: 700);

        Assert.False(typical.IsLearned);
        Assert.Equal(700, typical.LoadW);
    }

    [Fact]
    public void Data_gaps_are_found_between_frames_further_apart_than_the_threshold()
    {
        var frames = new[] { Up(0), Up(5), Up(10), Up(50), Up(55) };

        var gap = Assert.Single(DataGaps.Find(frames, TimeSpan.FromMinutes(20)));

        Assert.Equal(T0.AddMinutes(10), gap.From);
        Assert.Equal(T0.AddMinutes(50), gap.To);
        Assert.Equal(TimeSpan.FromMinutes(40), gap.Duration);
        Assert.Empty(DataGaps.Find(frames.Take(3), TimeSpan.FromMinutes(20)));
    }

    [Fact]
    public void Months_and_years_keep_the_string_totals_when_every_day_has_them()
    {
        var withStrings = new EnergyTotals(30, 28, 0, 1, 1, 1, 15, 15);
        var days = new[]
        {
            new EnergyDay(new DateOnly(2026, 11, 1), withStrings),
            new EnergyDay(new DateOnly(2026, 11, 2), withStrings),
            EnergyDay.Missing(new DateOnly(2026, 11, 3)),
        };

        var month = Assert.Single(EnergyMonth.FromDays(days));
        var year = Assert.Single(EnergyYear.FromDays(days));

        Assert.Equal(30.0, month.Totals.Pv1Kwh);
        Assert.Equal(60, month.Totals.ProductionKwh);
        Assert.Equal((2, 1), (month.DaysWithData, month.DaysMissing));
        Assert.Equal((2, 1), (year.DaysWithData, year.DaysMissing));
    }

    [Fact]
    public void A_period_without_string_data_on_some_day_has_no_string_total()
    {
        var days = new[]
        {
            new EnergyDay(new DateOnly(2026, 11, 1), new EnergyTotals(30, 28, 0, 1, 1, 1, 15, 15)),
            new EnergyDay(new DateOnly(2026, 11, 2), new EnergyTotals(30, 28, 0, 1, 1, 1)),
        };

        Assert.Null(Assert.Single(EnergyMonth.FromDays(days)).Totals.Pv1Kwh);
    }

    [Fact]
    public void A_user_set_reserve_changes_the_usable_battery_energy()
    {
        var plant = TestPlants.Export();

        var higher = plant.WithReserve(50);

        Assert.True(higher.Battery!.UsableKwhAt(100) < plant.Battery!.UsableKwhAt(100));
        Assert.Equal(2.56, higher.Battery.UsableKwhAt(100), 2);
        Assert.Equal("Home", plant.WithName(" Home ").Name);
        Assert.Same(plant, plant.WithName("  "));
    }
}
