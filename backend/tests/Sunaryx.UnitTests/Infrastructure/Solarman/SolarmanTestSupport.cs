using System.Net;
using System.Text;
using System.Text.Json;
using Sunaryx.Application.Configuration;
using Sunaryx.Application.Polling;
using Sunaryx.Infrastructure.DataSources.Solarman;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

namespace Sunaryx.UnitTests.Infrastructure.Solarman;

/// <summary>Synthetic Solarman responses copied to the test output.</summary>
internal static class Fixtures
{
    public static string Load(string name) =>
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "solarman", name + ".json"));

    public static T Read<T>(string name) =>
        JsonSerializer.Deserialize<T>(Load(name), SolarmanApiClient.Json)!;
}

/// <summary>One recorded request: path (no query), the raw JSON body and the Authorization header.</summary>
internal sealed record SeenRequest(string Path, string Body, string? Authorization);

/// <summary>A fake Solarman server: route by path, record what was sent.</summary>
internal sealed class FakeSolarman : HttpMessageHandler
{
    public const string Token = "test-token-1";

    private readonly Dictionary<string, Func<HttpResponseMessage>[]> _routes = new();
    private readonly Dictionary<string, int> _calls = new();
    private readonly List<SeenRequest> _seen = [];
    private int _tokens;

    public FakeSolarman()
    {
        On("/account/v1.0/token", () => Json($"{{\"success\":true,\"access_token\":\"{Token}-{++_tokens}\",\"expires_in\":\"5183999\",\"token_type\":\"bearer\"}}"));
    }

    public IReadOnlyList<SeenRequest> Seen => _seen;

    public int Count(string path) => _seen.Count(r => r.Path == path);

    /// <summary>Answers the calls to the path in order; the last answer repeats for every further call.</summary>
    public FakeSolarman On(string path, params Func<HttpResponseMessage>[] responses)
    {
        _routes[path] = responses;
        _calls[path] = 0;
        return this;
    }

    public FakeSolarman OnFixture(string path, string fixture) => On(path, () => Json(Fixtures.Load(fixture)));

    public static HttpResponseMessage Json(string json, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    public static HttpResponseMessage Status(HttpStatusCode status) => new(status);

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var path = request.RequestUri!.AbsolutePath;
        var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
        _seen.Add(new SeenRequest(path, body, request.Headers.Authorization?.ToString()));
        if (!_routes.TryGetValue(path, out var responses))
        {
            return Json("{\"success\":false,\"code\":\"404\",\"msg\":\"no route\"}", HttpStatusCode.NotFound);
        }

        var index = Math.Min(_calls[path]++, responses.Length - 1);
        return responses[index]();
    }
}

internal sealed class SolarmanHarness
{
    public FakeSolarman Server { get; } = new();
    public FakeTimeProvider Clock { get; }
    public SolarmanOptions Options { get; }
    public PollingOptions Polling { get; }
    public SolarmanCallGate Gate { get; }
    public SolarmanApiClient Client { get; }
    public SolarmanDataSource Source { get; }

    public SolarmanHarness(DateTimeOffset? now = null, Action<SolarmanOptions>? configure = null, Action<PollingOptions>? polling = null)
    {
        Clock = new FakeTimeProvider(now ?? TestPlants.Tehran(2026, 11, 17, 17, 30));
        Options = new SolarmanOptions
        {
            AppId = "123456",
            AppSecret = "secret-value-for-tests",
            Email = "someone@example.test",
            PasswordSha256 = new string('a', 64),
            RetryBaseDelaySeconds = 2,
            MaxRetries = 3,
        };
        configure?.Invoke(Options);
        Polling = new PollingOptions();
        polling?.Invoke(Polling);
        Gate = new SolarmanCallGate(Microsoft.Extensions.Options.Options.Create(Polling), Clock);
        var http = new HttpClient(Server) { BaseAddress = Options.BaseUrl };
        Client = new SolarmanApiClient(http, Microsoft.Extensions.Options.Options.Create(Options), Gate, Clock, NullLogger<SolarmanApiClient>.Instance);
        Source = new SolarmanDataSource(Client, Microsoft.Extensions.Options.Options.Create(Options), TestPlants.Export(), Clock);
    }

    /// <summary>Serves synthetic station and device responses over the test HTTP handler.</summary>
    public SolarmanHarness WithPlantFixtures()
    {
        Server
            .OnFixture("/station/v1.0/list", "01_station_list")
            .OnFixture("/station/v1.0/realTime", "02_station_realtime")
            .OnFixture("/station/v1.0/device", "06_station_devices")
            .On("/device/v1.0/currentData", () => Json(Fixtures.Load("10_inverter_current")))
            .On("/station/v1.0/history", () => Json(Fixtures.Load("03_station_history_frames_today")));
        return this;
    }

    private static HttpResponseMessage Json(string json) => FakeSolarman.Json(json);

    /// <summary>Runs a task that waits on fake time (retry back-off, rate limit) by moving the clock forward.</summary>
    public async Task<T> RunAsync<T>(Task<T> task)
    {
        for (var i = 0; i < 100_000 && !task.IsCompleted; i++)
        {
            Clock.Advance(TimeSpan.FromMilliseconds(500));
            await Task.Delay(1);
        }

        return await task;
    }

    public Task RunAsync(Task task) => RunAsync(Wrap(task));

    private static async Task<int> Wrap(Task t)
    {
        await t;
        return 0;
    }
}
