import type { OutageRecord } from '@/api/types';
import { diffDays, hourOfDay, isoAt } from '@/lib/dates';
import { batteryRuntime, DEMO_BACKUP_LIMIT_KW } from '@/lib/batteryRuntime';
import { coverage } from '@/features/battery/model';
import type { OutageWindow } from '@/lib/outageSchedule';
import type { DayModel, Now, OutageSpan, Pt } from './model';

// What the export-sale page says about "now": grid status, income, backup readiness, the outage banner and the
// next-outage check. Pure functions of the day model and the viewing moment — the components only format them.

export interface DeriveCtx {
  m: DayModel;
  now: Now;
  hour: number;
  /** Today's scheduled outage from the settings, if the owner entered one. */
  sched: OutageWindow | null;
  /** Typical whole-house draw during an outage (kW). */
  typicalKw: number | null;
}

export type GridChip = { s: 'unknown' | 'outage' | 'idle' } | { s: 'sell' | 'buy'; kw: number };

export function gridChip(now: Now): GridChip {
  if (now.gap || !now.gridKnown) return { s: 'unknown' };
  if (now.outage) return { s: 'outage' };
  if (now.grid > 0.001) return { s: 'sell', kw: now.grid };
  if (now.grid < -0.001) return { s: 'buy', kw: -now.grid };
  return { s: 'idle' };
}

/** The outage the grid is in at `hour` (the open one at the end of the data counts in live mode). */
export function currentSpan(m: DayModel, hour: number, now: Now): OutageSpan | null {
  if (!now.outage || now.gap) return null;
  for (let i = m.spans.length - 1; i >= 0; i--) {
    const sp = m.spans[i]!;
    if (sp.s <= hour && (sp.e === null || hour < sp.e)) return { s: sp.s, e: null };
  }
  return now.outage ? { s: hour, e: null } : null;
}

/** When the current outage should end: the real end if it is known, else the daily schedule if it covers the start. */
export function expectedEnd(sp: OutageSpan, sched: OutageWindow | null): number | null {
  if (sp.e !== null) return sp.e;
  if (!sched) return null;
  if (sp.s >= sched.s - 0.75 && sp.s < sched.e) return sched.e;
  // The first frame of the day can belong to yesterday's scheduled outage.
  if (sched.e > 24 && sp.s >= sched.s - 24 - 0.75 && sp.s < sched.e - 24) return sched.e - 24;
  return null;
}

export interface SpanStats {
  hours: number;
  usedKwh: number;
  minSoc: number | null;
}

/** Energy and lowest charge of an outage, from the frames inside it. */
export function spanStats(m: DayModel, sp: { s: number; e: number }): SpanStats {
  const inside = m.pts.filter((p) => p.h >= sp.s - 1e-9 && p.h <= sp.e + 1e-9);
  const first = inside[0];
  const after = inside.at(-1);
  const socs = inside.map((p) => p.soc).filter((s): s is number => s !== null);
  const used = first && after ? after.eOutSolar - first.eOutSolar + (after.eOutBatt - first.eOutBatt) : 0;
  return { hours: sp.e - sp.s, usedKwh: Math.max(0, used), minSoc: socs.length ? Math.min(...socs) : null };
}

export function readiness({ now, m, typicalKw }: DeriveCtx, inOut: boolean) {
  const loadKw = inOut ? Math.max(0, -now.batt) : typicalKw;
  const runtime = batteryRuntime({
    soc: now.gap ? null : now.soc,
    reserve: m.RES,
    capacityKwh: m.CAP,
    loadKw,
    maxOutputKw: m.simulated ? DEMO_BACKUP_LIMIT_KW : null,
  });
  return { ...runtime, loadKw };
}

export type NextOutage =
  | { kind: 'unknown' }
  | { kind: 'limited'; when: 'today' | 'tomorrow'; w: OutageWindow }
  | { kind: 'today'; w: OutageWindow; need: number; have: number; ok: boolean; shortHours: number }
  | {
      kind: 'now';
      s: number;
      e: number | null;
      onSolar: boolean;
      ok: boolean;
      shortHours: number;
      hoursLeft: number | null;
      exceedsLimit: boolean;
    }
  | { kind: 'tomorrow'; w: OutageWindow; need: number; have: number; ok: boolean; shortHours: number };

export function nextOutage(c: DeriveCtx, inOut: boolean): NextOutage {
  const { m, now, hour, sched, typicalKw } = c;
  const sp = inOut ? currentSpan(m, hour, now) : null;
  if (sp) {
    const e = expectedEnd(sp, sched);
    const { hours, exceedsLimit } = readiness(c, true);
    const remain = e === null ? Infinity : e - hour;
    return {
      kind: 'now',
      s: sp.s,
      e,
      onSolar: now.load > 0.05 && now.L['solar-home'] >= now.load - 0.01,
      ok: hours !== null && hours >= remain,
      shortHours: hours === null ? 0 : Math.max(0, remain - hours),
      hoursLeft: hours,
      exceedsLimit,
    };
  }
  const estimate = coverage({
    soc: now.gap ? null : now.soc,
    reserve: m.RES,
    capacityKwh: m.CAP,
    typicalKw,
    maxOutputKw: m.simulated ? DEMO_BACKUP_LIMIT_KW : null,
    sched,
    hourNow: hour,
    peakKw: 0,
  });
  if (estimate.kind === 'off' || estimate.kind === 'unknown') return { kind: 'unknown' };
  if (estimate.kind === 'limited') return { kind: 'limited', when: estimate.when, w: estimate.sched };
  return {
    kind: estimate.when,
    w: estimate.sched,
    need: estimate.need,
    have: estimate.have,
    ok: estimate.kind === 'ok',
    shortHours: estimate.shortHours,
  };
}

