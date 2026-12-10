using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Sunaryx.IntegrationTests.Support;

namespace Sunaryx.IntegrationTests;

/// <summary>
/// The REST API end to end: Simulator → ingest service → PostgreSQL → HTTP. The Simulator runs its reference day
/// (outage 16:30–18:30, logger gap 09:05–09:50) and the clock is moved by the test.
/// </summary>
[Collection(DatabaseTestGroup.Name)]
public sealed class ApiTests(PostgresFixture database)
{
    private static readonly DateTimeOffset Noon = TestApp.Tehran(2026, 11, 17, 11, 30);

    [DatabaseFact]
    public async Task Health_reports_the_database()
    {
        using var app = await TestApp.CreateAsync(database, Noon);

        using var response = await app.Client.GetAsync(new Uri("/health", UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Healthy", await response.Content.ReadAsStringAsync());
    }

    [DatabaseFact]
    public async Task Live_is_503_until_the_ingest_worker_has_stored_something()
    {
        using var app = await TestApp.CreateAsync(database, Noon);

        using var response = await app.Client.GetAsync(new Uri("/api/v1/live", UriKind.Relative));

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }

    [DatabaseFact]
    public async Task Live_serves_the_stored_snapshot_not_the_data_source()
    {
        using var app = await TestApp.CreateAsync(database, Noon);
        await app.PollAsync();
        app.Clock.Advance(TimeSpan.FromHours(3));   // the source would now say 14:30, the database still holds 11:30

        var root = await app.GetJsonAsync("/api/v1/live");

        Assert.Equal("simulator", root.GetProperty("source").GetString());
        Assert.Equal("export-sale", root.GetProperty("plant").GetProperty("profile").GetString());
        Assert.Equal(5.12, root.GetProperty("plant").GetProperty("batteryCapacityKwh").GetDouble(), 3);
        Assert.Equal("2026-11-17T11:30:00+03:30", root.GetProperty("observedAt").GetString());
        Assert.Equal("exporting", root.GetProperty("power").GetProperty("gridState").GetString());
        Assert.InRange(root.GetProperty("power").GetProperty("pvW").GetDouble(), 3000, 4600);
        Assert.Equal("typical-outage-load", root.GetProperty("backup").GetProperty("loadBasis").GetString());
        Assert.True(root.GetProperty("income").GetProperty("isApproximate").GetBoolean());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("today").GetProperty("selfSufficiency").ValueKind);
        Assert.True(root.GetProperty("isStale").GetBoolean());   // 3 h old
    }

    [DatabaseFact]
    public async Task Live_switches_to_outage_mode_when_the_grid_is_down()
    {
        using var app = await TestApp.CreateAsync(database, TestApp.Tehran(2026, 11, 17, 17, 50));
        await app.PollAsync();

        var root = await app.GetJsonAsync("/api/v1/live");

        Assert.Equal("outage", root.GetProperty("power").GetProperty("gridState").GetString());
        Assert.Equal(0, root.GetProperty("power").GetProperty("gridW").GetDouble());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("readings").GetProperty("gridVoltageV").ValueKind);
        Assert.Equal("current-load", root.GetProperty("backup").GetProperty("loadBasis").GetString());
    }

    [DatabaseFact]
    public async Task Frames_return_todays_curve_with_the_logger_gap_listed_and_not_filled()
    {
        using var app = await TestApp.CreateAsync(database, TestApp.Tehran(2026, 11, 17, 10, 0));
        await app.RunCycleAsync();

        var root = await app.GetJsonAsync("/api/v1/frames");

        Assert.Equal("2026-11-17", root.GetProperty("date").GetString());
        var frames = root.GetProperty("frames");
        Assert.InRange(frames.GetArrayLength(), 100, 125);   // 5-min frames 00:00–10:00 minus the gap
        var times = frames.EnumerateArray().Select(f => f.GetProperty("t").GetString()!).ToList();
        Assert.DoesNotContain("2026-11-17T09:20:00+03:30", times);
        var gap = Assert.Single(root.GetProperty("gaps").EnumerateArray());
        Assert.Equal("2026-11-17T09:00:00+03:30", gap.GetProperty("from").GetString());
        Assert.Equal("2026-11-17T09:50:00+03:30", gap.GetProperty("to").GetString());
        Assert.Equal(50, gap.GetProperty("minutes").GetInt32());
    }

    [DatabaseFact]
    public async Task Frames_of_a_past_day_are_served_from_the_backfill()
    {
        using var app = await TestApp.CreateAsync(database, Noon);
        await app.RunCycleAsync();

        var root = await app.GetJsonAsync("/api/v1/frames?date=2026-11-15");

        Assert.InRange(root.GetProperty("frames").GetArrayLength(), 250, 288);
    }

