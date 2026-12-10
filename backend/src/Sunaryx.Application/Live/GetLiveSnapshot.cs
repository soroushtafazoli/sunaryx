using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Configuration;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;
using Microsoft.Extensions.Options;

namespace Sunaryx.Application.Live;

/// <summary>Which load the backup estimate assumes.</summary>
public enum BackupLoadBasis
{
    /// <summary>Grid is down: the house's actual draw right now (minus solar).</summary>
    CurrentLoad,
    /// <summary>Grid is up: the configured / learned typical outage load.</summary>
    TypicalOutageLoad,
}

/// <param name="TimeLeft">Until the battery reaches its reserve; null = the load is fully covered by solar.</param>
public sealed record BackupStatus(double UsableKwh, double LoadW, BackupLoadBasis Basis, TimeSpan? TimeLeft);

/// <param name="IsApproximate">True while the tariff is unconfirmed.</param>
public sealed record IncomeToday(decimal Amount, string Currency, decimal PricePerKwh, bool IsApproximate);

/// <summary>Everything the live page needs in one read.</summary>
/// <param name="Age">How old the latest frame is at <paramref name="ServerTime"/>.</param>
/// <param name="Backup">Null when the plant has no battery or the SoC is unknown.</param>
/// <param name="Income">Only for the export-sale profile.</param>
public sealed record LiveView(
    string Source,
    Plant Plant,
    LiveSnapshot Snapshot,
    DateTimeOffset ServerTime,
    TimeSpan Age,
    bool IsStale,
    BackupStatus? Backup,
    IncomeToday? Income);

/// <summary>
/// Use case: the current state of the plant, from the latest stored snapshot. The ingest worker is the only caller of
/// the data source (ADR 0001, 0004); the owner's settings (tariff, reserve, typical outage load) are applied here.
/// </summary>
public sealed class GetLiveSnapshotHandler(
    ITelemetryReader reader,
    SettingsService settings,
    ActiveSource source,
    IOptions<LiveOptions> liveOptions,
    TimeProvider time)
{
    public async Task<LiveView?> HandleAsync(CancellationToken cancellationToken = default)
    {
        var snapshot = await reader.GetLatestSnapshotAsync(cancellationToken).ConfigureAwait(false);
        if (snapshot is null)
        {
            return null;
        }

        var effective = await settings.GetEffectiveAsync(cancellationToken).ConfigureAwait(false);
        var now = time.GetUtcNow();
        var age = now - snapshot.Frame.Timestamp;
        if (age < TimeSpan.Zero)
        {
            age = TimeSpan.Zero;
        }

        var plant = effective.Plant;
        return new LiveView(
            source.Name,
            plant,
            snapshot,
            now,
            age,
            age > TimeSpan.FromMinutes(liveOptions.Value.StaleAfterMinutes),
            Backup(plant, snapshot.Frame, effective.OutageLoad.LoadW),
            plant.Profile == PlantProfile.ExportSale
                ? new IncomeToday(
                    effective.Tariff.IncomeFor(snapshot.Today),
                    effective.Tariff.Currency,
                    effective.Tariff.PricePerKwh,
                    !effective.Tariff.IsConfirmed)
                : null);
    }

    private static BackupStatus? Backup(Plant plant, PowerFrame frame, double typicalLoadW)
    {
        if (plant.Battery is not { } battery || frame.BatterySocPct is not { } soc)
        {
            return null;
        }

        var usable = battery.UsableKwhAt(soc);
        if (frame.GridState == GridState.Outage)
        {
            return new BackupStatus(usable, frame.LoadPowerW, BackupLoadBasis.CurrentLoad,
                BackupCalculator.TimeLeft(battery, soc, frame.LoadPowerW, frame.PvPowerW));
        }

        return new BackupStatus(usable, typicalLoadW, BackupLoadBasis.TypicalOutageLoad,
            BackupCalculator.TimeLeft(battery, soc, typicalLoadW));
    }
}
