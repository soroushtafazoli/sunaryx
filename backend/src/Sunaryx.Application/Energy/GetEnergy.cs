using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Application.Energy;

/// <summary>A list of periods plus what is needed to price them. <see cref="Tariff"/> is null for plants that do not sell energy.</summary>
/// <param name="MonitoringStart">First day the store knows; earlier days are "before monitoring", not missing.</param>
public sealed record EnergyView<T>(IReadOnlyList<T> Items, DateOnly? MonitoringStart, Tariff? Tariff);

/// <summary>
/// Use cases: day / month / year aggregates. Days the source reported as missing, and days between the first record and
/// today that were never stored, are <see cref="EnergyDay.Missing"/> — counted, never summed as zero.
/// </summary>
public sealed class GetEnergyHandler(ITelemetryReader reader, SettingsService settings, Plant plant, TimeProvider time)
{
    public const int MaxDays = 800;

    public async Task<EnergyView<EnergyDay>> GetDaysAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
    {
        var (days, first) = await LoadAsync(from, to, cancellationToken).ConfigureAwait(false);
        return new EnergyView<EnergyDay>(days, first, await TariffAsync(cancellationToken).ConfigureAwait(false));
    }

    public async Task<EnergyView<EnergyMonth>> GetMonthsAsync(int year, CancellationToken cancellationToken = default)
    {
        var (days, first) = await LoadAsync(new DateOnly(year, 1, 1), new DateOnly(year, 12, 31), cancellationToken).ConfigureAwait(false);
        return new EnergyView<EnergyMonth>(EnergyMonth.FromDays(days), first, await TariffAsync(cancellationToken).ConfigureAwait(false));
    }

    public async Task<EnergyView<EnergyYear>> GetYearsAsync(CancellationToken cancellationToken = default)
    {
        var first = await reader.GetFirstDayAsync(cancellationToken).ConfigureAwait(false);
        var days = first is { } f
            ? (await LoadAsync(f, Today(), cancellationToken).ConfigureAwait(false)).Days
            : [];
        return new EnergyView<EnergyYear>(EnergyYear.FromDays(days), first, await TariffAsync(cancellationToken).ConfigureAwait(false));
    }

    private DateOnly Today() => plant.LocalDate(time.GetUtcNow());

    private async Task<Tariff?> TariffAsync(CancellationToken cancellationToken)
    {
        if (plant.Profile != PlantProfile.ExportSale)
        {
            return null;
        }

        var s = await settings.GetAsync(cancellationToken).ConfigureAwait(false);
        return new Tariff(s.Tariff.PricePerKwh, s.Tariff.Currency, s.Tariff.IsConfirmed);
    }

    private async Task<(IReadOnlyList<EnergyDay> Days, DateOnly? First)> LoadAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        var first = await reader.GetFirstDayAsync(cancellationToken).ConfigureAwait(false);
        if (first is null)
        {
            return ([], null);
        }

        var start = from > first.Value ? from : first.Value;
        var today = Today();
        var end = to < today ? to : today;
        if (start > end)
        {
            return ([], first);
        }

        var stored = (await reader.GetDaysAsync(start, end, cancellationToken).ConfigureAwait(false)).ToDictionary(d => d.Date);
        var days = new List<EnergyDay>(end.DayNumber - start.DayNumber + 1);
        for (var d = start; d <= end; d = d.AddDays(1))
        {
            days.Add(stored.TryGetValue(d, out var day) ? day : EnergyDay.Missing(d));
        }

        return (days, first);
    }
}
