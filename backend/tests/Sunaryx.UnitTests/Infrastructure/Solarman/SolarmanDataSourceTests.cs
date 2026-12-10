using Sunaryx.Application;
using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Configuration;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Telemetry;
using Sunaryx.Infrastructure;
using Sunaryx.Infrastructure.DataSources.Solarman;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Sunaryx.UnitTests.Infrastructure.Solarman;

public class SolarmanDataSourceTests
{
    private static SolarmanHarness Plant() => new SolarmanHarness().WithPlantFixtures();

    [Fact]
    public async Task Live_costs_two_calls_after_the_one_time_lookup_of_station_and_inverter()
    {
        var h = Plant();

        var live = await h.Source.GetLiveAsync();
        var firstRound = h.Gate.CallsThisYear;
        await h.Source.GetLiveAsync();

        Assert.Equal(96, live!.Frame.BatterySocPct);
        Assert.Equal(1, h.Server.Count("/station/v1.0/list"));
        Assert.Equal(1, h.Server.Count("/station/v1.0/device"));
        Assert.Equal(firstRound + 2, h.Gate.CallsThisYear); // realTime + currentData, nothing else
        var current = h.Server.Seen.First(r => r.Path == "/device/v1.0/currentData");
        Assert.Contains("\"deviceSn\":\"INV0001\"", current.Body, StringComparison.Ordinal); // the INVERTER, not the collector
    }

