using Sunaryx.Application.Abstractions;
using Sunaryx.Application.Settings;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Telemetry;
using Sunaryx.Infrastructure.Storage;
using Sunaryx.IntegrationTests.Support;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Sunaryx.IntegrationTests;

/// <summary>The telemetry store against the real PostgreSQL + TimescaleDB (ADR 0003).</summary>
[Collection(DatabaseTestGroup.Name)]
public sealed class StorageTests(PostgresFixture database) : IAsyncLifetime
{
    private static readonly DateTimeOffset Noon = TestApp.Tehran(2026, 11, 17, 12);
    private TestApp _app = null!;

    public async Task InitializeAsync()
    {
        if (TestDatabase.SkipReason is null)
        {
            _app = await TestApp.CreateAsync(database, Noon);
        }
    }

    public Task DisposeAsync()
    {
        _app?.Dispose();
        return Task.CompletedTask;
    }

    private static PowerFrame Frame(DateTimeOffset at, double pv = 3000, GridState grid = GridState.Exporting, double? soc = 100, double? pv1 = 1500) =>
        new(at, pv, pv1, pv1 is null ? null : pv - pv1, 6, 0, pv - 6, soc, grid);

    private Task<T> Store<T>(Func<ITelemetryStore, ITelemetryReader, Task<T>> action) =>
        _app.WithScopeAsync(sp => action(sp.GetRequiredService<ITelemetryStore>(), sp.GetRequiredService<ITelemetryReader>()));

    [DatabaseFact]
    public async Task The_migration_creates_the_hypertables_with_compression()
    {
        var hypertables = await database.ScalarAsync<long>("SELECT count(*) FROM timescaledb_information.hypertables WHERE hypertable_name IN ('power_frames', 'readings')");
        var policies = await database.ScalarAsync<long>("SELECT count(*) FROM timescaledb_information.jobs WHERE proc_name = 'policy_compression'");
        var tables = await database.ScalarAsync<long>(
            "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('energy_days','outages','alarms','devices','settings','live_snapshots')");

        Assert.Equal(2, hypertables);
        Assert.Equal(2, policies);
        Assert.Equal(6, tables);
    }

    [DatabaseFact]
    public async Task Frames_round_trip_in_time_order_and_upserting_twice_changes_nothing()
    {
        var frames = Enumerable.Range(0, 6).Select(i => Frame(Noon.AddMinutes(-5 * i), pv: 1000 + i)).ToList();

        var read = await Store(async (store, reader) =>
        {
            await store.UpsertFramesAsync(frames);
            await store.UpsertFramesAsync(frames);   // re-ingest the same window
            return await reader.GetFramesAsync(Noon.AddHours(-1), Noon.AddHours(1));
        });

        Assert.Equal(6, read.Count);
        Assert.Equal(read.OrderBy(f => f.Timestamp), read);
        Assert.Equal(frames.OrderBy(f => f.Timestamp).Select(f => f.PvPowerW), read.Select(f => f.PvPowerW));
        Assert.Equal(Noon.UtcDateTime, read[^1].Timestamp.UtcDateTime);
        Assert.Equal(GridState.Exporting, read[0].GridState);
        Assert.Equal(1500, read[0].Pv1PowerW);
    }

    [DatabaseFact]
    public async Task A_frame_batch_with_an_instant_twice_keeps_the_last_and_unknown_values_stay_null()
    {
        var first = Frame(Noon, pv: 1000);
        var second = Frame(Noon, pv: 2000, soc: null, pv1: null);

        var read = await Store(async (store, reader) =>
        {
            await store.UpsertFramesAsync([first, second]);
            return await reader.GetFramesAsync(Noon.AddMinutes(-1), Noon.AddMinutes(1));
        });

        var frame = Assert.Single(read);
        Assert.Equal(2000, frame.PvPowerW);
        Assert.Null(frame.BatterySocPct);
        Assert.Null(frame.Pv1PowerW);
    }

