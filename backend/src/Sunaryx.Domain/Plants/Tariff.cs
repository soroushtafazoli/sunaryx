using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Domain.Plants;

/// <summary>
/// Sale price of exported energy. The real rate is unconfirmed, so it is always a setting and the UI labels
/// income as approximate while <see cref="IsConfirmed"/> is false. Currency defaults to toman (IRT).
/// </summary>
public sealed record Tariff
{
    public Tariff(decimal pricePerKwh, string currency, bool isConfirmed)
    {
        PricePerKwh = pricePerKwh >= 0 ? pricePerKwh : throw new ArgumentOutOfRangeException(nameof(pricePerKwh));
        Currency = Guard.NotBlank(currency, nameof(currency));
        IsConfirmed = isConfirmed;
    }

    public decimal PricePerKwh { get; }
    public string Currency { get; }
    public bool IsConfirmed { get; }

    /// <summary>Income from the exported energy, rounded to whole currency units.</summary>
    public decimal IncomeFor(EnergyTotals totals)
    {
        ArgumentNullException.ThrowIfNull(totals);
        return Math.Round((decimal)totals.ExportKwh * PricePerKwh, 0, MidpointRounding.AwayFromZero);
    }
}