export type Banner =
  | { kind: 'outage'; sp: OutageSpan; end: number | null; hoursLeft: number | null; onSolar: boolean }
  | { kind: 'heavy'; sp: OutageSpan; end: number; hoursLeft: number; beforeEnd: number }
  | { kind: 'back'; stats: SpanStats; day: boolean };

/** Outage banner: grid down, heavy load that will empty the battery before the end, or "back to grid" for 20 minutes. */
export function banner(c: DeriveCtx, inOut: boolean): Banner | null {
  const { m, now, hour, sched } = c;
  if (inOut) {
    const sp = currentSpan(m, hour, now);
    if (!sp) return null;
    const end = expectedEnd(sp, sched);
    const { hours: tLeft } = readiness(c, true);
    const remain = end === null ? Infinity : end - hour;
    if (end !== null && tLeft !== null && tLeft < remain) {
      return { kind: 'heavy', sp, end, hoursLeft: tLeft, beforeEnd: remain - tLeft };
    }
    return {
      kind: 'outage',
      sp,
      end,
      hoursLeft: tLeft,
      onSolar: now.load > 0.05 && now.L['solar-home'] >= now.load - 0.01,
    };
  }
  if (now.gap || !now.gridKnown) return null;
  const last = [...m.spans].reverse().find((s) => s.e !== null && hour >= s.e && hour < s.e + 0.34);
  if (last && last.e !== null) {
    return { kind: 'back', stats: spanStats(m, { s: last.s, e: last.e }), day: hour < m.SS - 0.5 };
  }
  return null;
}

/** Production of the day's best moment up to the shown frame. */
export function peakOf(m: DayModel, hour: number): Pt | null {
  let best: Pt | null = null;
  for (const p of m.pts) {
    if (p.h > hour + 1e-9) break;
    if (!best || p.pv > best.pv) best = p;
  }
  return best && best.pv > 0.05 ? best : null;
}

export interface LogRow {
  key: string;
  /** Days before today (0 = today). */
  ago: number;
  startedAt: string;
  s: number;
  e: number | null;
  live: boolean;
  hours: number;
  usedKwh: number;
  minSoc: number | null;
}

/** The outage list for the card, as of `hour`: today's outage is replayed from the frames, earlier ones come as stored. */
export function outageRows(c: DeriveCtx, records: OutageRecord[], live: boolean, today: string): LogRow[] {
  const { m, hour } = c;
  const rows: LogRow[] = [];
  const observedAt = Date.parse(isoAt(today, 0)) + hour * 3_600_000;
  for (const r of records) {
    const date = r.start.slice(0, 10);
    const ago = diffDays(date, today);
    const s = hourOfDay(r.start);
    if (!live && Date.parse(r.start) > observedAt) continue;
    if (!live && (r.end === null || observedAt < Date.parse(r.end))) {
      const st = spanStats(m, { s: ago === 0 ? s : 0, e: hour });
      rows.push({
        key: String(r.id),
        ago,
        startedAt: r.start,
        s,
        e: hour,
        live: true,
        hours: (observedAt - Date.parse(r.start)) / 3_600_000,
        usedKwh: st.usedKwh,
        minSoc: st.minSoc,
      });
      continue;
    }
    if (ago === 0) {
      if (hour < s) continue; // replaying before it happened
      const end = r.end === null ? null : hourOfDay(r.end) - 24 * diffDays(r.end.slice(0, 10), today);
      const open = end === null || hour < end;
      const upto = Math.min(hour, end ?? hour);
      rows.push({
        key: String(r.id),
        ago,
        startedAt: r.start,
        s,
        e: end,
        live: end === null || open,
        hours: (r.durationMinutes ?? Math.max(0, upto - s) * 60) / 60,
        usedKwh: r.energyUsedKwh,
        minSoc: r.minSocPct === null ? null : r.minSocPct / 100,
      });
      continue;
    }
    rows.push({
      key: String(r.id),
      ago,
      startedAt: r.start,
      s,
      e: r.end === null ? null : hourOfDay(r.end),
      live: r.ongoing,
      hours: (r.durationMinutes ?? 0) / 60,
      usedKwh: r.energyUsedKwh,
      minSoc: r.minSocPct === null ? null : r.minSocPct / 100,
    });
  }
  return rows.slice(0, 4);
}

/** String imbalance today: how far PV2 trails PV1 (%), from the counters; 0 while they are balanced or unknown. */
export function stringGapPct(now: Now): number {
  if (now.ePv1 === null || now.ePv2 === null || now.ePv1 <= 0.3) return 0;
  return ((now.ePv1 - now.ePv2) / now.ePv1) * 100;
}
