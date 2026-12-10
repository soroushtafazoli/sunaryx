using Sunaryx.Domain.Telemetry;
using Sunaryx.UnitTests.Support;

namespace Sunaryx.UnitTests.Application;

public class IngestServiceTests
{
    // Reference day (T1 prototype): outage 16:30–18:30, logger gap 09:05–09:50, every day.

    [Fact]
    public async Task A_poll_stores_the_snapshot_its_frame_and_todays_counters_and_notifies_once()
    {
        var h = new IngestHarness(TestPlants.Tehran(2026, 11, 17, 11, 30));

        await h.Service.PollLiveAsync();

        Assert.NotNull(h.Store.Latest);
        Assert.Single(h.Store.Frames);
        Assert.False(h.Store.Days[new DateOnly(2026, 11, 17)].IsMissing);
        var published = Assert.Single(h.Notifier.Published);
        Assert.Equal(h.Store.Latest.Frame.Timestamp, published.Snapshot.Frame.Timestamp);
    }

    [Fact]
    public async Task A_repeated_snapshot_is_not_pushed_again()
    {
        // logger offline 09:05–09:50: the source keeps serving the 09:04 upload
        var h = new IngestHarness(TestPlants.Tehran(2026, 11, 17, 9, 20));
        await h.Service.PollLiveAsync();
        h.At(2026, 11, 17, 9, 40);

        await h.Service.PollLiveAsync();

        Assert.Single(h.Notifier.Published);
        Assert.Single(h.Store.Frames);   // no frame invented for the gap
    }

    [Fact]
    public async Task A_failing_hub_does_not_break_ingest()
    {
        var h = new IngestHarness(TestPlants.Tehran(2026, 11, 17, 11, 30));
        h.Notifier.Throw = true;

        await h.Service.PollLiveAsync();

        Assert.NotNull(h.Store.Latest);
    }

    [Fact]
    public async Task An_outage_is_detected_from_the_polls_ongoing_first_then_closed()
    {
        var start = TestPlants.Tehran(2026, 11, 17, 16, 0);
        var h = new IngestHarness(start);
        for (var minute = 0; minute <= 60; minute += 5)   // 16:00 … 17:00
        {
            h.Clock.SetUtcNow(start.AddMinutes(minute));
            await h.Service.PollLiveAsync();
        }

        var ongoing = Assert.Single(h.Store.Outages.Values);
        Assert.Equal(TestPlants.Tehran(2026, 11, 17, 16, 30), ongoing.Start);
        Assert.True(ongoing.IsOngoing);

        for (var minute = 65; minute <= 180; minute += 5)   // 17:05 … 19:00
        {
            h.Clock.SetUtcNow(start.AddMinutes(minute));
            await h.Service.PollLiveAsync();
        }

        var closed = Assert.Single(h.Store.Outages.Values);   // same outage, updated — not a second one
        Assert.Equal(TestPlants.Tehran(2026, 11, 17, 18, 30), closed.End);
        Assert.InRange(closed.EnergyUsedKwh, 1.5, 5);   // 2 h at ~1.1 kW plus the reference day's heater spike
        Assert.NotNull(closed.MinSocPct);
    }

    [Fact]
    public async Task A_cycle_survives_a_failing_source_and_still_runs_the_other_jobs()
    {
        var h = new IngestHarness(TestPlants.Tehran(2026, 11, 17, 11, 30));
        h.Source.FailLive = true;

        var next = await h.Service.RunCycleAsync();

        Assert.Equal(TimeSpan.FromMinutes(5), next);   // daylight interval
        Assert.Null(h.Store.Latest);
        Assert.NotEmpty(h.Store.Days);       // daily energy + backfill still ran
        Assert.NotEmpty(h.Store.Devices);
        Assert.NotNull(h.State.LastError);
    }

    [Fact]
    public async Task The_first_cycle_backfills_and_a_restart_costs_no_extra_history_calls()
    {
        var h = new IngestHarness(TestPlants.Tehran(2026, 11, 17, 11, 30));

        await h.Service.RunCycleAsync();

        var today = new DateOnly(2026, 11, 17);
        Assert.Equal(today.AddDays(-399), h.Store.Days.Keys.Min());          // simulator history = 400 days
        Assert.Equal(7 + 1, h.Source.FrameCalls);                              // 7 past days + today's sync
        Assert.True(h.Store.Frames.Count > 7 * 200);

        var restarted = new IngestHarness(h.Clock.GetUtcNow());
        foreach (var d in h.Store.Days.Values)
        {
            restarted.Store.Days[d.Date] = d;
        }

        foreach (var f in h.Store.Frames)
        {
            restarted.Store.Frames[f.Key] = f.Value;
        }

        await restarted.Service.BackfillAsync();

        Assert.Equal(0, restarted.Source.DailyCalls);
        Assert.Equal(0, restarted.Source.FrameCalls);
    }

    [Fact]
    public async Task Days_before_monitoring_began_are_not_stored_as_missing()
    {
        var h = new IngestHarness(TestPlants.Tehran(2026, 11, 17, 11, 30));
        h.Source.DailyOverride = (from, to) =>
        {
            var days = new List<EnergyDay>();
            for (var d = from; d <= to; d = d.AddDays(1))
            {
                days.Add(d < new DateOnly(2026, 10, 1) ? EnergyDay.Missing(d) : new EnergyDay(d, new EnergyTotals(30, 28, 0, 1, 1, 1)));
            }

            days[days.FindIndex(x => x.Date == new DateOnly(2026, 10, 10))] = EnergyDay.Missing(new DateOnly(2026, 10, 10));   // a real hole
            return days;
        };

        await h.Service.BackfillAsync();

        Assert.Equal(new DateOnly(2026, 10, 1), h.Store.Days.Keys.Min());
        Assert.True(h.Store.Days[new DateOnly(2026, 10, 10)].IsMissing);
    }
}
