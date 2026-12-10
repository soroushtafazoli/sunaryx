using Sunaryx.Application.Devices;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Plants;

namespace Sunaryx.Api.Endpoints;

/// <param name="SignalStrengthPct">Wi-Fi signal as the source reports it (0–100, not dBm); null if not applicable.</param>
public sealed record DeviceDto(
    string Id,
    DeviceKind Kind,
    string Model,
    string? FirmwareVersion,
    DeviceStatus Status,
    DateTimeOffset? LastSeenAt,
    int? SignalStrengthPct);

public sealed record DevicesResponse(IReadOnlyList<DeviceDto> Devices);

/// <param name="Active">Still going on. Solarman reports only the last trigger time, so its alarms are point events and never active.</param>
/// <param name="AcknowledgedAt">When the owner marked it as seen; null = not yet.</param>
public sealed record AlarmDto(
    string Id,
    string DeviceId,
    string Code,
    string Message,
    AlarmSeverity Severity,
    DateTimeOffset StartedAt,
    DateTimeOffset? EndedAt,
    bool Active,
    DateTimeOffset? AcknowledgedAt);

public sealed record AlarmsResponse(IReadOnlyList<AlarmDto> Alarms);

public static class DeviceEndpoints
{
    public static IEndpointRouteBuilder MapDeviceEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/devices", GetDevices)
            .WithName("GetDevices")
            .WithSummary("Inverter, logger and other devices")
            .WithDescription("As last reported by the data source (refreshed every few hours by the ingest worker).")
            .Produces<DevicesResponse>();

        api.MapGet("/alarms", GetAlarms)
            .WithName("GetAlarms")
            .WithSummary("Device alarms")
            .WithDescription($"Alarms that started in `from`…`to` (plant dates; default: the last 30 days), newest first. `active=true` keeps only those still going on. At most {GetAlarmsHandler.MaxDays} days.")
            .Produces<AlarmsResponse>()
            .ProducesValidationProblem();

        api.MapPost("/alarms/{id}/acknowledge", Acknowledge)
            .WithName("AcknowledgeAlarm")
            .WithSummary("Mark an alarm as seen")
            .WithDescription("Idempotent: acknowledging again keeps the first time.")
            .Produces(StatusCodes.Status204NoContent)
            .ProducesProblem(StatusCodes.Status404NotFound);
        return api;
    }

    private static async Task<IResult> GetDevices(GetDevicesHandler handler, Plant plant, CancellationToken ct)
    {
        var devices = await handler.HandleAsync(ct).ConfigureAwait(false);
        return TypedResults.Ok(new DevicesResponse(devices
            .Select(d => new DeviceDto(d.Id, d.Kind, d.Model, d.FirmwareVersion, d.Status, d.LastSeenAt is { } t ? plant.ToLocal(t) : null, d.SignalStrengthPct))
            .ToList()));
    }

    private static async Task<IResult> GetAlarms(GetAlarmsHandler handler, Plant plant, DateOnly? from, DateOnly? to, bool? active, CancellationToken ct)
    {
        if (from is { } f && to is { } t && (f > t || t.DayNumber - f.DayNumber > GetAlarmsHandler.MaxDays))
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["from"] = [$"`from` must not be after `to`, and the range at most {GetAlarmsHandler.MaxDays} days."],
            });
        }

        var alarms = await handler.HandleAsync(
            from is { } a ? plant.DayBounds(a).Start : null,
            to is { } b ? plant.DayBounds(b).End : null,
            active ?? false,
            ct).ConfigureAwait(false);
        return TypedResults.Ok(new AlarmsResponse(alarms
            .Select(x => new AlarmDto(
                x.Id, x.DeviceId, x.Code, x.Message, x.Severity, plant.ToLocal(x.StartedAt),
                x.EndedAt is { } e ? plant.ToLocal(e) : null, x.IsActive, x.AcknowledgedAt is { } k ? plant.ToLocal(k) : null))
            .ToList()));
    }

    private static async Task<IResult> Acknowledge(AcknowledgeAlarmHandler handler, string id, CancellationToken ct) =>
        await handler.HandleAsync(id, ct).ConfigureAwait(false)
            ? TypedResults.NoContent()
            : TypedResults.Problem($"No alarm with id '{id}'.", statusCode: StatusCodes.Status404NotFound);
}
