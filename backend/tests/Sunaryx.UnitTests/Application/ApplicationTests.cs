using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Configuration;
using Sunaryx.Application.Live;
using Sunaryx.Application.Polling;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Telemetry;
using Sunaryx.Infrastructure.DataSources;
using Sunaryx.UnitTests.Support;
using Microsoft.Extensions.Options;

namespace Sunaryx.UnitTests.Application;

public class ApplicationTests
{
    [Fact]
    public void Default_polling_plan_fits_the_Solarman_yearly_quota_with_headroom()
    {
        var policy = new PollingPolicy(TestPlants.Export(), Options.Create(new PollingOptions()));

        var calls = policy.EstimateCallsForYear(2027);

        Assert.True(policy.FitsBudget(2027), $"{calls} calls/year exceed the budget of {policy.YearlyBudget}");
        Assert.InRange(calls, 120_000, 170_000);
    }

    [Fact]
    public void Polling_every_5_minutes_around_the_clock_would_blow_the_budget()
    {
        var policy = new PollingPolicy(TestPlants.Export(), Options.Create(new PollingOptions { NightIntervalMinutes = 5 }));

        Assert.False(policy.FitsBudget(2027));
    }

    [Fact]
    public void Polls_fast_in_daylight_and_slow_at_night()
    {
        var policy = new PollingPolicy(TestPlants.Export(), Options.Create(new PollingOptions()));

        Assert.Equal(TimeSpan.FromMinutes(5), policy.IntervalAt(TestPlants.Tehran(2026, 11, 17, 12)));
        Assert.Equal(TimeSpan.FromMinutes(5), policy.IntervalAt(TestPlants.Tehran(2026, 11, 17, 6, 15)));   // margin before sunrise
        Assert.Equal(TimeSpan.FromMinutes(15), policy.IntervalAt(TestPlants.Tehran(2026, 11, 17, 2)));
    }

    [Fact]
    public void Plant_options_are_validated_with_the_domain_rules()
    {
        var validator = new PlantOptionsValidator();

        Assert.True(validator.Validate(null, new PlantOptions()).Succeeded);
        Assert.True(validator.Validate(null, new PlantOptions { TimeZone = "Mars/Olympus" }).Failed);
        Assert.True(validator.Validate(null, new PlantOptions { Battery = new BatteryOptions { CapacityAh = 0 } }).Failed);
        Assert.True(validator.Validate(null, new PlantOptions { Battery = null }).Succeeded);   // plant without battery
    }

    [Fact]
    public async Task Live_view_assumes_the_typical_outage_load_while_the_grid_is_up()
    {
        var view = await Handler(TestPlants.Tehran(2026, 11, 17, 11, 30)).HandleAsync();

        Assert.NotNull(view);
        Assert.Equal(GridState.Exporting, view.Snapshot.Frame.GridState);
        Assert.Equal(BackupLoadBasis.TypicalOutageLoad, view.Backup!.Basis);
        Assert.Equal(1100, view.Backup.LoadW);
        Assert.NotNull(view.Income);
        Assert.True(view.Income.IsApproximate);
        Assert.False(view.IsStale);
    }

    [Fact]
    public async Task Live_view_uses_the_actual_house_load_during_an_outage()
    {
        var view = await Handler(TestPlants.Tehran(2026, 11, 17, 17, 50)).HandleAsync();

        Assert.NotNull(view);
        Assert.Equal(GridState.Outage, view.Snapshot.Frame.GridState);
        Assert.Equal(BackupLoadBasis.CurrentLoad, view.Backup!.Basis);
        Assert.True(view.Backup.TimeLeft > TimeSpan.Zero);
    }

    [Fact]
    public async Task Live_view_is_stale_when_the_logger_has_been_offline_too_long()
    {
        // reference day: logger offline 09:05–09:50 → at 09:45 the newest data is from 09:04
        var view = await Handler(TestPlants.Tehran(2026, 11, 17, 9, 45)).HandleAsync();

        Assert.NotNull(view);
        Assert.Equal(TestPlants.Tehran(2026, 11, 17, 9, 4), view.Snapshot.Frame.Timestamp);
        Assert.True(view.IsStale);
    }

    private static GetLiveSnapshotHandler Handler(DateTimeOffset now)
    {
        var plant = TestPlants.Export();
        var clock = TestPlants.Clock(now);
        var source = TestPlants.Simulator(plant, clock, o => o.Mode = SimulatorMode.ReferenceDay);
        var store = new InMemoryTelemetry(plant) { Latest = source.GetLiveAsync().GetAwaiter().GetResult() };
        var settings = new SettingsService(new InMemorySettings(), store, plant, Options.Create(new PlantOptions()), Options.Create(new BackupOptions()), clock);
        return new GetLiveSnapshotHandler(store, settings, new ActiveSource(source.Name), Options.Create(new LiveOptions()), clock);
    }
}
