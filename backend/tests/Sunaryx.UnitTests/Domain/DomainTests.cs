using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Solar;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.UnitTests.Domain;

public class DomainTests
{
    [Fact]
    public void BatterySpec_derives_capacity_from_amp_hours_and_voltage()
    {
        var battery = new BatterySpec(100, 51.2, 20);

        Assert.Equal(5.12, battery.CapacityKwh, 3);
        Assert.Equal(0.76 * 5.12, battery.UsableKwhAt(96), 3);
        Assert.Equal(0, battery.UsableKwhAt(15));
    }

    [Theory]
    [InlineData(0, 51.2, 20)]
    [InlineData(100, -1, 20)]
    [InlineData(100, 51.2, 120)]
    public void BatterySpec_rejects_impossible_values(double ah, double v, double reserve) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => new BatterySpec(ah, v, reserve));

    [Fact]
    public void Backup_time_left_counts_down_to_the_reserve()
    {
        var battery = new BatterySpec(100, 51.2, 20);

        var left = BackupCalculator.TimeLeft(battery, socPct: 100, loadW: 1000);

        Assert.NotNull(left);
        Assert.Equal(0.8 * 5.12, left.Value.TotalHours, 3);
        Assert.Null(BackupCalculator.TimeLeft(battery, 100, loadW: 800, solarW: 1200));     // solar covers it
        Assert.True(BackupCalculator.Covers(battery, 100, 1000, TimeSpan.FromHours(2)));
        Assert.False(BackupCalculator.Covers(battery, 100, 2500, TimeSpan.FromHours(2)));   // air conditioner
    }

    [Fact]
    public void Grid_state_uses_a_deadband_and_outage_wins()
    {
        Assert.Equal(GridState.Exporting, PowerFrame.ClassifyGrid(1500, gridAvailable: true));
        Assert.Equal(GridState.Importing, PowerFrame.ClassifyGrid(-300, gridAvailable: true));
        Assert.Equal(GridState.Idle, PowerFrame.ClassifyGrid(-6, gridAvailable: true));
        Assert.Equal(GridState.Outage, PowerFrame.ClassifyGrid(1500, gridAvailable: false));
    }

    [Fact]
    public void Energy_month_sums_days_with_data_and_counts_missing_ones()
    {
        var day = new EnergyTotals(31, 29, 0.1, 0.1, 1, 0.2, 15.6, 15.4);
        var days = new[]
        {
            new EnergyDay(new DateOnly(2026, 10, 30), day),
            EnergyDay.Missing(new DateOnly(2026, 10, 31)),
            new EnergyDay(new DateOnly(2026, 11, 1), day),
            new EnergyDay(new DateOnly(2026, 11, 2), day with { Pv1Kwh = null }),
        };

        var months = EnergyMonth.FromDays(days);

        Assert.Equal(2, months.Count);
        Assert.Equal((31, 1, 1), (months[0].Totals.ProductionKwh, months[0].DaysWithData, months[0].DaysMissing));
        Assert.Equal(62, months[1].Totals.ProductionKwh, 6);
        Assert.Null(months[1].Totals.Pv1Kwh);                     // one day without string data → no string total
        Assert.Equal(29.0 / 31, day.ExportRatio!.Value, 6);
    }

    [Fact]
    public void Tariff_income_uses_exported_energy_only()
    {
        var tariff = new Tariff(5500, "IRT", isConfirmed: false);

        Assert.Equal(160_985m, tariff.IncomeFor(new EnergyTotals(31.7, 29.27, 0.08, 0.07, 1, 0.19)));
    }

    [Fact]
    public void Sun_times_for_Isfahan_in_November_match_the_almanac()
    {
        var sun = SolarCalculator.For(TestPlants.Export(), new DateOnly(2026, 11, 17));

        // almanac (Isfahan, 17 Nov): sunrise ≈ 06:36, sunset ≈ 16:59 Tehran time
        Assert.InRange(sun.SunriseHour, 6.5, 6.72);
        Assert.InRange(sun.SunsetHour, 16.88, 17.1);
        Assert.Equal(TimeSpan.FromHours(3.5), sun.Sunrise.ToOffset(TimeSpan.FromHours(3.5)).Offset);
    }

    [Fact]
    public void Summer_days_are_longer_than_winter_days()
    {
        var plant = TestPlants.Export();

        Assert.InRange(SolarCalculator.For(plant, new DateOnly(2026, 6, 21)).DaylightHours, 14.0, 14.6);
        Assert.InRange(SolarCalculator.For(plant, new DateOnly(2026, 12, 21)).DaylightHours, 9.8, 10.2);
    }

    [Fact]
    public void Plant_days_are_in_the_plant_time_zone()
    {
        var plant = TestPlants.Export();
        var lateEvening = new DateTimeOffset(2026, 11, 17, 21, 0, 0, TimeSpan.Zero);   // 00:30 next day in Tehran

        Assert.Equal(new DateOnly(2026, 11, 18), plant.LocalDate(lateEvening));
        Assert.Equal(TimeSpan.FromHours(24), plant.DayBounds(new DateOnly(2026, 11, 18)).End - plant.DayBounds(new DateOnly(2026, 11, 18)).Start);
    }
}
