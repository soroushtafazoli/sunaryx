using Sunaryx.Api.Endpoints;
using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Live;
using Microsoft.AspNetCore.SignalR;

namespace Sunaryx.Api.Hubs;

/// <summary>
/// SignalR hub at <c>/hubs/live</c>. Clients only listen: the server sends the <c>snapshot</c> event (a
/// <see cref="LiveResponse"/>, the same JSON as <c>GET /api/v1/live</c>) when a client connects and each time the ingest
/// worker stores a new snapshot. Receiving nothing for longer than <c>isStale</c> says means the logger is offline.
/// </summary>
public sealed class LiveHub(GetLiveSnapshotHandler live) : Hub
{
    public const string Path = "/hubs/live";
    public const string SnapshotEvent = "snapshot";

    public override async Task OnConnectedAsync()
    {
        // a new tab should not have to wait for the next poll to show something
        if (await live.HandleAsync(Context.ConnectionAborted).ConfigureAwait(false) is { } view)
        {
            await Clients.Caller.SendAsync(SnapshotEvent, LiveEndpoints.ToResponse(view), Context.ConnectionAborted).ConfigureAwait(false);
        }

        await base.OnConnectedAsync().ConfigureAwait(false);
    }
}

/// <summary>Bridges the ingest worker (Application) to the hub: every new snapshot goes to all connected clients.</summary>
internal sealed class SignalRLiveNotifier(IHubContext<LiveHub> hub) : ILiveNotifier
{
    public Task PublishAsync(LiveView view, CancellationToken cancellationToken = default) =>
        hub.Clients.All.SendAsync(LiveHub.SnapshotEvent, LiveEndpoints.ToResponse(view), cancellationToken);
}
