using System.Net.Http.Json;
using System.Text.Json;
using Sunaryx.Application.Ingest;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;

namespace Sunaryx.IntegrationTests.Support;

/// <summary>
/// The whole API hosted in memory against the test database, running on the Simulator with a clock the test moves.
/// The background worker is off by default; tests drive it with <see cref="RunCycleAsync"/> / <see cref="PollAsync"/>.
/// </summary>
internal sealed class TestApp : IDisposable
{
    private readonly WebApplicationFactory<Program> _factory;

    private TestApp(WebApplicationFactory<Program> factory, FakeTimeProvider clock)
    {
        _factory = factory;
        Clock = clock;
        Client = factory.CreateClient();
    }

    public FakeTimeProvider Clock { get; }

    public HttpClient Client { get; }

    public IServiceProvider Services => _factory.Services;

    public TestServer Server => _factory.Server;

    public static async Task<TestApp> CreateAsync(
        PostgresFixture database,
        DateTimeOffset now,
        Dictionary<string, string?>? settings = null,
        bool worker = false)
    {
        await database.ResetAsync();
        var clock = new FakeTimeProvider(now);
        var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing");
            b.UseSetting("ConnectionStrings:Sunaryx", database.ConnectionString);
            b.UseSetting("Sunaryx:Simulator:Mode", "ReferenceDay");
            b.UseSetting("Sunaryx:Ingest:Enabled", worker ? "true" : "false");
            b.UseSetting("Sunaryx:Ingest:BackfillEnergyDays", "30");
            foreach (var (key, value) in settings ?? [])
            {
                b.UseSetting(key, value);
            }

            b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(clock));
        });
        return new TestApp(factory, clock);
    }

    public static DateTimeOffset Tehran(int year, int month, int day, int hour, int minute = 0) =>
        new(year, month, day, hour, minute, 0, TimeSpan.FromHours(3.5));

    /// <summary>One worker wake-up: live poll plus whatever periodic job is due.</summary>
    public async Task RunCycleAsync()
    {
        await using var scope = Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<IngestService>().RunCycleAsync();
    }

    /// <summary>Only the live poll.</summary>
    public async Task PollAsync()
    {
        await using var scope = Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<IngestService>().PollLiveAsync();
    }

    public async Task<T> WithScopeAsync<T>(Func<IServiceProvider, Task<T>> action)
    {
        await using var scope = Services.CreateAsyncScope();
        return await action(scope.ServiceProvider);
    }

    public async Task<JsonElement> GetJsonAsync(string path)
    {
        using var response = await Client.GetAsync(new Uri(path, UriKind.Relative));
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    public void Dispose()
    {
        Client.Dispose();
        _factory.Dispose();
    }
}
