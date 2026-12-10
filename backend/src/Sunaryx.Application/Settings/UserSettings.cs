using Sunaryx.Application.Configuration;

namespace Sunaryx.Application.Settings;

public enum ThemeMode
{
    /// <summary>Follow the time of day (sky palette) / the device.</summary>
    Auto,
    Light,
    Dark,
}

/// <summary>Sale tariff. Until <see cref="IsConfirmed"/> is true the UI labels all income as approximate.</summary>
public sealed record TariffSettings
{
    public decimal PricePerKwh { get; init; }

    /// <summary>ISO-like code; <c>IRT</c> = Iranian toman.</summary>
    public string Currency { get; init; } = "IRT";

    public bool IsConfirmed { get; init; }
}

/// <summary>
/// Which load the "how long would the battery last" estimate assumes while the grid is up.
/// <see cref="Auto"/>: learned from past outages (falls back to <see cref="ManualW"/> until there are enough).
/// </summary>
public sealed record OutageLoadSettings
{
    public bool Auto { get; init; } = true;

    public double ManualW { get; init; } = 1100;
}

/// <summary>The usual scheduled daily outage (plant-local wall-clock time), if the owner knows it.</summary>
public sealed record OutageScheduleSettings
{
    public bool Enabled { get; init; }

    public TimeOnly Start { get; init; } = new(16, 30);

    public int DurationMinutes { get; init; } = 120;
}

public sealed record TelegramAlertSettings
{
    public bool Outage { get; init; } = true;
    public bool HeavyLoad { get; init; } = true;
    public bool PreOutage { get; init; } = true;
    public bool Strings { get; init; } = true;
    public bool Offline { get; init; } = true;
    public bool Inverter { get; init; } = true;
    public bool Daily { get; init; }
}

public sealed record QuietHoursSettings
{
    public bool Enabled { get; init; } = true;
    public TimeOnly Start { get; init; } = new(23, 0);
    public TimeOnly End { get; init; } = new(7, 0);
}

/// <summary><see cref="Linked"/> is set by the Telegram integration (T9), never by the settings form.</summary>
public sealed record TelegramSettings
{
    public bool Linked { get; init; }
    public TelegramAlertSettings Alerts { get; init; } = new();
    public QuietHoursSettings QuietHours { get; init; } = new();
}

/// <summary>
/// Everything the owner can change in the app, stored as one JSON document (<c>settings</c> table). Deserialisation is
/// tolerant: a property missing from an older document takes its default here.
/// </summary>
public sealed record UserSettings
{
    /// <summary>Display name of the plant; blank = the configured one.</summary>
    public string? PlantName { get; init; }

    public TariffSettings Tariff { get; init; } = new();

    /// <summary>The inverter stops discharging at this state of charge (%).</summary>
    public double ReserveSocPct { get; init; } = 20;

    public OutageLoadSettings OutageLoad { get; init; } = new();

    public OutageScheduleSettings OutageSchedule { get; init; } = new();

    public ThemeMode Theme { get; init; } = ThemeMode.Auto;

    public TelegramSettings Telegram { get; init; } = new();

    /// <summary>Starting values: the configuration (<c>Sunaryx:Plant</c>, <c>Sunaryx:Backup</c>) until the owner saves something.</summary>
    public static UserSettings Defaults(PlantOptions plant, BackupOptions backup)
    {
        ArgumentNullException.ThrowIfNull(plant);
        ArgumentNullException.ThrowIfNull(backup);
        return new UserSettings
        {
            Tariff = new TariffSettings
            {
                PricePerKwh = plant.Tariff.PricePerKwh,
                Currency = plant.Tariff.Currency,
                IsConfirmed = plant.Tariff.IsConfirmed,
            },
            ReserveSocPct = plant.Battery?.ReserveSocPct ?? 20,
            OutageLoad = new OutageLoadSettings { ManualW = backup.TypicalOutageLoadW },
        };
    }

    /// <summary>Field → message for everything that is out of range. Empty = valid.</summary>
    public IReadOnlyDictionary<string, string[]> Validate()
    {
        var errors = new Dictionary<string, string[]>();

        if (PlantName is { Length: > 60 })
        {
            errors["plantName"] = ["At most 60 characters."];
        }

        if (Tariff is null || Tariff.PricePerKwh is < 0 or > 1_000_000_000m)
        {
            errors["tariff.pricePerKwh"] = ["Must be between 0 and 1,000,000,000."];
        }
        else if (string.IsNullOrWhiteSpace(Tariff.Currency) || Tariff.Currency.Length > 8)
        {
            errors["tariff.currency"] = ["Required, at most 8 characters."];
        }

        if (!double.IsFinite(ReserveSocPct) || ReserveSocPct is < 0 or > 90)
        {
            errors["reserveSocPct"] = ["Must be between 0 and 90."];
        }

        if (OutageLoad is null || !double.IsFinite(OutageLoad.ManualW) || OutageLoad.ManualW is < 50 or > 20_000)
        {
            errors["outageLoad.manualW"] = ["Must be between 50 and 20,000 W."];
        }

        if (OutageSchedule is null || OutageSchedule.DurationMinutes is < 5 or > 1440)
        {
            errors["outageSchedule.durationMinutes"] = ["Must be between 5 and 1440."];
        }

        if (!Enum.IsDefined(Theme))
        {
            errors["theme"] = ["Unknown theme."];
        }

        if (Telegram is null)
        {
            errors["telegram"] = ["Required."];
        }

        return errors;
    }
}
