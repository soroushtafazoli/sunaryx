using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Configuration;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Plants;
using Microsoft.Extensions.Options;

namespace Sunaryx.Application.Settings;

public enum OutageLoadSource
{
    /// <summary>The owner typed it in.</summary>
    Manual,
    /// <summary>Median of past outages.</summary>
    Learned,
    /// <summary>Auto mode without enough outages yet: the manual / configured value.</summary>
    Default,
}

/// <summary>The settings after applying them to the configured plant. What the use cases actually compute with.</summary>
public sealed record EffectiveSettings(
    UserSettings Settings,
    Plant Plant,
    Tariff Tariff,
    TypicalOutageLoad OutageLoad,
    OutageLoadSource OutageLoadSource);

/// <summary>Result of saving settings: either the stored settings or the field errors.</summary>
public sealed record SettingsUpdateResult(UserSettings? Settings, IReadOnlyDictionary<string, string[]> Errors)
{
    public bool Succeeded => Settings is not null;
}

/// <summary>Reads and saves the owner's settings and merges them with the configuration.</summary>
public sealed class SettingsService(
    ISettingsStore store,
    ITelemetryReader reader,
    Plant plant,
    IOptions<PlantOptions> plantOptions,
    IOptions<BackupOptions> backupOptions,
    TimeProvider time)
{
    /// <summary>How far back outages count towards the learned typical load.</summary>
    private static readonly TimeSpan LearnWindow = TimeSpan.FromDays(180);

    public async Task<UserSettings> GetAsync(CancellationToken cancellationToken = default) =>
        await store.GetAsync(cancellationToken).ConfigureAwait(false)
        ?? UserSettings.Defaults(plantOptions.Value, backupOptions.Value);

    public async Task<EffectiveSettings> GetEffectiveAsync(CancellationToken cancellationToken = default)
    {
        var settings = await GetAsync(cancellationToken).ConfigureAwait(false);

        TypicalOutageLoad load;
        OutageLoadSource source;
        if (settings.OutageLoad.Auto)
        {
            var now = time.GetUtcNow();
            var outages = await reader.GetOutagesAsync(now - LearnWindow, now, cancellationToken).ConfigureAwait(false);
            load = TypicalOutageLoad.Learn(outages, settings.OutageLoad.ManualW);
            source = load.IsLearned ? OutageLoadSource.Learned : OutageLoadSource.Default;
        }
        else
        {
            load = new TypicalOutageLoad(settings.OutageLoad.ManualW, 0, false);
            source = OutageLoadSource.Manual;
        }

        return new EffectiveSettings(
            settings,
            plant.WithName(settings.PlantName).WithReserve(settings.ReserveSocPct),
            new Tariff(settings.Tariff.PricePerKwh, settings.Tariff.Currency.Trim(), settings.Tariff.IsConfirmed),
            load,
            source);
    }

    /// <summary>Validates and replaces the settings. <c>Telegram.Linked</c> is kept: only the Telegram integration changes it.</summary>
    public async Task<SettingsUpdateResult> UpdateAsync(UserSettings requested, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(requested);
        var errors = requested.Validate();
        if (errors.Count > 0)
        {
            return new SettingsUpdateResult(null, errors);
        }

        var current = await GetAsync(cancellationToken).ConfigureAwait(false);
        var toSave = requested with
        {
            PlantName = string.IsNullOrWhiteSpace(requested.PlantName) ? null : requested.PlantName.Trim(),
            Tariff = requested.Tariff with { Currency = requested.Tariff.Currency.Trim() },
            Telegram = requested.Telegram with { Linked = current.Telegram.Linked },
        };
        await store.SaveAsync(toSave, cancellationToken).ConfigureAwait(false);
        return new SettingsUpdateResult(toSave, new Dictionary<string, string[]>());
    }
}
