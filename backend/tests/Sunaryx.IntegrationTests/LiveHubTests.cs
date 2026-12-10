using System.Text.Json;
using System.Threading.Channels;
using Sunaryx.IntegrationTests.Support;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;

namespace Sunaryx.IntegrationTests;

/// <summary>The SignalR hub at /hubs/live pushes each new snapshot (same JSON as GET /live).</summary>
[Collection(DatabaseTestGroup.Name)]
public sealed class LiveHubTests(PostgresFixture database)
{
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(10);

    [DatabaseFact]
    public async Task A_new_client_gets_the_latest_snapshot_and_every_new_one_after_it()
    {
        var start = TestApp.Tehran(2026, 11, 17, 11, 0);
        using var app = await TestApp.CreateAsync(database, start);
        await app.PollAsync();   // 11:00 is stored before anyone connects

        await using var connection = Connect(app);
        var received = Channel.CreateUnbounded<JsonElement>();
        connection.On<JsonElement>("snapshot", s => received.Writer.TryWrite(s));
        await connection.StartAsync();

        var onConnect = await Next(received);
        Assert.Equal("2026-11-17T11:00:00+03:30", onConnect.GetProperty("observedAt").GetString());

        app.Clock.SetUtcNow(start.AddMinutes(5));
        await app.PollAsync();
        var pushed = await Next(received);
        Assert.Equal("2026-11-17T11:05:00+03:30", pushed.GetProperty("observedAt").GetString());
        Assert.Equal("exporting", pushed.GetProperty("power").GetProperty("gridState").GetString());   // kebab-case enums, like REST
        Assert.True(pushed.TryGetProperty("income", out _));
    }

    [DatabaseFact]
    public async Task A_snapshot_that_is_not_new_is_not_pushed()
    {
        var start = TestApp.Tehran(2026, 11, 17, 9, 20);   // logger offline 09:05–09:50: the source repeats the 09:04 upload
        using var app = await TestApp.CreateAsync(database, start);
        await app.PollAsync();

        await using var connection = Connect(app);
        var received = Channel.CreateUnbounded<JsonElement>();
        connection.On<JsonElement>("snapshot", s => received.Writer.TryWrite(s));
        await connection.StartAsync();
        await Next(received);   // the one sent on connect

        app.Clock.SetUtcNow(start.AddMinutes(10));
        await app.PollAsync();

        using var quiet = new CancellationTokenSource(TimeSpan.FromMilliseconds(500));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(async () => await received.Reader.ReadAsync(quiet.Token));
    }

    private static HubConnection Connect(TestApp app) =>
        new HubConnectionBuilder()
            .WithUrl(new Uri(app.Server.BaseAddress, "/hubs/live"), o =>
            {
                o.HttpMessageHandlerFactory = _ => app.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling;
            })
            .Build();

    private static async Task<JsonElement> Next(Channel<JsonElement> channel)
    {
        using var timeout = new CancellationTokenSource(Wait);
        return await channel.Reader.ReadAsync(timeout.Token);
    }
}