    [DatabaseFact]
    public async Task The_frame_range_is_half_open_and_gaps_are_just_absent_rows()
    {
        var read = await Store(async (store, reader) =>
        {
            await store.UpsertFramesAsync([Frame(Noon), Frame(Noon.AddMinutes(5)), Frame(Noon.AddMinutes(60))]);
            return await reader.GetFramesAsync(Noon, Noon.AddMinutes(60));
        });

        Assert.Equal(2, read.Count);   // the frame at exactly `to` is excluded, nothing is invented in between
    }

    [DatabaseFact]
    public async Task A_snapshot_is_stored_with_its_frame_readings_and_todays_counters_and_only_newer_ones_replace_it()
    {
        var snapshot = new LiveSnapshot(Frame(Noon), new EnergyTotals(20, 18, 0.1, 1, 1, 1, 10, 10), 21.5, 35, 229.4, 49.98);
        var older = snapshot with { Frame = Frame(Noon.AddMinutes(-5), pv: 1) };

        var (saved, again, olderSaved, latest, voltage, day) = await Store(async (store, reader) =>
        {
            var s1 = await store.SaveSnapshotAsync(snapshot);
            var s2 = await store.SaveSnapshotAsync(snapshot);
            var s3 = await store.SaveSnapshotAsync(older);
            var l = await reader.GetLatestSnapshotAsync();
            var v = await reader.GetReadingsAsync(ReadingMetric.GridVoltage, Noon.AddHours(-1), Noon.AddHours(1));
            var d = await reader.GetDaysAsync(new DateOnly(2026, 11, 17), new DateOnly(2026, 11, 17));
            return (s1, s2, s3, l, v, d);
        });

        Assert.True(saved);
        Assert.False(again);
        Assert.False(olderSaved);
        Assert.NotNull(latest);
        Assert.Equal(snapshot.Frame.Timestamp.UtcDateTime, latest.Frame.Timestamp.UtcDateTime);
        Assert.Equal(snapshot.Today, latest.Today);
        Assert.Equal(21.5, latest.BatteryTemperatureC);
        Assert.Equal(229.4, Assert.Single(voltage).Value);
        Assert.Equal(20, Assert.Single(day).Totals!.ProductionKwh);
    }

    [DatabaseFact]
    public async Task During_an_outage_the_missing_grid_voltage_is_a_gap_in_the_readings()
    {
        var outage = new LiveSnapshot(Frame(Noon, grid: GridState.Outage), EnergyTotals.Zero, 21, 35, null, null);

        var voltage = await Store(async (store, reader) =>
        {
            await store.SaveSnapshotAsync(outage);
            return await reader.GetReadingsAsync(ReadingMetric.GridVoltage, Noon.AddHours(-1), Noon.AddHours(1));
        });

        Assert.Empty(voltage);
    }

    [DatabaseFact]
    public async Task A_missing_day_never_replaces_a_real_one_but_a_real_one_replaces_a_missing_one()
    {
        var date = new DateOnly(2026, 11, 1);
        var real = new EnergyDay(date, new EnergyTotals(30, 28, 0, 1, 1, 1, 15, 15));

        var (afterMissing, afterReal) = await Store(async (store, reader) =>
        {
            await store.UpsertDaysAsync([real]);
            await store.UpsertDaysAsync([EnergyDay.Missing(date)]);
            var first = (await reader.GetDaysAsync(date, date))[0];

            await store.UpsertDaysAsync([EnergyDay.Missing(date.AddDays(1))]);
            await store.UpsertDaysAsync([new EnergyDay(date.AddDays(1), new EnergyTotals(12, 10, 0, 1, 0, 0))]);
            var second = (await reader.GetDaysAsync(date.AddDays(1), date.AddDays(1)))[0];
            return (first, second);
        });

        Assert.Equal(real, afterMissing);
        Assert.False(afterReal.IsMissing);
        Assert.Equal(12, afterReal.Totals!.ProductionKwh);
    }

