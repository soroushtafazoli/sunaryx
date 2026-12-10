using System.Net;
using Sunaryx.Infrastructure.DataSources.Solarman;

namespace Sunaryx.UnitTests.Infrastructure.Solarman;

public class SolarmanApiClientTests
{
    private const string Ok = "{\"success\":true,\"generationPower\":1000,\"lastUpdateTime\":1794923233}";

    private static SolarmanHarness Harness(Action<SolarmanOptions>? configure = null, Action<Sunaryx.Application.Polling.PollingOptions>? polling = null) =>
        new(configure: configure, polling: polling);

    [Fact]
    public async Task The_token_is_fetched_once_and_cached_for_later_calls()
    {
        var h = Harness();
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));

        await h.Client.GetRealTimeAsync("100001", default);
        await h.Client.GetRealTimeAsync("100001", default);
        h.Clock.Advance(TimeSpan.FromDays(30));
        await h.Client.GetRealTimeAsync("100001", default);

        Assert.Equal(1, h.Server.Count("/account/v1.0/token"));
        Assert.All(h.Server.Seen.Where(r => r.Path == "/station/v1.0/realTime"), r => Assert.Equal($"bearer {FakeSolarman.Token}-1", r.Authorization));
    }

    [Fact]
    public async Task The_token_is_renewed_shortly_before_its_60_days_end()
    {
        var h = Harness();
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));

        await h.Client.GetRealTimeAsync("100001", default);
        h.Clock.Advance(TimeSpan.FromDays(58.5)); // expires_in ≈ 60 days, renewed 2 days before
        await h.Client.GetRealTimeAsync("100001", default);

        Assert.Equal(2, h.Server.Count("/account/v1.0/token"));
        Assert.Equal($"bearer {FakeSolarman.Token}-2", h.Server.Seen[^1].Authorization);
    }

    [Fact]
    public async Task The_login_sends_the_app_id_in_the_query_and_never_the_plain_password()
    {
        var h = Harness();
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));

        await h.Client.GetRealTimeAsync("100001", default);

        var login = h.Server.Seen.Single(r => r.Path == "/account/v1.0/token");
        Assert.Contains("\"password\":\"" + h.Options.PasswordSha256 + "\"", login.Body, StringComparison.Ordinal);
        Assert.Null(login.Authorization);
    }

    [Fact]
    public async Task An_expired_token_is_replaced_once_and_the_call_repeated()
    {
        var h = Harness();
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Status(HttpStatusCode.Unauthorized), () => FakeSolarman.Json(Ok));

        var result = await h.Client.GetRealTimeAsync("100001", default);

        Assert.Equal(1000, result.GenerationPower);
        Assert.Equal(2, h.Server.Count("/account/v1.0/token"));
        Assert.Equal($"bearer {FakeSolarman.Token}-2", h.Server.Seen[^1].Authorization);
    }

    [Fact]
    public async Task A_token_error_in_the_body_is_treated_like_a_401()
    {
        var h = Harness();
        h.Server.On(
            "/station/v1.0/realTime",
            () => FakeSolarman.Json("{\"success\":false,\"code\":\"2101010\",\"msg\":\"token is invalid\"}"),
            () => FakeSolarman.Json(Ok));

        var result = await h.Client.GetRealTimeAsync("100001", default);

        Assert.Equal(1000, result.GenerationPower);
        Assert.Equal(2, h.Server.Count("/account/v1.0/token"));
    }

    [Fact]
    public async Task A_token_that_keeps_being_rejected_fails_instead_of_looping()
    {
        var h = Harness();
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Status(HttpStatusCode.Unauthorized));

        await Assert.ThrowsAsync<SolarmanApiException>(() => h.Client.GetRealTimeAsync("100001", default));

        Assert.Equal(2, h.Server.Count("/station/v1.0/realTime"));
    }

    [Fact]
    public async Task Server_errors_are_retried_with_doubling_delays()
    {
        var h = Harness();
        h.Server.On(
            "/station/v1.0/realTime",
            () => FakeSolarman.Status(HttpStatusCode.ServiceUnavailable),
            () => FakeSolarman.Status(HttpStatusCode.BadGateway),
            () => FakeSolarman.Json(Ok));
        var started = h.Clock.GetUtcNow();

        var result = await h.RunAsync(h.Client.GetRealTimeAsync("100001", default));

        Assert.Equal(1000, result.GenerationPower);
        Assert.Equal(3, h.Server.Count("/station/v1.0/realTime"));
        Assert.True(h.Clock.GetUtcNow() - started >= TimeSpan.FromSeconds(2 + 4)); // 2 s, then 4 s
    }

    [Fact]
    public async Task Retries_stop_after_the_configured_number_and_the_error_says_so()
    {
        var h = Harness(o => o.MaxRetries = 2);
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Status(HttpStatusCode.InternalServerError));

        var ex = await Assert.ThrowsAsync<SolarmanApiException>(() => h.RunAsync(h.Client.GetRealTimeAsync("100001", default)));

        Assert.Equal(3, h.Server.Count("/station/v1.0/realTime"));
        Assert.Contains("3 attempts", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Rate_limit_responses_wait_for_retry_after()
    {
        var h = Harness();
        h.Server.On(
            "/station/v1.0/realTime",
            () =>
            {
                var r = FakeSolarman.Status(HttpStatusCode.TooManyRequests);
                r.Headers.RetryAfter = new System.Net.Http.Headers.RetryConditionHeaderValue(TimeSpan.FromSeconds(30));
                return r;
            },
            () => FakeSolarman.Json(Ok));
        var started = h.Clock.GetUtcNow();

        await h.RunAsync(h.Client.GetRealTimeAsync("100001", default));

        Assert.True(h.Clock.GetUtcNow() - started >= TimeSpan.FromSeconds(30));
    }

    [Fact]
    public async Task Client_errors_and_api_error_codes_are_not_retried()
    {
        var h = Harness();
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json("{\"success\":false,\"code\":\"2101001\",\"msg\":\"station not found\"}"));

        var ex = await Assert.ThrowsAsync<SolarmanApiException>(() => h.Client.GetRealTimeAsync("100001", default));

        Assert.Equal("2101001", ex.Code);
        Assert.Equal(1, h.Server.Count("/station/v1.0/realTime"));
    }

    [Fact]
    public async Task A_wrong_password_is_reported_without_retrying_the_login()
    {
        var h = Harness();
        h.Server.On("/account/v1.0/token", () => FakeSolarman.Json("{\"success\":false,\"code\":\"2101025\",\"msg\":\"account or password is incorrect\"}"));

        var ex = await Assert.ThrowsAsync<SolarmanApiException>(() => h.Client.GetRealTimeAsync("100001", default));

        Assert.Equal("2101025", ex.Code);
        Assert.Equal(1, h.Server.Count("/account/v1.0/token"));
        Assert.DoesNotContain(h.Options.AppSecret!, ex.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(h.Options.PasswordSha256!, ex.Message, StringComparison.Ordinal);
    }

    private const string Locked = "{\"success\":false,\"code\":\"2101009\",\"msg\":\"appId or api is locked\"}";
    private const string FreshToken = "{\"success\":true,\"access_token\":\"after-pause\",\"expires_in\":\"5183999\",\"token_type\":\"bearer\"}";

    [Fact]
    public async Task After_a_refused_login_other_calls_fail_at_once_without_logging_in_again()
    {
        var h = Harness();
        h.Server.On("/account/v1.0/token", () => FakeSolarman.Json(Locked));

        await Assert.ThrowsAsync<SolarmanApiException>(() => h.Client.GetRealTimeAsync("100001", default));
        h.Clock.Advance(TimeSpan.FromMinutes(29));
        var again = await Assert.ThrowsAsync<SolarmanApiException>(() => h.Client.ListStationsAsync(default));

        Assert.Equal("2101009", again.Code);
        Assert.Contains("No new login before", again.Message, StringComparison.Ordinal);
        Assert.Equal(1, h.Server.Count("/account/v1.0/token"));
    }

    [Fact]
    public async Task The_login_is_tried_again_once_the_pause_is_over()
    {
        var h = Harness(o => o.LoginPauseAfterRefusalMinutes = 10);
        h.Server.On("/account/v1.0/token", () => FakeSolarman.Json(Locked), () => FakeSolarman.Json(FreshToken));
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));

        await Assert.ThrowsAsync<SolarmanApiException>(() => h.Client.GetRealTimeAsync("100001", default));
        h.Clock.Advance(TimeSpan.FromMinutes(10));
        var result = await h.Client.GetRealTimeAsync("100001", default);

        Assert.Equal(1000, result.GenerationPower);
        Assert.Equal(2, h.Server.Count("/account/v1.0/token"));
        Assert.Equal("bearer after-pause", h.Server.Seen[^1].Authorization);
    }

    [Fact]
    public async Task Missing_credentials_fail_before_any_request_is_sent()
    {
        var h = Harness(o => o.AppSecret = null);

        var ex = await Assert.ThrowsAsync<SolarmanApiException>(() => h.Client.GetRealTimeAsync("100001", default));

        Assert.Contains("user-secrets", ex.Message, StringComparison.Ordinal);
        Assert.Empty(h.Server.Seen);
    }

    [Fact]
    public async Task Numeric_station_ids_are_sent_as_numbers()
    {
        var h = Harness();
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));

        await h.Client.GetRealTimeAsync("322", default);

        Assert.Contains("\"stationId\":322", h.Server.Seen[^1].Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Bursts_are_held_back_to_the_per_minute_limit()
    {
        var h = Harness(polling: p => p.MaxCallsPerMinute = 5);
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));
        var started = h.Clock.GetUtcNow();

        // 1 login + 7 calls = 8 requests; only 5 fit in the first minute
        await h.RunAsync(Task.Run(async () =>
        {
            for (var i = 0; i < 7; i++)
            {
                await h.Client.GetRealTimeAsync("100001", default);
            }

            return 0;
        }));

        Assert.True(h.Clock.GetUtcNow() - started >= TimeSpan.FromMinutes(1));
        Assert.Equal(8, h.Gate.CallsThisYear);
    }

    [Fact]
    public async Task No_call_is_made_once_the_yearly_quota_is_used_up()
    {
        var h = Harness(polling: p => p.YearlyQuota = 3);
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));

        await h.Client.GetRealTimeAsync("100001", default); // login + call
        await h.Client.GetRealTimeAsync("100001", default); // 3rd call

        var ex = await Assert.ThrowsAsync<SolarmanQuotaExceededException>(() => h.Client.GetRealTimeAsync("100001", default));
        Assert.Equal(3, ex.Used);
        Assert.Equal(3, h.Server.Seen.Count);
    }

    [Fact]
    public async Task The_quota_counter_starts_again_in_the_new_year()
    {
        var h = new SolarmanHarness(new DateTimeOffset(2026, 12, 31, 12, 0, 0, TimeSpan.Zero), polling: p => p.YearlyQuota = 2);
        h.Server.On("/station/v1.0/realTime", () => FakeSolarman.Json(Ok));
        await h.Client.GetRealTimeAsync("100001", default);
        Assert.Equal(2, h.Gate.CallsThisYear);

        h.Clock.Advance(TimeSpan.FromDays(2));

        Assert.Equal(0, h.Gate.CallsThisYear);
        await h.Client.GetRealTimeAsync("100001", default);
        Assert.Equal(1, h.Gate.CallsThisYear); // token still valid: one call
    }
}
