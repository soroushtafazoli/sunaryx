using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Settings;

namespace Sunaryx.Api.Endpoints;

/// <param name="Settings">What the owner can change (tariff, reserve, outage load and schedule, theme, Telegram alerts).</param>
/// <param name="OutageLoad">The typical outage load actually in use (manual, or learned from past outages).</param>
/// <param name="DataSource">Read-only: where the data comes from, chosen in configuration (<c>simulator</c>, <c>solarman-cloud</c>).</param>
public sealed record SettingsResponse(UserSettings Settings, TypicalLoadDto OutageLoad, string DataSource);

public static class SettingsEndpoints
{
    public static IEndpointRouteBuilder MapSettingsEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/settings", Get)
            .WithName("GetSettings")
            .WithSummary("The owner's settings")
            .WithDescription("Stored settings, or the configured defaults until something has been saved.")
            .Produces<SettingsResponse>();

        api.MapPut("/settings", Put)
            .WithName("PutSettings")
            .WithSummary("Replace the settings")
            .WithDescription(
                "Send the whole document (as returned by GET). Out-of-range values give a 400 with the field names. "
                + "`telegram.linked` is ignored: only the Telegram integration sets it. The API has no authentication yet — do not expose it publicly before it does.")
            .Produces<SettingsResponse>()
            .ProducesValidationProblem();
        return api;
    }

    private static async Task<IResult> Get(SettingsService settings, ActiveSource source, CancellationToken ct) =>
        TypedResults.Ok(ToResponse(await settings.GetEffectiveAsync(ct).ConfigureAwait(false), source));

    private static async Task<IResult> Put(SettingsService settings, ActiveSource source, UserSettings body, CancellationToken ct)
    {
        var result = await settings.UpdateAsync(body, ct).ConfigureAwait(false);
        return result.Succeeded
            ? TypedResults.Ok(ToResponse(await settings.GetEffectiveAsync(ct).ConfigureAwait(false), source))
            : TypedResults.ValidationProblem(result.Errors.ToDictionary(e => e.Key, e => e.Value));
    }

    private static SettingsResponse ToResponse(EffectiveSettings e, ActiveSource source) => new(
        e.Settings,
        new TypicalLoadDto(e.OutageLoad.LoadW, e.OutageLoadSource, e.OutageLoad.SampleCount),
        source.Name);
}
