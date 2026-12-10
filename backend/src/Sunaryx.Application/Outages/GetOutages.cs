using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Application.Outages;

public sealed record OutagesView(IReadOnlyList<Outage> Outages, EffectiveSettings Settings);

public sealed record OutageDetail(Outage Outage, IReadOnlyList<PowerFrame> Profile, EffectiveSettings Settings);

/// <summary>Use cases: the outage log with the learned typical load, and one outage with its load profile.</summary>
public sealed class GetOutagesHandler(ITelemetryReader reader, SettingsService settings, TimeProvider time)
{
    public const int MaxDays = 800;

    public async Task<OutagesView> GetAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default)
    {
        var outages = await reader.GetOutagesAsync(from, to, cancellationToken).ConfigureAwait(false);
        return new OutagesView(outages, await settings.GetEffectiveAsync(cancellationToken).ConfigureAwait(false));
    }

    /// <param name="start">The outage's start instant (its id).</param>
    public async Task<OutageDetail?> GetDetailAsync(DateTimeOffset start, CancellationToken cancellationToken = default)
    {
        var outage = await reader.GetOutageAsync(start, cancellationToken).ConfigureAwait(false);
        if (outage is null)
        {
            return null;
        }

        // include the first frame after the end so the curve visibly returns to the grid
        var to = (outage.End ?? time.GetUtcNow()) + TimeSpan.FromMinutes(1);
        var profile = await reader.GetFramesAsync(outage.Start, to, cancellationToken).ConfigureAwait(false);
        return new OutageDetail(outage, profile, await settings.GetEffectiveAsync(cancellationToken).ConfigureAwait(false));
    }
}
