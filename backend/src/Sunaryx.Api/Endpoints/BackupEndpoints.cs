using Sunaryx.Application.Outages;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Plants;

namespace Sunaryx.Api.Endpoints;

/// <summary>An outage and how the house got through it. Energy in kWh, power in W, state of charge in %.</summary>
/// <param name="Id">The start instant in Unix seconds — use it with <c>/outages/{id}</c>.</param>
/// <param name="Ongoing">The grid is still down.</param>
/// <param name="DurationMinutes">Null while ongoing.</param>
/// <param name="BatteryKwh">Drawn from the battery.</param>
/// <param name="SolarKwh">Covered directly by solar.</param>
/// <param name="AverageLoadW">Energy used over duration; null while ongoing or for a zero-length outage.</param>
public sealed record OutageDto(
    long Id,
    DateTimeOffset Start,
    DateTimeOffset? End,
    bool Ongoing,
    int? DurationMinutes,
    double BatteryKwh,
    double SolarKwh,
    double EnergyUsedKwh,
    double? MinSocPct,
    double PeakLoadW,
    double? AverageLoadW)
{
    internal static OutageDto From(Outage o, Plant plant) => new(
        o.Start.ToUnixTimeSeconds(),
        plant.ToLocal(o.Start),
        o.End is { } e ? plant.ToLocal(e) : null,
        o.IsOngoing,
        o.Duration is { } d ? (int)Math.Round(d.TotalMinutes) : null,
        o.BatteryKwh,
        o.SolarKwh,
        Math.Round(o.EnergyUsedKwh, 3),
        o.MinSocPct,
        o.PeakLoadW,
        o.Duration is { TotalHours: > 0 } dur ? Math.Round(o.EnergyUsedKwh * 1000 / dur.TotalHours) : null);
}

/// <summary>The load the "how long would the battery last" estimate assumes while the grid is up.</summary>
/// <param name="Source">manual (typed in settings), learned (median of past outages) or default (auto, but not enough outages yet).</param>
/// <param name="SampleCount">Outages the learned figure is based on.</param>
public sealed record TypicalLoadDto(double LoadW, OutageLoadSource Source, int SampleCount);

public sealed record OutagesResponse(TypicalLoadDto TypicalLoad, IReadOnlyList<OutageDto> Outages);

/// <param name="LoadProfile">Frames from the outage start to just after its end: load, solar, battery and state of charge.</param>
public sealed record OutageDetailResponse(OutageDto Outage, IReadOnlyList<FrameDto> LoadProfile);

public static class BackupEndpoints
{
    private const int DefaultDays = 90;

    public static IEndpointRouteBuilder MapBackupEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/outages", GetOutages)
            .WithName("GetOutages")
            .WithSummary("Grid outage log")
            .WithDescription(
                $"Outages that overlap `from`…`to` (plant dates; default: the last {DefaultDays} days), newest first, with the typical outage load. "
                + "Outages are derived from the live polls (the cloud's history cannot show them); one that began between two polls is dated to the first poll that saw it.")
            .Produces<OutagesResponse>()
            .ProducesValidationProblem();

        api.MapGet("/outages/{id:long}", GetOutage)
            .WithName("GetOutage")
            .WithSummary("One outage with its load profile")
            .Produces<OutageDetailResponse>()
            .ProducesProblem(StatusCodes.Status404NotFound);
        return api;
    }

    private static async Task<IResult> GetOutages(GetOutagesHandler handler, Plant plant, TimeProvider time, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        var end = to ?? plant.LocalDate(time.GetUtcNow());
        var start = from ?? end.AddDays(-DefaultDays);
        if (start > end || end.DayNumber - start.DayNumber > GetOutagesHandler.MaxDays)
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["from"] = [$"`from` must not be after `to`, and the range at most {GetOutagesHandler.MaxDays} days."],
            });
        }

        var view = await handler.GetAsync(plant.DayBounds(start).Start, plant.DayBounds(end).End, ct).ConfigureAwait(false);
        var p = view.Settings.Plant;
        return TypedResults.Ok(new OutagesResponse(
            new TypicalLoadDto(view.Settings.OutageLoad.LoadW, view.Settings.OutageLoadSource, view.Settings.OutageLoad.SampleCount),
            view.Outages.Select(o => OutageDto.From(o, p)).ToList()));
    }

    private static async Task<IResult> GetOutage(GetOutagesHandler handler, long id, CancellationToken ct)
    {
        var detail = await handler.GetDetailAsync(DateTimeOffset.FromUnixTimeSeconds(id), ct).ConfigureAwait(false);
        if (detail is null)
        {
            return TypedResults.Problem($"No outage with id {id}.", statusCode: StatusCodes.Status404NotFound);
        }

        var plant = detail.Settings.Plant;
        return TypedResults.Ok(new OutageDetailResponse(
            OutageDto.From(detail.Outage, plant),
            detail.Profile.Select(f => FrameDto.From(f, plant)).ToList()));
    }
}