    [DatabaseFact]
    public async Task Frames_with_a_bad_date_are_a_400()
    {
        using var app = await TestApp.CreateAsync(database, Noon);

        using var response = await app.Client.GetAsync(new Uri("/api/v1/frames?date=yesterday", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [DatabaseFact]
    public async Task Energy_days_months_and_years_keep_missing_days_as_gaps()
    {
        using var app = await TestApp.CreateAsync(database, Noon, new()
        {
            ["Sunaryx:Simulator:Mode"] = "Varied",
            ["Sunaryx:Simulator:MissingDayProbability"] = "0.3",
            ["Sunaryx:Ingest:BackfillEnergyDays"] = "60",
        });
        await app.RunCycleAsync();

        var days = await app.GetJsonAsync("/api/v1/energy/days?from=2026-10-01&to=2026-11-17");
        var list = days.GetProperty("days").EnumerateArray().ToList();
        var missing = list.Where(d => d.GetProperty("missing").GetBoolean()).ToList();

        Assert.Equal(5.0, days.GetProperty("peakPowerKw").GetDouble());
        Assert.Equal(48, list.Count);   // 1 Oct … 17 Nov, every date present
        Assert.NotEmpty(missing);
        Assert.All(missing, d =>
        {
            Assert.Equal(JsonValueKind.Null, d.GetProperty("totals").ValueKind);   // null, not zero
            Assert.Equal(JsonValueKind.Null, d.GetProperty("income").ValueKind);
        });
        var real = list.First(d => !d.GetProperty("missing").GetBoolean());
        Assert.InRange(real.GetProperty("totals").GetProperty("productionKwh").GetDouble(), 1, 50);
        Assert.True(real.GetProperty("income").GetDecimal() > 0);
        Assert.True(days.GetProperty("income").GetProperty("isApproximate").GetBoolean());

        var months = await app.GetJsonAsync("/api/v1/energy/months?year=2026");
        var november = months.GetProperty("months").EnumerateArray().Single(m => m.GetProperty("month").GetInt32() == 11);
        var novemberDays = list.Where(d => d.GetProperty("date").GetString()!.StartsWith("2026-11", StringComparison.Ordinal)).ToList();
        Assert.Equal(novemberDays.Count(d => d.GetProperty("missing").GetBoolean()), november.GetProperty("daysMissing").GetInt32());
        Assert.Equal(novemberDays.Count(d => !d.GetProperty("missing").GetBoolean()), november.GetProperty("daysWithData").GetInt32());
        var sum = novemberDays.Where(d => !d.GetProperty("missing").GetBoolean()).Sum(d => d.GetProperty("totals").GetProperty("productionKwh").GetDouble());
        Assert.Equal(sum, november.GetProperty("totals").GetProperty("productionKwh").GetDouble(), 2);

        var years = await app.GetJsonAsync("/api/v1/energy/years");
        Assert.Equal(2026, years.GetProperty("years")[0].GetProperty("year").GetInt32());
    }

    [DatabaseFact]
    public async Task Energy_validates_its_parameters()
    {
        using var app = await TestApp.CreateAsync(database, Noon);

        using var reversed = await app.Client.GetAsync(new Uri("/api/v1/energy/days?from=2026-11-10&to=2026-11-01", UriKind.Relative));
        using var tooLong = await app.Client.GetAsync(new Uri("/api/v1/energy/days?from=2020-01-01&to=2026-11-01", UriKind.Relative));
        using var badYear = await app.Client.GetAsync(new Uri("/api/v1/energy/months?year=1999", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, reversed.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, badYear.StatusCode);
    }

    [DatabaseFact]
    public async Task Energy_before_anything_is_stored_is_empty_not_an_error()
    {
        using var app = await TestApp.CreateAsync(database, Noon);

        var days = await app.GetJsonAsync("/api/v1/energy/days");

        Assert.Equal(JsonValueKind.Null, days.GetProperty("monitoringStart").ValueKind);
        Assert.Equal(0, days.GetProperty("days").GetArrayLength());
    }

    [DatabaseFact]
    public async Task An_outage_seen_by_the_polls_shows_up_in_the_log_with_its_load_profile()
    {
        var start = TestApp.Tehran(2026, 11, 17, 16, 0);
        using var app = await TestApp.CreateAsync(database, start);
        for (var minute = 0; minute <= 180; minute += 5)   // 16:00 … 19:00
        {
            app.Clock.SetUtcNow(start.AddMinutes(minute));
            await app.PollAsync();
        }

        var log = await app.GetJsonAsync("/api/v1/outages");
        var outage = Assert.Single(log.GetProperty("outages").EnumerateArray());

        Assert.Equal("2026-11-17T16:30:00+03:30", outage.GetProperty("start").GetString());
        Assert.Equal("2026-11-17T18:30:00+03:30", outage.GetProperty("end").GetString());
        Assert.Equal(120, outage.GetProperty("durationMinutes").GetInt32());
        Assert.False(outage.GetProperty("ongoing").GetBoolean());
        Assert.InRange(outage.GetProperty("batteryKwh").GetDouble(), 1.0, 5.0);
        Assert.True(outage.GetProperty("minSocPct").GetDouble() < 100);
        Assert.Equal("default", log.GetProperty("typicalLoad").GetProperty("source").GetString());   // one outage is not enough to learn from

        var detail = await app.GetJsonAsync($"/api/v1/outages/{outage.GetProperty("id").GetInt64()}");
        var profile = detail.GetProperty("loadProfile").EnumerateArray().ToList();
        Assert.InRange(profile.Count, 24, 26);   // 16:30 … 18:30 every 5 min
        Assert.All(profile.Take(profile.Count - 1), f => Assert.Equal("outage", f.GetProperty("gridState").GetString()));

        using var unknown = await app.Client.GetAsync(new Uri("/api/v1/outages/42", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [DatabaseFact]
    public async Task A_running_outage_is_reported_as_ongoing()
    {
        using var app = await TestApp.CreateAsync(database, TestApp.Tehran(2026, 11, 17, 17, 50));
        await app.PollAsync();

        var log = await app.GetJsonAsync("/api/v1/outages");

        var outage = Assert.Single(log.GetProperty("outages").EnumerateArray());
        Assert.True(outage.GetProperty("ongoing").GetBoolean());
        Assert.Equal(JsonValueKind.Null, outage.GetProperty("end").ValueKind);
    }

    [DatabaseFact]
    public async Task Devices_and_alarms_are_stored_and_an_alarm_can_be_acknowledged()
    {
        using var app = await TestApp.CreateAsync(database, TestApp.Tehran(2026, 11, 17, 20, 0));
        await app.RunCycleAsync();

        var devices = (await app.GetJsonAsync("/api/v1/devices")).GetProperty("devices");
        Assert.Contains(devices.EnumerateArray(), d => d.GetProperty("kind").GetString() == "inverter");
        Assert.Contains(devices.EnumerateArray(), d => d.GetProperty("kind").GetString() == "collector");

        var alarms = (await app.GetJsonAsync("/api/v1/alarms")).GetProperty("alarms").EnumerateArray().ToList();
        var grid = alarms.First(a => a.GetProperty("code").GetString() == "GRID_LOST");
        var id = grid.GetProperty("id").GetString();
        Assert.Equal(JsonValueKind.Null, grid.GetProperty("acknowledgedAt").ValueKind);

        using var ack = await app.Client.PostAsync(new Uri($"/api/v1/alarms/{id}/acknowledge", UriKind.Relative), content: null);
        using var again = await app.Client.PostAsync(new Uri($"/api/v1/alarms/{id}/acknowledge", UriKind.Relative), content: null);
        using var unknown = await app.Client.PostAsync(new Uri("/api/v1/alarms/nope/acknowledge", UriKind.Relative), content: null);

        Assert.Equal(HttpStatusCode.NoContent, ack.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, again.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        var after = (await app.GetJsonAsync("/api/v1/alarms")).GetProperty("alarms").EnumerateArray().First(a => a.GetProperty("id").GetString() == id);
        Assert.NotEqual(JsonValueKind.Null, after.GetProperty("acknowledgedAt").ValueKind);
    }

    [DatabaseFact]
    public async Task Readings_return_the_grid_voltage_samples_of_the_day()
    {
        var start = TestApp.Tehran(2026, 11, 17, 10, 0);
        using var app = await TestApp.CreateAsync(database, start);
        foreach (var minute in new[] { 0, 5, 10 })
        {
            app.Clock.SetUtcNow(start.AddMinutes(minute));
            await app.PollAsync();
        }

        var root = await app.GetJsonAsync("/api/v1/readings/grid-voltage");

        Assert.Equal("V", root.GetProperty("unit").GetString());
        Assert.Equal(3, root.GetProperty("points").GetArrayLength());
        Assert.InRange(root.GetProperty("points")[0].GetProperty("value").GetDouble(), 220, 240);

        using var unknown = await app.Client.GetAsync(new Uri("/api/v1/readings/humidity", UriKind.Relative));
        Assert.Equal(HttpStatusCode.BadRequest, unknown.StatusCode);
    }

    [DatabaseFact]
    public async Task Settings_default_to_the_configuration_and_a_saved_tariff_and_reserve_change_the_live_view()
    {
        using var app = await TestApp.CreateAsync(database, Noon);
        await app.PollAsync();

        var defaults = await app.GetJsonAsync("/api/v1/settings");
        Assert.Equal(5500, defaults.GetProperty("settings").GetProperty("tariff").GetProperty("pricePerKwh").GetDecimal());
        Assert.Equal("simulator", defaults.GetProperty("dataSource").GetString());
        var before = await app.GetJsonAsync("/api/v1/live");

        var body = JsonNode(defaults.GetProperty("settings"));
        body["tariff"]!["pricePerKwh"] = 6000;
        body["tariff"]!["isConfirmed"] = true;
        body["reserveSocPct"] = 40;
        body["theme"] = "dark";
        using var put = await app.Client.PutAsJsonAsync(new Uri("/api/v1/settings", UriKind.Relative), body);
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        var after = await app.GetJsonAsync("/api/v1/live");
        Assert.Equal(6000, after.GetProperty("income").GetProperty("pricePerKwh").GetDecimal());
        Assert.False(after.GetProperty("income").GetProperty("isApproximate").GetBoolean());
        Assert.Equal(40, after.GetProperty("plant").GetProperty("batteryReserveSocPct").GetDouble());
        Assert.True(after.GetProperty("backup").GetProperty("usableKwh").GetDouble() < before.GetProperty("backup").GetProperty("usableKwh").GetDouble());
        Assert.Equal("dark", (await app.GetJsonAsync("/api/v1/settings")).GetProperty("settings").GetProperty("theme").GetString());
    }

    [DatabaseFact]
    public async Task Invalid_settings_are_a_400_with_field_names_and_nothing_changes()
    {
        using var app = await TestApp.CreateAsync(database, Noon);
        var body = JsonNode((await app.GetJsonAsync("/api/v1/settings")).GetProperty("settings"));
        body["reserveSocPct"] = 99;
        body["tariff"]!["pricePerKwh"] = -5;

        using var put = await app.Client.PutAsJsonAsync(new Uri("/api/v1/settings", UriKind.Relative), body);
        var problem = await put.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.BadRequest, put.StatusCode);
        Assert.True(problem.GetProperty("errors").TryGetProperty("reserveSocPct", out _));
        Assert.True(problem.GetProperty("errors").TryGetProperty("tariff.pricePerKwh", out _));
        Assert.Equal(20, (await app.GetJsonAsync("/api/v1/settings")).GetProperty("settings").GetProperty("reserveSocPct").GetDouble());
    }

    [DatabaseFact]
    public async Task The_api_documentation_is_hidden_by_default_and_served_when_enabled()
    {
        using var hidden = await TestApp.CreateAsync(database, Noon);
        using var hiddenResponse = await hidden.Client.GetAsync(new Uri("/openapi/v1.json", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NotFound, hiddenResponse.StatusCode);

        using var open = await TestApp.CreateAsync(database, Noon, new() { ["Sunaryx:Api:ExposeDocs"] = "true" });
        var doc = await open.GetJsonAsync("/openapi/v1.json");
        var paths = doc.GetProperty("paths").EnumerateObject().Select(p => p.Name).ToList();
        foreach (var expected in new[]
        {
            "/api/v1/live", "/api/v1/frames", "/api/v1/energy/days", "/api/v1/energy/months", "/api/v1/energy/years",
            "/api/v1/devices", "/api/v1/alarms", "/api/v1/outages", "/api/v1/settings", "/api/v1/readings/{metric}",
        })
        {
            Assert.Contains(expected, paths);
        }

        Assert.Equal("Sunaryx API", doc.GetProperty("info").GetProperty("title").GetString());
        using var swagger = await open.Client.GetAsync(new Uri("/swagger/index.html", UriKind.Relative));
        Assert.Equal(HttpStatusCode.OK, swagger.StatusCode);
    }

    [DatabaseFact]
    public async Task The_background_worker_fills_the_database_on_its_own()
    {
        using var app = await TestApp.CreateAsync(database, Noon, worker: true);

        JsonElement? live = null;
        for (var attempt = 0; attempt < 100 && live is null; attempt++)
        {
            using var response = await app.Client.GetAsync(new Uri("/api/v1/live", UriKind.Relative));
            if (response.IsSuccessStatusCode)
            {
                live = await response.Content.ReadFromJsonAsync<JsonElement>();
            }
            else
            {
                await Task.Delay(100);
            }
        }

        Assert.NotNull(live);
        Assert.Equal("exporting", live.Value.GetProperty("power").GetProperty("gridState").GetString());
        var days = await app.GetJsonAsync("/api/v1/energy/days");
        Assert.True(days.GetProperty("days").GetArrayLength() > 0);
    }

    private static System.Text.Json.Nodes.JsonNode JsonNode(JsonElement element) =>
        System.Text.Json.Nodes.JsonNode.Parse(element.GetRawText())!;
}
