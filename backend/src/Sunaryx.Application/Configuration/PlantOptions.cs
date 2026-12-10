using System.ComponentModel.DataAnnotations;
using Sunaryx.Domain.Plants;
using Microsoft.Extensions.Options;

namespace Sunaryx.Application.Configuration;

/// <summary>Plant description from configuration (<c>Sunaryx:Plant</c>). Validated by building the domain <see cref="Plant"/>.</summary>
public sealed class PlantOptions
{
    public const string Section = "Sunaryx:Plant";

    public string Id { get; set; } = "home";
    public string Name { get; set; } = "Rooftop plant";
    public PlantProfile Profile { get; set; } = PlantProfile.ExportSale;
    public double PeakPowerKw { get; set; } = 5.0;
    public double InverterRatedPowerKw { get; set; } = 5.0;

    /// <summary>City-level coordinates are enough (sun times). Never the owner's address.</summary>
    public double Latitude { get; set; } = 32.65;

    public double Longitude { get; set; } = 51.67;
    public string TimeZone { get; set; } = "Asia/Tehran";

    /// <summary>Null = plant without a battery.</summary>
    public BatteryOptions? Battery { get; set; } = new();

    public TariffOptions Tariff { get; set; } = new();

    public Plant ToPlant() => new(
        Id,
        Name,
        Profile,
        PeakPowerKw,
        InverterRatedPowerKw,
        Battery is { } b ? new BatterySpec(b.CapacityAh, b.NominalVoltageV, b.ReserveSocPct) : null,
        new GeoLocation(Latitude, Longitude),
        TimeZone);

    public Tariff ToTariff() => new(Tariff.PricePerKwh, Tariff.Currency, Tariff.IsConfirmed);
}

public sealed class BatteryOptions
{
    public double CapacityAh { get; set; } = 100;
    public double NominalVoltageV { get; set; } = 51.2;
    public double ReserveSocPct { get; set; } = 20;
}

/// <summary>Sale tariff. Unconfirmed by default: the UI must label income as approximate.</summary>
public sealed class TariffOptions
{
    public decimal PricePerKwh { get; set; } = 5500;

    /// <summary>ISO-like code; <c>IRT</c> = Iranian toman.</summary>
    public string Currency { get; set; } = "IRT";

    public bool IsConfirmed { get; set; }
}

/// <summary>Validates plant options with the domain's own rules, so there is one source of truth.</summary>
internal sealed class PlantOptionsValidator : IValidateOptions<PlantOptions>
{
    public ValidateOptionsResult Validate(string? name, PlantOptions options)
    {
        try
        {
            options.ToPlant();
            options.ToTariff();
            return ValidateOptionsResult.Success;
        }
        catch (Exception ex) when (ex is ArgumentException or TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            return ValidateOptionsResult.Fail($"{PlantOptions.Section}: {ex.Message}");
        }
    }
}

/// <summary>Backup settings (<c>Sunaryx:Backup</c>).</summary>
public sealed class BackupOptions
{
    public const string Section = "Sunaryx:Backup";

    /// <summary>
    /// Default house load for backup runtime estimates when settings and outage history supply no load.
    /// </summary>
    [Range(50, 20_000)]
    public double TypicalOutageLoadW { get; set; } = 1100;
}

/// <summary>Live view settings (<c>Sunaryx:Live</c>).</summary>
public sealed class LiveOptions
{
    public const string Section = "Sunaryx:Live";

    /// <summary>A snapshot older than this is flagged stale (the logger uploads every 5 min, so 3 missed uploads).</summary>
    [Range(1, 24 * 60)]
    public int StaleAfterMinutes { get; set; } = 15;
}
