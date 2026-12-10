using Sunaryx.Application.Energy;
using Sunaryx.Application.Frames;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Api.Endpoints;

/// <param name="Gaps">Stretches without frames (logger offline). Draw them as holes; nothing is interpolated.</param>
public sealed record FramesResponse(DateOnly Date, string TimeZone, IReadOnlyList<FrameDto> Frames, IReadOnlyList<GapDto> Gaps);

public sealed record GapDto(DateTimeOffset From, DateTimeOffset To, int Minutes);

public sealed record ReadingPointDto(DateTimeOffset T, double Value);

/// <param name="Unit">V, Hz or °C.</param>
public sealed record ReadingsResponse(string Metric, string Unit, DateOnly Date, IReadOnlyList<ReadingPointDto> Points);

/// <param name="Missing">The source has no record for this day. <c>totals</c> is then null — it is not zero.</param>
/// <param name="Income">Export income at the current tariff; export-sale plants only.</param>
public sealed record EnergyDayDto(DateOnly Date, bool Missing, EnergyDto? Totals, decimal? Income);

/// <param name="MonitoringStart">First day with a record; earlier dates are "before monitoring", not missing.</param>
/// <param name="PeakPowerKw">Installed kWp, for specific yield (kWh/kWp).</param>
public sealed record EnergyDaysResponse(DateOnly? MonitoringStart, double PeakPowerKw, IncomeInfo? Income, IReadOnlyList<EnergyDayDto> Days);

/// <param name="DaysWithData">Days that contribute to <c>totals</c>.</param>
/// <param name="DaysMissing">Days from monitoring start to today (within the month) without a record.</param>
public sealed record EnergyMonthDto(int Year, int Month, EnergyDto Totals, int DaysWithData, int DaysMissing, decimal? Income);

public sealed record EnergyMonthsResponse(int Year, DateOnly? MonitoringStart, double PeakPowerKw, IncomeInfo? Income, IReadOnlyList<EnergyMonthDto> Months);

public sealed record EnergyYearDto(int Year, EnergyDto Totals, int DaysWithData, int DaysMissing, decimal? Income);

public sealed record EnergyYearsResponse(DateOnly? MonitoringStart, double PeakPowerKw, IncomeInfo? Income, IReadOnlyList<EnergyYearDto> Years);

public static class HistoryEndpoints
{
    private const int DefaultDays = 30;

    public static IEndpointRouteBuilder MapHistoryEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/frames", GetFrames)
            .WithName("GetFrames")
            .WithSummary("Power curve of one day")
            .WithDescription("All stored frames of a plant-local day (default: today), oldest first, plus the gaps between them. Missing frames stay missing.")
            .Produces<FramesResponse>();

        api.MapGet("/readings/{metric}", GetReadings)
            .WithName("GetReadings")
            .WithSummary("Slow measurements over one day")
            .WithDescription("metric = grid-voltage | grid-frequency | battery-temperature | inverter-temperature. Samples come from the live polls; the grid voltage is absent during an outage.")
            .Produces<ReadingsResponse>()
            .ProducesValidationProblem();

        api.MapGet("/energy/days", GetDays)
            .WithName("GetEnergyDays")
            .WithSummary("Daily energy")
            .WithDescription($"One entry per plant day from `from` to `to` (default: the last {DefaultDays} days), at most {GetEnergyHandler.MaxDays}. Days without a record have `missing: true` and no totals.")
            .Produces<EnergyDaysResponse>()
            .ProducesValidationProblem();

        api.MapGet("/energy/months", GetMonths)
            .WithName("GetEnergyMonths")
            .WithSummary("Monthly energy of a year")
            .WithDescription("Months of `year` (default: this year) summed from the days that have data; `daysMissing` counts the rest.")
            .Produces<EnergyMonthsResponse>()
            .ProducesValidationProblem();

