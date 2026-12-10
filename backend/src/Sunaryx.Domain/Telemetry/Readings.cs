namespace Sunaryx.Domain.Telemetry;

/// <summary>Slow-moving measurements kept besides the power frames (ADR 0003: the narrow <c>readings</c> series).</summary>
public enum ReadingMetric
{
    /// <summary>Grid voltage in V (inverter <c>AV1</c>); absent during an outage.</summary>
    GridVoltage,
    /// <summary>Grid frequency in Hz.</summary>
    GridFrequency,
    /// <summary>Battery temperature in °C.</summary>
    BatteryTemperature,
    /// <summary>Inverter temperature in °C.</summary>
    InverterTemperature,
}

public readonly record struct ReadingPoint(DateTimeOffset Timestamp, double Value);

public static class ReadingMetrics
{
    /// <summary>The readings a live snapshot carries; null values are skipped (a gap stays a gap).</summary>
    public static IEnumerable<(ReadingMetric Metric, double Value)> From(LiveSnapshot snapshot)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        if (snapshot.GridVoltageV is { } v)
        {
            yield return (ReadingMetric.GridVoltage, v);
        }

        if (snapshot.GridFrequencyHz is { } f)
        {
            yield return (ReadingMetric.GridFrequency, f);
        }

        if (snapshot.BatteryTemperatureC is { } b)
        {
            yield return (ReadingMetric.BatteryTemperature, b);
        }

        if (snapshot.InverterTemperatureC is { } i)
        {
            yield return (ReadingMetric.InverterTemperature, i);
        }
    }
}
