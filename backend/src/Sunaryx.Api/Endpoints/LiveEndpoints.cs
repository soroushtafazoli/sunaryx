using Sunaryx.Application.Live;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Api.Endpoints;

/// <summary>
/// Response of <c>GET /api/v1/live</c> and the payload of the SignalR <c>snapshot</c> event — the wire contract for the live page.
/// Units: W, kWh, %.
/// </summary>
public sealed record LiveResponse(
    string Source,
    PlantSummary Plant,
    DateTimeOffset ObservedAt,
    DateTimeOffset ServerTime,
    int AgeSeconds,
    bool IsStale,
    PowerNow Power,
    EnergyDto Today,
    Readings Readings,
    BackupNow? Backup,
    IncomeNow? Income);

public sealed record PlantSummary(string Id, string Name, PlantProfile Profile, double PeakPowerKw, double? BatteryCapacityKwh, double? BatteryReserveSocPct, string TimeZone);

/// <param name="BatteryW">&gt; 0 charging, &lt; 0 discharging.</param>
/// <param name="GridW">&gt; 0 exporting (selling), &lt; 0 importing.</param>
public sealed record PowerNow(double PvW, double? Pv1W, double? Pv2W, double LoadW, double BatteryW, double GridW, double? BatterySocPct, GridState GridState);

public sealed record Readings(double? BatteryTemperatureC, double? InverterTemperatureC, double? GridVoltageV, double? GridFrequencyHz);

/// <param name="TimeLeftMinutes">Until the reserve is reached; null = load fully covered by solar.</param>
public sealed record BackupNow(double UsableKwh, double LoadW, BackupLoadBasis LoadBasis, int? TimeLeftMinutes);

public sealed record IncomeNow(decimal Amount, string Currency, decimal PricePerKwh, bool IsApproximate);

public static class LiveEndpoints
{
    public static IEndpointRouteBuilder MapLiveEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/live", GetLive)
            .WithName("GetLive")
            .WithSummary("Current plant state")
            .WithDescription(
                "The latest stored snapshot: power flows, today's energy counters, the battery backup estimate and (export plants) today's income. "
                + "Read from the database — only the ingest worker talks to the data source. Pushed on every new snapshot through the SignalR hub /hubs/live.")
            .Produces<LiveResponse>()
            .ProducesProblem(StatusCodes.Status503ServiceUnavailable);
        return api;
    }

    private static async Task<IResult> GetLive(GetLiveSnapshotHandler handler, CancellationToken ct)
    {
        var view = await handler.HandleAsync(ct).ConfigureAwait(false);
        return view is null
            ? TypedResults.Problem("No snapshot stored yet: the data source has not reported.", statusCode: StatusCodes.Status503ServiceUnavailable)
            : TypedResults.Ok(ToResponse(view));
    }

    internal static LiveResponse ToResponse(LiveView v)
    {
        var f = v.Snapshot.Frame;
        var p = v.Plant;
        return new LiveResponse(
            v.Source,
            new PlantSummary(p.Id, p.Name, p.Profile, p.PeakPowerKw, p.Battery?.CapacityKwh, p.Battery?.ReserveSocPct, p.TimeZoneId),
            p.ToLocal(f.Timestamp),
            p.ToLocal(v.ServerTime),
            (int)v.Age.TotalSeconds,
            v.IsStale,
            new PowerNow(f.PvPowerW, f.Pv1PowerW, f.Pv2PowerW, f.LoadPowerW, f.BatteryPowerW, f.GridPowerW, f.BatterySocPct, f.GridState),
            EnergyDto.From(v.Snapshot.Today, p.Profile),
            new Readings(v.Snapshot.BatteryTemperatureC, v.Snapshot.InverterTemperatureC, v.Snapshot.GridVoltageV, v.Snapshot.GridFrequencyHz),
            v.Backup is { } b ? new BackupNow(Math.Round(b.UsableKwh, 2), b.LoadW, b.Basis, b.TimeLeft is { } t ? (int)t.TotalMinutes : null) : null,
            v.Income is { } i ? new IncomeNow(i.Amount, i.Currency, i.PricePerKwh, i.IsApproximate) : null);
    }
}