        api.MapGet("/energy/years", GetYears)
            .WithName("GetEnergyYears")
            .WithSummary("Yearly energy")
            .WithDescription("All years since monitoring started, summed from the days that have data.")
            .Produces<EnergyYearsResponse>();
        return api;
    }

    private static async Task<IResult> GetFrames(GetFramesHandler handler, DateOnly? date, CancellationToken ct)
    {
        var view = await handler.HandleAsync(date, ct).ConfigureAwait(false);
        return TypedResults.Ok(new FramesResponse(
            view.Date,
            view.Plant.TimeZoneId,
            view.Frames.Select(f => FrameDto.From(f, view.Plant)).ToList(),
            view.Gaps.Select(g => new GapDto(view.Plant.ToLocal(g.From), view.Plant.ToLocal(g.To), (int)g.Duration.TotalMinutes)).ToList()));
    }

    private static async Task<IResult> GetReadings(GetReadingsHandler handler, Plant plant, TimeProvider time, string metric, DateOnly? date, CancellationToken ct)
    {
        if (!Enum.TryParse<ReadingMetric>(metric.Replace("-", "", StringComparison.Ordinal), ignoreCase: true, out var parsed) || !Enum.IsDefined(parsed))
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["metric"] = ["Unknown metric. Use grid-voltage, grid-frequency, battery-temperature or inverter-temperature."],
            });
        }

        var points = await handler.HandleAsync(parsed, date, ct).ConfigureAwait(false);
        var day = date ?? plant.LocalDate(time.GetUtcNow());
        var (name, unit) = parsed switch
        {
            ReadingMetric.GridVoltage => ("grid-voltage", "V"),
            ReadingMetric.GridFrequency => ("grid-frequency", "Hz"),
            ReadingMetric.BatteryTemperature => ("battery-temperature", "°C"),
            _ => ("inverter-temperature", "°C"),
        };
        return TypedResults.Ok(new ReadingsResponse(name, unit, day, points.Select(p => new ReadingPointDto(plant.ToLocal(p.Timestamp), p.Value)).ToList()));
    }

    private static async Task<IResult> GetDays(GetEnergyHandler handler, Plant plant, TimeProvider time, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        var end = to ?? plant.LocalDate(time.GetUtcNow());
        var start = from ?? end.AddDays(1 - DefaultDays);
        if (start > end || end.DayNumber - start.DayNumber >= GetEnergyHandler.MaxDays)
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["from"] = [$"`from` must not be after `to`, and the range at most {GetEnergyHandler.MaxDays} days."],
            });
        }

        var view = await handler.GetDaysAsync(start, end, ct).ConfigureAwait(false);
        return TypedResults.Ok(new EnergyDaysResponse(
            view.MonitoringStart,
            plant.PeakPowerKw,
            IncomeInfo.From(view.Tariff),
            view.Items.Select(d => new EnergyDayDto(d.Date, d.IsMissing, d.Totals is { } t ? EnergyDto.From(t, plant.Profile) : null, Income(view.Tariff, d.Totals))).ToList()));
    }

    private static async Task<IResult> GetMonths(GetEnergyHandler handler, Plant plant, TimeProvider time, int? year, CancellationToken ct)
    {
        var y = year ?? plant.LocalDate(time.GetUtcNow()).Year;
        if (y is < 2000 or > 2100)
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["year"] = ["Must be between 2000 and 2100."] });
        }

        var view = await handler.GetMonthsAsync(y, ct).ConfigureAwait(false);
        return TypedResults.Ok(new EnergyMonthsResponse(
            y,
            view.MonitoringStart,
            plant.PeakPowerKw,
            IncomeInfo.From(view.Tariff),
            view.Items.Select(m => new EnergyMonthDto(m.Year, m.Month, EnergyDto.From(m.Totals, plant.Profile), m.DaysWithData, m.DaysMissing, Income(view.Tariff, m.Totals))).ToList()));
    }

    private static async Task<IResult> GetYears(GetEnergyHandler handler, Plant plant, CancellationToken ct)
    {
        var view = await handler.GetYearsAsync(ct).ConfigureAwait(false);
        return TypedResults.Ok(new EnergyYearsResponse(
            view.MonitoringStart,
            plant.PeakPowerKw,
            IncomeInfo.From(view.Tariff),
            view.Items.Select(y => new EnergyYearDto(y.Year, EnergyDto.From(y.Totals, plant.Profile), y.DaysWithData, y.DaysMissing, Income(view.Tariff, y.Totals))).ToList()));
    }

    private static decimal? Income(Tariff? tariff, EnergyTotals? totals) =>
        tariff is not null && totals is not null ? tariff.IncomeFor(totals) : null;
}
