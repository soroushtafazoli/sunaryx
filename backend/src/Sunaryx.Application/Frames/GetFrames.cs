using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Ingest;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;
using Microsoft.Extensions.Options;

namespace Sunaryx.Application.Frames;

/// <param name="Gaps">Holes between frames (logger offline). Never filled in.</param>
public sealed record FramesView(DateOnly Date, Plant Plant, IReadOnlyList<PowerFrame> Frames, IReadOnlyList<DataGap> Gaps);

/// <summary>Use case: the power curve of one plant day (default: today).</summary>
public sealed class GetFramesHandler(ITelemetryReader reader, Plant plant, IOptions<IngestOptions> options, TimeProvider time)
{
    public async Task<FramesView> HandleAsync(DateOnly? date = null, CancellationToken cancellationToken = default)
    {
        var day = date ?? plant.LocalDate(time.GetUtcNow());
        var (start, end) = plant.DayBounds(day);
        var frames = await reader.GetFramesAsync(start, end, cancellationToken).ConfigureAwait(false);
        var gaps = DataGaps.Find(frames, TimeSpan.FromMinutes(options.Value.GapThresholdMinutes));
        return new FramesView(day, plant, frames, gaps);
    }
}

/// <summary>Use case: one slow measurement (grid voltage, temperatures) over a plant day.</summary>
public sealed class GetReadingsHandler(ITelemetryReader reader, Plant plant, TimeProvider time)
{
    public async Task<IReadOnlyList<ReadingPoint>> HandleAsync(ReadingMetric metric, DateOnly? date = null, CancellationToken cancellationToken = default)
    {
        var (start, end) = plant.DayBounds(date ?? plant.LocalDate(time.GetUtcNow()));
        return await reader.GetReadingsAsync(metric, start, end, cancellationToken).ConfigureAwait(false);
    }
}