    [Fact]
    public async Task Configured_ids_skip_the_lookups()
    {
        var h = new SolarmanHarness(configure: o => { o.StationId = "555"; o.InverterSn = "SN-PINNED"; }).WithPlantFixtures();

        await h.Source.GetLiveAsync();

        Assert.Equal(0, h.Server.Count("/station/v1.0/list"));
        Assert.Equal(0, h.Server.Count("/station/v1.0/device"));
        Assert.Contains("\"stationId\":555", h.Server.Seen.Single(r => r.Path == "/station/v1.0/realTime").Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Frames_request_the_five_minute_curve_of_one_day_and_return_only_that_day()
    {
        var h = Plant();

        var frames = await h.Source.GetFramesAsync(new DateOnly(2026, 11, 17));
        var other = await h.Source.GetFramesAsync(new DateOnly(2026, 11, 16)); // the fixture is all Nov 17

        Assert.Equal(4, frames.Count);
        var request = h.Server.Seen.First(r => r.Path == "/station/v1.0/history");
        Assert.Contains("\"timeType\":1", request.Body, StringComparison.Ordinal);
        Assert.Contains("\"startTime\":\"2026-11-17\"", request.Body, StringComparison.Ordinal);
        Assert.Contains("\"endTime\":\"2026-11-17\"", request.Body, StringComparison.Ordinal);
        Assert.Empty(other);
    }

    [Fact]
    public async Task Daily_energy_over_30_days_is_one_call_and_keeps_the_missing_days()
    {
        var h = Plant();
        h.Server.OnFixture("/station/v1.0/history", "04_station_history_days_30");

        var days = await h.Source.GetDailyEnergyAsync(new DateOnly(2026, 10, 19), new DateOnly(2026, 11, 17));

        Assert.Equal(30, days.Count);
        Assert.Equal(5, days.Count(d => d.IsMissing));
        Assert.Equal(1, h.Server.Count("/station/v1.0/history"));
    }

    [Fact]
    public async Task Longer_ranges_are_split_into_30_day_calls_and_never_go_past_today()
    {
        var h = Plant();
        h.Server.On("/station/v1.0/history", () => FakeSolarman.Json("{\"success\":true,\"stationDataItems\":[]}"));

        var days = await h.Source.GetDailyEnergyAsync(new DateOnly(2026, 9, 1), new DateOnly(2026, 12, 31));

        // Sep 1 … Nov 17 = 78 days → 3 calls (30 + 30 + 18)
        Assert.Equal(78, days.Count);
        Assert.All(days, d => Assert.True(d.IsMissing));
        var ranges = h.Server.Seen.Where(r => r.Path == "/station/v1.0/history").Select(r => r.Body).ToList();
        Assert.Equal(3, ranges.Count);
        Assert.Contains("\"startTime\":\"2026-09-01\",\"endTime\":\"2026-09-30\"", ranges[0], StringComparison.Ordinal);
        Assert.Contains("\"startTime\":\"2026-10-31\",\"endTime\":\"2026-11-17\"", ranges[2], StringComparison.Ordinal);
        Assert.Empty(await h.Source.GetDailyEnergyAsync(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 5)));
    }

    [Fact]
    public async Task Monthly_energy_asks_for_january_up_to_the_current_month()
    {
        var h = Plant();
        h.Server.OnFixture("/station/v1.0/history", "05_station_history_months_12");

        var months = await h.Source.GetMonthlyEnergyAsync(2026);

        Assert.Equal([9, 10, 11], months.Select(m => m.Month));
        var body = h.Server.Seen.Single(r => r.Path == "/station/v1.0/history").Body;
        Assert.Contains("\"timeType\":3", body, StringComparison.Ordinal);
        Assert.Contains("\"startTime\":\"2026-01\",\"endTime\":\"2026-11\"", body, StringComparison.Ordinal);
        Assert.Empty(await h.Source.GetMonthlyEnergyAsync(2027));
    }

    [Fact]
    public async Task Devices_list_the_logger_and_the_inverter_with_their_details()
    {
        var h = Plant();
        h.Server.On(
            "/device/v1.0/currentData",
            () => FakeSolarman.Json(Fixtures.Load("10_collector_current")),
            () => FakeSolarman.Json(Fixtures.Load("10_inverter_current")));

        var devices = await h.Source.GetDevicesAsync();

        Assert.Equal([DeviceKind.Collector, DeviceKind.Inverter], devices.Select(d => d.Kind));
        Assert.Equal(54, devices[0].SignalStrengthPct);
        Assert.Equal("DEMO-5K", devices[1].Model);
    }

    [Fact]
    public async Task Alarms_are_paged_and_filtered_to_the_requested_period()
    {
        var h = Plant();
        var page1 = string.Join(",", Enumerable.Range(0, 50).Select(i =>
            $"{{\"deviceSn\":\"INV0001\",\"ruleId\":{i},\"showName\":\"A{i}\",\"level\":1,\"alertTime\":{1794900000 + i * 60}}}"));
        h.Server.On(
            "/station/v1.0/alert",
            () => FakeSolarman.Json($"{{\"success\":true,\"total\":51,\"stationAlertItems\":[{page1}]}}"),
            () => FakeSolarman.Json("{\"success\":true,\"total\":51,\"stationAlertItems\":[{\"deviceSn\":\"INV0001\",\"ruleId\":99,\"showName\":\"Old\",\"level\":2,\"alertTime\":1700000000}]}"));

        var from = DateTimeOffset.FromUnixTimeSeconds(1794900000);
        var alarms = await h.Source.GetAlarmsAsync(from, from.AddHours(1));

        Assert.Equal(2, h.Server.Count("/station/v1.0/alert"));
        Assert.Equal(50, alarms.Count);
        Assert.DoesNotContain(alarms, a => a.Message == "Old");
    }

    [Fact]
    public async Task An_account_without_stations_gives_a_clear_error()
    {
        var h = new SolarmanHarness();
        h.Server.On("/station/v1.0/list", () => FakeSolarman.Json("{\"success\":true,\"total\":0,\"stationList\":[]}"));

        var ex = await Assert.ThrowsAsync<SolarmanApiException>(() => h.Source.GetLiveAsync());

        Assert.Contains("no stations", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void It_declares_what_it_can_deliver()
    {
        var h = Plant();

        Assert.Equal("solarman-cloud", h.Source.Name);
        Assert.True(h.Source.Capabilities.HasFlag(DataSourceCapabilities.DailyEnergy | DataSourceCapabilities.Alarms | DataSourceCapabilities.Devices));
        Assert.False(h.Source.Capabilities.HasFlag(DataSourceCapabilities.StringData)); // no PV1/PV2 energy or frames
    }

    // ---- registration ----

    private static ServiceProvider Services(Dictionary<string, string?> settings)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSunaryxApplication(configuration);
        services.AddSunaryxInfrastructure(configuration);
        return services.BuildServiceProvider();
    }

    [Fact]
    public void Kind_SolarmanCloud_registers_the_cloud_source()
    {
        using var sp = Services(new()
        {
            ["Sunaryx:DataSource:Kind"] = "SolarmanCloud",
            ["Sunaryx:Solarman:AppId"] = "1",
            ["Sunaryx:Solarman:AppSecret"] = "s",
            ["Sunaryx:Solarman:Email"] = "a@example.test",
            ["Sunaryx:Solarman:PasswordSha256"] = new string('b', 64),
        });

        Assert.IsType<SolarmanDataSource>(sp.GetRequiredService<IInverterDataSource>());
    }

    [Fact]
    public void Kind_SolarmanCloud_without_credentials_fails_with_a_message_naming_the_settings()
    {
        using var sp = Services(new() { ["Sunaryx:DataSource:Kind"] = "SolarmanCloud" });

        var ex = Assert.Throws<OptionsValidationException>(() => sp.GetRequiredService<IOptions<SolarmanOptions>>().Value);

        Assert.Contains("user-secrets", ex.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("PasswordSha256 = ", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void The_simulator_stays_the_default()
    {
        using var sp = Services([]);

        Assert.Equal("simulator", sp.GetRequiredService<IInverterDataSource>().Name);
    }
}
