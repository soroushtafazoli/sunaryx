using Sunaryx.Domain.Telemetry;

namespace Sunaryx.Domain.Backup;

/// <summary>
/// Finds grid outages in stored frames. Solarman's station history cannot show an outage, so Sunaryx derives them from
/// the live polls: a run of consecutive <see cref="GridState.Outage"/> frames is one outage.
/// The function is pure and idempotent, so the ingest worker can re-run it over the same frames any number of times.
/// </summary>
public static class OutageDetector
{
    /// <summary>Frames further apart than this do not belong to the same outage (a 15-min night poll is fine).</summary>
    public static readonly TimeSpan DefaultMaxGap = TimeSpan.FromMinutes(30);

    /// <summary>
    /// Detects outages in <paramref name="frames"/>.
    /// An outage ends at the first frame that shows the grid again. If the data simply stops it ends at its last outage
    /// frame (a lower bound), unless that frame is recent enough at <paramref name="asOf"/> — then it is ongoing.
    /// Energy is integrated holding each frame until the next one: battery = what the battery gave, solar = the rest of the load.
    /// </summary>
    public static IReadOnlyList<Outage> Detect(IEnumerable<PowerFrame> frames, DateTimeOffset asOf, TimeSpan? maxGap = null)
    {
        ArgumentNullException.ThrowIfNull(frames);
        var gapLimit = maxGap ?? DefaultMaxGap;
        var list = frames.OrderBy(f => f.Timestamp).ToList();
        var outages = new List<Outage>();

        var i = 0;
        while (i < list.Count)
        {
            if (list[i].GridState != GridState.Outage)
            {
                i++;
                continue;
            }

            var last = i;
            while (last + 1 < list.Count
                && list[last + 1].GridState == GridState.Outage
                && list[last + 1].Timestamp - list[last].Timestamp <= gapLimit)
            {
                last++;
            }

            var next = last + 1 < list.Count ? list[last + 1] : null;
            DateTimeOffset? end;
            if (next is not null && next.GridState != GridState.Outage && next.Timestamp - list[last].Timestamp <= gapLimit)
            {
                end = next.Timestamp;              // the grid is back
            }
            else if (next is null && asOf - list[last].Timestamp <= gapLimit)
            {
                end = null;                        // still going on
            }
            else
            {
                end = list[last].Timestamp;        // data stopped or jumped: it lasted at least this long
            }

            outages.Add(Build(list, i, last, end, asOf));
            i = last + 1;
        }

        return outages;
    }

    private static Outage Build(List<PowerFrame> frames, int first, int last, DateTimeOffset? end, DateTimeOffset asOf)
    {
        double batteryKwh = 0, solarKwh = 0, peak = 0;
        double? minSoc = null;
        for (var k = first; k <= last; k++)
        {
            var f = frames[k];
            var until = k < last ? frames[k + 1].Timestamp : end ?? asOf;
            var hours = Math.Max(0, (until - f.Timestamp).TotalHours);

            var loadW = Math.Max(0, f.LoadPowerW);
            var batteryW = Math.Min(Math.Max(0, -f.BatteryPowerW), loadW);
            batteryKwh += batteryW * hours / 1000;
            solarKwh += (loadW - batteryW) * hours / 1000;
            peak = Math.Max(peak, loadW);
            if (f.BatterySocPct is { } soc)
            {
                minSoc = minSoc is { } m ? Math.Min(m, soc) : soc;
            }
        }

        return new Outage(frames[first].Timestamp, end, Math.Round(batteryKwh, 3), Math.Round(solarKwh, 3), minSoc, peak);
    }
}

/// <summary>What the house typically draws on battery during an outage, learned from past outages.</summary>
/// <param name="LoadW">Watts.</param>
/// <param name="SampleCount">How many outages the figure is based on (0 when it is the fallback).</param>
/// <param name="IsLearned">False when <paramref name="LoadW"/> is the configured fallback.</param>
public sealed record TypicalOutageLoad(double LoadW, int SampleCount, bool IsLearned)
{
    /// <summary>Outages shorter than this say little about the steady load (start-up transients).</summary>
    public static readonly TimeSpan MinOutageLength = TimeSpan.FromMinutes(15);

    public const int MinSamples = 3;
    public const int MaxSamples = 10;

    /// <summary>
    /// Median of the average load of the most recent finished outages — the median shrugs off the odd heater spike.
    /// Falls back to <paramref name="fallbackW"/> with fewer than <see cref="MinSamples"/> usable outages.
    /// </summary>
    public static TypicalOutageLoad Learn(IEnumerable<Outage> outages, double fallbackW)
    {
        ArgumentNullException.ThrowIfNull(outages);
        var averages = outages
            .Where(o => o.End is not null && o.Duration >= MinOutageLength)
            .OrderByDescending(o => o.Start)
            .Take(MaxSamples)
            .Select(o => o.EnergyUsedKwh * 1000 / o.Duration!.Value.TotalHours)
            .OrderBy(w => w)
            .ToList();

        if (averages.Count < MinSamples)
        {
            return new TypicalOutageLoad(fallbackW, 0, false);
        }

        var mid = averages.Count / 2;
        var median = averages.Count % 2 == 1 ? averages[mid] : (averages[mid - 1] + averages[mid]) / 2;
        return new TypicalOutageLoad(Math.Round(median), averages.Count, true);
    }
}