    [DatabaseFact]
    public async Task A_missing_day_reads_back_as_missing_not_as_zero_and_the_database_forbids_zeros_with_the_flag()
    {
        var date = new DateOnly(2026, 11, 3);
        var read = await Store(async (store, reader) =>
        {
            await store.UpsertDaysAsync([EnergyDay.Missing(date)]);
            return (await reader.GetDaysAsync(date, date))[0];
        });

        Assert.True(read.IsMissing);
        Assert.Null(read.Totals);
        await Assert.ThrowsAsync<PostgresException>(() => database.ScalarAsync<int>(
            "INSERT INTO energy_days (date, source, missing, production_kwh, export_kwh, import_kwh, consumption_kwh, charge_kwh, discharge_kwh) "
            + "VALUES ('2026-01-01', 'x', true, 0, 0, 0, 0, 0, 0)"));
    }

    [DatabaseFact]
    public async Task The_first_day_is_the_monitoring_start()
    {
        var (empty, first) = await Store(async (store, reader) =>
        {
            var none = await reader.GetFirstDayAsync();
            await store.UpsertDaysAsync([new EnergyDay(new DateOnly(2026, 10, 5), EnergyTotals.Zero), new EnergyDay(new DateOnly(2026, 10, 9), EnergyTotals.Zero)]);
            return (none, await reader.GetFirstDayAsync());
        });

        Assert.Null(empty);
        Assert.Equal(new DateOnly(2026, 10, 5), first);
    }

    [DatabaseFact]
    public async Task Alarm_upserts_keep_the_acknowledgement_and_acknowledging_twice_keeps_the_first_time()
    {
        var alarm = new Alarm("A1", "inv", "F01", "Over temperature", AlarmSeverity.Warning, Noon.AddHours(-2), null);
        var firstAck = Noon;
        var secondAck = Noon.AddHours(1);

        var (stored, unknown) = await Store(async (store, reader) =>
        {
            await store.UpsertAlarmsAsync([alarm]);
            await store.AcknowledgeAlarmAsync("A1", firstAck);
            await store.AcknowledgeAlarmAsync("A1", secondAck);
            await store.UpsertAlarmsAsync([alarm with { EndedAt = Noon.AddMinutes(30) }]);   // the source now says it ended
            var all = await reader.GetAlarmsAsync(Noon.AddDays(-1), Noon.AddDays(1), activeOnly: false);
            return (all, await store.AcknowledgeAlarmAsync("nope", firstAck));
        });

        var read = Assert.Single(stored);
        Assert.Equal(firstAck.UtcDateTime, read.AcknowledgedAt!.Value.UtcDateTime);
        Assert.False(read.IsActive);
        Assert.False(unknown);
    }

    [DatabaseFact]
    public async Task Active_only_alarm_queries_skip_the_ended_ones_and_newest_come_first()
    {
        var ended = new Alarm("old", "inv", "X", "ended", AlarmSeverity.Info, Noon.AddHours(-5), Noon.AddHours(-4));
        var active = new Alarm("new", "inv", "Y", "active", AlarmSeverity.Fault, Noon.AddHours(-1), null);

        var (all, onlyActive) = await Store(async (store, reader) =>
        {
            await store.UpsertAlarmsAsync([ended, active]);
            return (await reader.GetAlarmsAsync(Noon.AddDays(-1), Noon.AddDays(1), false), await reader.GetAlarmsAsync(Noon.AddDays(-1), Noon.AddDays(1), true));
        });

        Assert.Equal(["new", "old"], all.Select(a => a.Id));
        Assert.Equal("new", Assert.Single(onlyActive).Id);
    }

