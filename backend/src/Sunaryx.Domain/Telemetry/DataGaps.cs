namespace Sunaryx.Domain.Telemetry;

/// <summary>A stretch without frames: the logger was offline or the plant was not polled. Drawn as a hole, never filled.</summary>
public sealed record DataGap(DateTimeOffset From, DateTimeOffset To)
{
    public TimeSpan Duration => To - From;
}

public static class DataGaps
{
    /// <summary>
    /// Gaps between consecutive frames that are further apart than <paramref name="threshold"/>
    /// (From = last frame before the hole, To = first frame after it). Frames need not be sorted.
    /// </summary>
    public static IReadOnlyList<DataGap> Find(IEnumerable<PowerFrame> frames, TimeSpan threshold)
    {
        ArgumentNullException.ThrowIfNull(frames);
        var gaps = new List<DataGap>();
        PowerFrame? previous = null;
        foreach (var frame in frames.OrderBy(f => f.Timestamp))
        {
            if (previous is not null && frame.Timestamp - previous.Timestamp > threshold)
            {
                gaps.Add(new DataGap(previous.Timestamp, frame.Timestamp));
            }

            previous = frame;
        }

        return gaps;
    }
}
