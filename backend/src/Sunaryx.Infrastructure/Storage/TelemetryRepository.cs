using Sunaryx.Application.Abstractions;
using Sunaryx.Domain.Backup;
using Sunaryx.Domain.Devices;
using Sunaryx.Domain.Plants;
using Sunaryx.Domain.Telemetry;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace Sunaryx.Infrastructure.Storage;

/// <summary>
/// PostgreSQL / TimescaleDB implementation of the telemetry ports (ADR 0003), scoped to the <see cref="ActiveSource"/>.
/// Reads are plain LINQ; writes are hand-written <c>INSERT … ON CONFLICT</c> upserts (bulk ones through <c>unnest</c>), so
/// every write is idempotent. Instants go in as UTC; <c>DateTimeOffset</c> parameters must have offset 0 for Npgsql.
/// </summary>
internal sealed class TelemetryRepository(SunaryxDbContext db, ActiveSource source, Plant plant, TimeProvider time)
    : ITelemetryStore, ITelemetryReader
{
    private readonly string _source = source.Name;

    // ------------------------------------------------------------------ write

    public async Task<bool> SaveSnapshotAsync(LiveSnapshot snapshot, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        var observed = snapshot.Frame.Timestamp.UtcDateTime;
        var json = SnapshotDocument.Serialize(snapshot);
        var now = time.GetUtcNow().UtcDateTime;

        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);

        // only a newer snapshot replaces the stored one; an equal or older one (logger offline) changes nothing
        var stored = await db.Database.ExecuteSqlAsync($"""
            INSERT INTO live_snapshots (source, observed_at, snapshot, updated_at)
            VALUES ({_source}, {observed}, {json}::jsonb, {now})
            ON CONFLICT (source) DO UPDATE
               SET observed_at = EXCLUDED.observed_at, snapshot = EXCLUDED.snapshot, updated_at = EXCLUDED.updated_at
             WHERE live_snapshots.observed_at < EXCLUDED.observed_at
            """, cancellationToken).ConfigureAwait(false);
        if (stored == 0)
        {
            return false;
        }

        await UpsertFramesCoreAsync([snapshot.Frame], cancellationToken).ConfigureAwait(false);
        await UpsertDaysCoreAsync([new EnergyDay(plant.LocalDate(snapshot.Frame.Timestamp), snapshot.Today)], cancellationToken).ConfigureAwait(false);
        foreach (var (metric, value) in ReadingMetrics.From(snapshot))
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO readings (ts, source, metric, value) VALUES ({observed}, {_source}, {metric.ToString()}, {value})
                ON CONFLICT (ts, source, metric) DO UPDATE SET value = EXCLUDED.value
                """, cancellationToken).ConfigureAwait(false);
        }

        await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
        return true;
    }

    public Task UpsertFramesAsync(IReadOnlyCollection<PowerFrame> frames, CancellationToken cancellationToken = default) =>
        UpsertFramesCoreAsync(frames, cancellationToken);

    public async Task UpsertDaysAsync(IReadOnlyCollection<EnergyDay> days, CancellationToken cancellationToken = default)
    {
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        await UpsertDaysCoreAsync(days, cancellationToken).ConfigureAwait(false);
        await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task UpsertDevicesAsync(IReadOnlyCollection<Device> devices, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(devices);
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        foreach (var d in devices)
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO devices (source, id, kind, model, firmware_version, status, last_seen_at, signal_strength_pct)
                VALUES ({_source}, {d.Id}, {d.Kind.ToString()}, {d.Model}, {d.FirmwareVersion}, {d.Status.ToString()}, {Utc(d.LastSeenAt)}, {d.SignalStrengthPct})
                ON CONFLICT (source, id) DO UPDATE
                   SET kind = EXCLUDED.kind, model = EXCLUDED.model, firmware_version = EXCLUDED.firmware_version,
                       status = EXCLUDED.status, last_seen_at = EXCLUDED.last_seen_at, signal_strength_pct = EXCLUDED.signal_strength_pct
                """, cancellationToken).ConfigureAwait(false);
        }

        await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task UpsertAlarmsAsync(IReadOnlyCollection<Alarm> alarms, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(alarms);
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        foreach (var a in alarms)
        {
            // acknowledged_at is deliberately not touched: the source knows nothing about it
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO alarms (source, id, device_id, code, message, severity, started_at, ended_at)
                VALUES ({_source}, {a.Id}, {a.DeviceId}, {a.Code}, {a.Message}, {a.Severity.ToString()}, {a.StartedAt.UtcDateTime}, {Utc(a.EndedAt)})
                ON CONFLICT (source, id) DO UPDATE
                   SET device_id = EXCLUDED.device_id, code = EXCLUDED.code, message = EXCLUDED.message,
                       severity = EXCLUDED.severity, started_at = EXCLUDED.started_at, ended_at = EXCLUDED.ended_at
                """, cancellationToken).ConfigureAwait(false);
        }

        await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task UpsertOutagesAsync(IReadOnlyCollection<Outage> outages, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(outages);
        await using var tx = await db.Database.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        foreach (var o in outages)
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO outages (source, start_ts, end_ts, battery_kwh, solar_kwh, min_soc_pct, peak_load_w)
                VALUES ({_source}, {o.Start.UtcDateTime}, {Utc(o.End)}, {o.BatteryKwh}, {o.SolarKwh}, {o.MinSocPct}, {o.PeakLoadW})
                ON CONFLICT (source, start_ts) DO UPDATE
                   SET end_ts = EXCLUDED.end_ts, battery_kwh = EXCLUDED.battery_kwh, solar_kwh = EXCLUDED.solar_kwh,
                       min_soc_pct = EXCLUDED.min_soc_pct, peak_load_w = EXCLUDED.peak_load_w
                """, cancellationToken).ConfigureAwait(false);
        }

        await tx.CommitAsync(cancellationToken).ConfigureAwait(false);
    }

    public async Task<bool> AcknowledgeAlarmAsync(string alarmId, DateTimeOffset at, CancellationToken cancellationToken = default)
    {
        var atUtc = at.UtcDateTime;
        // coalesce: acknowledging twice keeps the first time
        var changed = await db.Database.ExecuteSqlAsync($"""
            UPDATE alarms SET acknowledged_at = COALESCE(acknowledged_at, {atUtc}) WHERE source = {_source} AND id = {alarmId}
            """, cancellationToken).ConfigureAwait(false);
        return changed > 0;
    }

    // ------------------------------------------------------------------ read

    public async Task<LiveSnapshot?> GetLatestSnapshotAsync(CancellationToken cancellationToken = default)
    {
        var json = await db.LiveSnapshots.AsNoTracking()
            .Where(s => s.Source == _source)
            .Select(s => s.Snapshot)
            .SingleOrDefaultAsync(cancellationToken).ConfigureAwait(false);
        return json is null ? null : SnapshotDocument.Deserialize(json);
    }

    public async Task<IReadOnlyList<PowerFrame>> GetFramesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default)
    {
        var (f, t) = (from.UtcDateTime, to.UtcDateTime);
        var rows = await db.PowerFrames.AsNoTracking()
            .Where(x => x.Source == _source && x.Ts >= f && x.Ts < t)
            .OrderBy(x => x.Ts)
            .ToListAsync(cancellationToken).ConfigureAwait(false);
        return rows.ConvertAll(r => new PowerFrame(r.Ts, r.PvW, r.Pv1W, r.Pv2W, r.LoadW, r.BatteryW, r.GridW, r.SocPct, r.GridState));
    }

    public async Task<IReadOnlyList<EnergyDay>> GetDaysAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken = default)
    {
        var rows = await db.EnergyDays.AsNoTracking()
            .Where(x => x.Source == _source && x.Date >= from && x.Date <= to)
            .OrderBy(x => x.Date)
            .ToListAsync(cancellationToken).ConfigureAwait(false);
        return rows.ConvertAll(r => r.Missing
            ? EnergyDay.Missing(r.Date)
            : new EnergyDay(r.Date, new EnergyTotals(
                r.ProductionKwh ?? 0, r.ExportKwh ?? 0, r.ImportKwh ?? 0, r.ConsumptionKwh ?? 0, r.ChargeKwh ?? 0, r.DischargeKwh ?? 0,
                r.Pv1Kwh, r.Pv2Kwh)));
    }

    public async Task<DateOnly?> GetFirstDayAsync(CancellationToken cancellationToken = default) =>
        await db.EnergyDays.AsNoTracking()
            .Where(x => x.Source == _source)
            .MinAsync(x => (DateOnly?)x.Date, cancellationToken).ConfigureAwait(false);

    public async Task<IReadOnlyList<Device>> GetDevicesAsync(CancellationToken cancellationToken = default)
    {
        var rows = await db.Devices.AsNoTracking().Where(x => x.Source == _source).OrderBy(x => x.Id).ToListAsync(cancellationToken).ConfigureAwait(false);
        return rows.ConvertAll(r => new Device(r.Id, r.Kind, r.Model, r.FirmwareVersion, r.Status, r.LastSeenAt, r.SignalStrengthPct));
    }

    public async Task<IReadOnlyList<Alarm>> GetAlarmsAsync(DateTimeOffset from, DateTimeOffset to, bool activeOnly, CancellationToken cancellationToken = default)
    {
        var (f, t) = (from.UtcDateTime, to.UtcDateTime);
        var query = db.Alarms.AsNoTracking().Where(x => x.Source == _source && x.StartedAt >= f && x.StartedAt < t);
        if (activeOnly)
        {
            query = query.Where(x => x.EndedAt == null);
        }

        var rows = await query.OrderByDescending(x => x.StartedAt).ToListAsync(cancellationToken).ConfigureAwait(false);
        return rows.ConvertAll(r => new Alarm(r.Id, r.DeviceId, r.Code, r.Message, r.Severity, r.StartedAt, r.EndedAt, r.AcknowledgedAt));
    }

    public async Task<IReadOnlyList<Outage>> GetOutagesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default)
    {
        var (f, t) = (from.UtcDateTime, to.UtcDateTime);
        var rows = await db.Outages.AsNoTracking()
            .Where(x => x.Source == _source && x.StartTs < t && (x.EndTs == null || x.EndTs >= f))
            .OrderByDescending(x => x.StartTs)
            .ToListAsync(cancellationToken).ConfigureAwait(false);
        return rows.ConvertAll(ToOutage);
    }

    public async Task<Outage?> GetOutageAsync(DateTimeOffset start, CancellationToken cancellationToken = default)
    {
        // ids are whole seconds, stored instants may carry fractions: match the second
        var s = start.UtcDateTime;
        var e = s.AddSeconds(1);
        var row = await db.Outages.AsNoTracking().FirstOrDefaultAsync(x => x.Source == _source && x.StartTs >= s && x.StartTs < e, cancellationToken).ConfigureAwait(false);
        return row is null ? null : ToOutage(row);
    }

    public async Task<IReadOnlyList<ReadingPoint>> GetReadingsAsync(ReadingMetric metric, DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default)
    {
        var (f, t) = (from.UtcDateTime, to.UtcDateTime);
        var rows = await db.Readings.AsNoTracking()
            .Where(x => x.Source == _source && x.Metric == metric && x.Ts >= f && x.Ts < t)
            .OrderBy(x => x.Ts)
            .Select(x => new { x.Ts, x.Value })
            .ToListAsync(cancellationToken).ConfigureAwait(false);
        return rows.ConvertAll(r => new ReadingPoint(r.Ts, r.Value));
    }

    // ------------------------------------------------------------------ helpers

    private static Outage ToOutage(OutageRow r) => new(r.StartTs, r.EndTs, r.BatteryKwh, r.SolarKwh, r.MinSocPct, r.PeakLoadW);

    private static DateTime? Utc(DateTimeOffset? value) => value?.UtcDateTime;

    private async Task UpsertFramesCoreAsync(IReadOnlyCollection<PowerFrame> frames, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(frames);
        if (frames.Count == 0)
        {
            return;
        }

        // a statement may not touch the same row twice: keep the last frame per instant
        var f = frames.GroupBy(x => x.Timestamp.UtcDateTime).Select(g => g.Last()).OrderBy(x => x.Timestamp).ToArray();
        await db.Database.ExecuteSqlRawAsync(
            """
            INSERT INTO power_frames (ts, source, pv_w, pv1_w, pv2_w, load_w, battery_w, grid_w, soc_pct, grid_state)
            SELECT u.ts, @source, u.pv, u.pv1, u.pv2, u.ld, u.bat, u.grd, u.soc, u.st
              FROM unnest(@ts, @pv, @pv1, @pv2, @ld, @bat, @grd, @soc, @st) AS u(ts, pv, pv1, pv2, ld, bat, grd, soc, st)
            ON CONFLICT (ts, source) DO UPDATE
               SET pv_w = EXCLUDED.pv_w, pv1_w = EXCLUDED.pv1_w, pv2_w = EXCLUDED.pv2_w, load_w = EXCLUDED.load_w,
                   battery_w = EXCLUDED.battery_w, grid_w = EXCLUDED.grid_w, soc_pct = EXCLUDED.soc_pct, grid_state = EXCLUDED.grid_state
            """,
            [
                new NpgsqlParameter("source", _source),
                Array("ts", NpgsqlDbType.TimestampTz, f.Select(x => x.Timestamp.UtcDateTime).ToArray()),
                Array("pv", NpgsqlDbType.Double, f.Select(x => x.PvPowerW).ToArray()),
                Array("pv1", NpgsqlDbType.Double, f.Select(x => x.Pv1PowerW).ToArray()),
                Array("pv2", NpgsqlDbType.Double, f.Select(x => x.Pv2PowerW).ToArray()),
                Array("ld", NpgsqlDbType.Double, f.Select(x => x.LoadPowerW).ToArray()),
                Array("bat", NpgsqlDbType.Double, f.Select(x => x.BatteryPowerW).ToArray()),
                Array("grd", NpgsqlDbType.Double, f.Select(x => x.GridPowerW).ToArray()),
                Array("soc", NpgsqlDbType.Double, f.Select(x => x.BatterySocPct).ToArray()),
                Array("st", NpgsqlDbType.Text, f.Select(x => x.GridState.ToString()).ToArray()),
            ], cancellationToken).ConfigureAwait(false);
    }

    private async Task UpsertDaysCoreAsync(IReadOnlyCollection<EnergyDay> days, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(days);
        var real = days.Where(d => !d.IsMissing).GroupBy(d => d.Date).Select(g => g.Last()).OrderBy(d => d.Date).ToArray();
        if (real.Length > 0)
        {
            await db.Database.ExecuteSqlRawAsync(
                """
                INSERT INTO energy_days (date, source, missing, production_kwh, export_kwh, import_kwh, consumption_kwh, charge_kwh, discharge_kwh, pv1_kwh, pv2_kwh)
                SELECT u.d, @source, false, u.prod, u.exp, u.imp, u.cons, u.chg, u.dis, u.pv1, u.pv2
                  FROM unnest(@d, @prod, @exp, @imp, @cons, @chg, @dis, @pv1, @pv2) AS u(d, prod, exp, imp, cons, chg, dis, pv1, pv2)
                ON CONFLICT (date, source) DO UPDATE
                   SET missing = false, production_kwh = EXCLUDED.production_kwh, export_kwh = EXCLUDED.export_kwh,
                       import_kwh = EXCLUDED.import_kwh, consumption_kwh = EXCLUDED.consumption_kwh, charge_kwh = EXCLUDED.charge_kwh,
                       discharge_kwh = EXCLUDED.discharge_kwh, pv1_kwh = EXCLUDED.pv1_kwh, pv2_kwh = EXCLUDED.pv2_kwh
                """,
                [
                    new NpgsqlParameter("source", _source),
                    Array("d", NpgsqlDbType.Date, real.Select(x => x.Date).ToArray()),
                    Array("prod", NpgsqlDbType.Double, real.Select(x => x.Totals!.ProductionKwh).ToArray()),
                    Array("exp", NpgsqlDbType.Double, real.Select(x => x.Totals!.ExportKwh).ToArray()),
                    Array("imp", NpgsqlDbType.Double, real.Select(x => x.Totals!.ImportKwh).ToArray()),
                    Array("cons", NpgsqlDbType.Double, real.Select(x => x.Totals!.ConsumptionKwh).ToArray()),
                    Array("chg", NpgsqlDbType.Double, real.Select(x => x.Totals!.ChargeKwh).ToArray()),
                    Array("dis", NpgsqlDbType.Double, real.Select(x => x.Totals!.DischargeKwh).ToArray()),
                    Array("pv1", NpgsqlDbType.Double, real.Select(x => x.Totals!.Pv1Kwh).ToArray()),
                    Array("pv2", NpgsqlDbType.Double, real.Select(x => x.Totals!.Pv2Kwh).ToArray()),
                ], cancellationToken).ConfigureAwait(false);
        }

        var missing = days.Where(d => d.IsMissing).Select(d => d.Date).Distinct().Order().ToArray();
        if (missing.Length > 0)
        {
            // a missing record never replaces a day that has data
            await db.Database.ExecuteSqlRawAsync(
                """
                INSERT INTO energy_days (date, source, missing)
                SELECT u.d, @source, true FROM unnest(@d) AS u(d)
                ON CONFLICT (date, source) DO NOTHING
                """,
                [new NpgsqlParameter("source", _source), Array("d", NpgsqlDbType.Date, missing)], cancellationToken).ConfigureAwait(false);
        }
    }

    private static NpgsqlParameter Array(string name, NpgsqlDbType elementType, Array values) =>
        new(name, NpgsqlDbType.Array | elementType) { Value = values };
}