    [DatabaseFact]
    public async Task Devices_are_upserted_by_id()
    {
        var logger = new Device("logger", DeviceKind.Collector, "Wi-Fi logger", "1.0", DeviceStatus.Online, Noon, 54);

        var read = await Store(async (store, reader) =>
        {
            await store.UpsertDevicesAsync([logger, new Device("inv", DeviceKind.Inverter, "5 kW", null, DeviceStatus.Online, Noon, null)]);
            await store.UpsertDevicesAsync([logger with { Status = DeviceStatus.Offline, SignalStrengthPct = null }]);
            return await reader.GetDevicesAsync();
        });

        Assert.Equal(2, read.Count);
        var updated = read.Single(d => d.Id == "logger");
        Assert.Equal(DeviceStatus.Offline, updated.Status);
        Assert.Null(updated.SignalStrengthPct);
        Assert.Null(read.Single(d => d.Id == "inv").FirmwareVersion);
    }

    [DatabaseFact]
    public async Task An_ongoing_outage_is_updated_when_it_ends_and_overlap_queries_find_it()
    {
        var start = Noon.AddHours(-2);
        var ongoing = new Outage(start, null, 0.5, 0, 90, 1100);

        var (during, closed, byId, miss) = await Store(async (store, reader) =>
        {
            await store.UpsertOutagesAsync([ongoing]);
            var d = await reader.GetOutagesAsync(Noon.AddHours(-1), Noon);
            await store.UpsertOutagesAsync([ongoing with { End = start.AddHours(2), BatteryKwh = 2.1, MinSocPct = 70 }]);
            var all = await reader.GetOutagesAsync(Noon.AddDays(-1), Noon.AddDays(1));
            var one = await reader.GetOutageAsync(start);
            var none = await reader.GetOutagesAsync(Noon.AddDays(5), Noon.AddDays(6));
            return (d, all, one, none);
        });

        Assert.True(Assert.Single(during).IsOngoing);
        var outage = Assert.Single(closed);
        Assert.Equal(start.AddHours(2).UtcDateTime, outage.End!.Value.UtcDateTime);
        Assert.Equal(70, outage.MinSocPct);
        Assert.Equal(2.1, byId!.BatteryKwh);
        Assert.Empty(miss);
    }

    [DatabaseFact]
    public async Task Settings_round_trip_as_a_document()
    {
        var settings = new UserSettings
        {
            PlantName = "Roof",
            ReserveSocPct = 30,
            Theme = ThemeMode.Dark,
            Tariff = new TariffSettings { PricePerKwh = 6100, Currency = "IRT", IsConfirmed = true },
            OutageSchedule = new OutageScheduleSettings { Enabled = true, Start = new TimeOnly(17, 15), DurationMinutes = 90 },
        };

        var (before, after) = await _app.WithScopeAsync(async sp =>
        {
            var store = sp.GetRequiredService<ISettingsStore>();
            var none = await store.GetAsync();
            await store.SaveAsync(settings);
            await store.SaveAsync(settings with { ReserveSocPct = 35 });
            return (none, await store.GetAsync());
        });

        Assert.Null(before);
        Assert.Equal(settings with { ReserveSocPct = 35 }, after);
    }

    [DatabaseFact]
    public async Task Another_data_source_cannot_see_these_rows()
    {
        await Store(async (store, _) =>
        {
            await store.UpsertFramesAsync([Frame(Noon)]);
            return 0;
        });

        var (own, other) = await _app.WithScopeAsync(async sp =>
        {
            var plant = sp.GetRequiredService<Sunaryx.Domain.Plants.Plant>();
            var db = new SunaryxDbContext(sp.GetRequiredService<Microsoft.EntityFrameworkCore.DbContextOptions<SunaryxDbContext>>());
            await using var owned = db;
            var elsewhere = new TelemetryRepository(db, new ActiveSource("solarman-cloud"), plant, TimeProvider.System);
            var mine = await sp.GetRequiredService<ITelemetryReader>().GetFramesAsync(Noon.AddHours(-1), Noon.AddHours(1));
            var theirs = await elsewhere.GetFramesAsync(Noon.AddHours(-1), Noon.AddHours(1));
            return (mine, theirs);
        });

        Assert.Single(own);
        Assert.Empty(other);
    }
}
