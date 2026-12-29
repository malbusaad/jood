import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { addDays, eachDate, fromIsoDate, toIsoDate, todayInRiyadh } from "../lib/dates.js";
import { formatDateAr } from "../lib/format.js";
import { notifyOwner, type WhatsAppSender } from "./notifications.js";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * «ربط التقويم» with booking sites such as Liwanee, through iCal (.ics) links:
 * - export: our booked days, as a private link the other site reads (no guest data, only «محجوز»);
 * - import: the other site's link, read every 30 minutes; its booked days close booking on our site.
 *
 * A day here is a stay day (check-in that day, check-out the next morning), which matches a «night»
 * on booking sites: an all-day event from 1 to 3 January blocks the 1st and the 2nd.
 */

/** How far ahead and back an imported calendar is read (older and later days are ignored). */
const IMPORT_PAST_DAYS = 7;
const IMPORT_FUTURE_DAYS = 730;
/** One event never blocks more than this many days (a guard against a malformed calendar). */
const MAX_EVENT_DAYS = 90;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_FEED_BYTES = 2 * 1024 * 1024;

// ───────────────────────────── reading .ics ─────────────────────────────

export interface IcsEvent {
  start: string;
  /** Exclusive end date. */
  end: string;
}

/** Joins folded lines (RFC 5545: a line starting with a space or tab continues the previous one). */
function unfold(text: string): string[] {
  return text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

/**
 * A DATE or DATE-TIME value as the stay date it falls on (Saudi time).
 * «20270101» → 2027-01-01; «20270101T120000Z» → its date in Riyadh; a local time or TZID time → its own date.
 */
function icsDate(value: string): string | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h !== undefined && z) {
    const utc = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)));
    if (Number.isNaN(utc.getTime())) return null;
    return todayInRiyadh(utc);
  }
  const iso = `${y}-${mo}-${d}`;
  return toIsoDate(fromIsoDate(iso)) === iso ? iso : null;
}

/** The booked events of an iCal calendar (cancelled events are skipped). Throws if it is not a calendar. */
export function parseIcs(text: string): IcsEvent[] {
  const lines = unfold(text);
  if (!lines.some((l) => l.trim().toUpperCase() === "BEGIN:VCALENDAR")) throw new Error("الرابط لا يحتوي على تقويم (.ics)");
  const events: IcsEvent[] = [];
  let cur: { start?: string; end?: string; cancelled?: boolean } | null = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") cur = {};
    else if (upper === "END:VEVENT") {
      if (cur?.start && !cur.cancelled) {
        // No end: a one-day event. An end on the same day (e.g. a timed event): that day.
        const end = cur.end && cur.end > cur.start ? cur.end : addDays(cur.start, 1);
        events.push({ start: cur.start, end });
      }
      cur = null;
    } else if (cur) {
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const name = line.slice(0, colon).split(";")[0]!.toUpperCase();
      const value = line.slice(colon + 1);
      if (name === "DTSTART") cur.start = icsDate(value) ?? undefined;
      else if (name === "DTEND") cur.end = icsDate(value) ?? undefined;
      else if (name === "STATUS" && value.trim().toUpperCase() === "CANCELLED") cur.cancelled = true;
    }
  }
  return events;
}

/** The booked days of the events, within the window read from imported calendars. */
export function blockedDays(events: IcsEvent[], today = todayInRiyadh()): string[] {
  const from = addDays(today, -IMPORT_PAST_DAYS);
  const to = addDays(today, IMPORT_FUTURE_DAYS);
  const days = new Set<string>();
  for (const e of events) {
    const end = e.end < addDays(e.start, MAX_EVENT_DAYS) ? e.end : addDays(e.start, MAX_EVENT_DAYS);
    for (const d of eachDate(e.start > from ? e.start : from, end < to ? end : to)) days.add(d);
  }
  return [...days].sort();
}

// ───────────────────────────── writing .ics ─────────────────────────────

/** Consecutive days grouped into [start, endExclusive) ranges. */
function ranges(days: string[]): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (const d of [...new Set(days)].sort()) {
    const last = out.at(-1);
    if (last && last.end === d) last.end = addDays(d, 1);
    else out.push({ start: d, end: addDays(d, 1) });
  }
  return out;
}

const icsDay = (d: string) => d.replaceAll("-", "");

/** Our calendar as .ics: one all-day «Booked» event per run of booked days. Nothing about the guests. */
export function buildIcs(days: string[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Jood Rest//Booking calendar//AR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Jood Rest",
  ];
  for (const r of ranges(days)) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${icsDay(r.start)}-${icsDay(r.end)}@jood-rest`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDay(r.start)}`,
      `DTEND;VALUE=DATE:${icsDay(r.end)}`,
      "SUMMARY:Booked",
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/**
 * Days taken on our site, for the export: every day an active booking (any part, any status that
 * holds the day, including requests awaiting payment) occupies. Days that came from other
 * calendars are not sent back to them.
 */
export async function ourBookedDays(db: Db, today = todayInRiyadh()): Promise<string[]> {
  const locks = await db.bookingLock.findMany({
    where: { date: { gte: fromIsoDate(addDays(today, -30)), lte: fromIsoDate(addDays(today, IMPORT_FUTURE_DAYS)) } },
    select: { date: true },
    distinct: ["date"],
  });
  return locks.map((l) => toIsoDate(l.date)).sort();
}

// ───────────────────────────── export link ─────────────────────────────

const EXPORT_KEY = "calendarExportToken";

/** The private token of our export link (created on first use). Stored apart from the public settings. */
export async function exportToken(db: Db): Promise<string> {
  const row = await db.siteSetting.findUnique({ where: { key: EXPORT_KEY } });
  const v = row?.value as { token?: unknown } | undefined;
  if (typeof v?.token === "string" && v.token.length >= 32) return v.token;
  return rotateExportToken(db);
}

/** A new export link: the old one stops working at once. */
export async function rotateExportToken(db: Db): Promise<string> {
  const token = randomBytes(24).toString("hex");
  await db.siteSetting.upsert({ where: { key: EXPORT_KEY }, create: { key: EXPORT_KEY, value: { token } }, update: { value: { token } } });
  return token;
}

export async function exportTokenMatches(db: Db, given: string): Promise<boolean> {
  const row = await db.siteSetting.findUnique({ where: { key: EXPORT_KEY } });
  const token = (row?.value as { token?: unknown } | undefined)?.token;
  if (typeof token !== "string") return false;
  const a = Buffer.from(token);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function exportUrl(publicBaseUrl: string, token: string): string {
  return `${publicBaseUrl.replace(/\/+$/, "")}/api/calendar/${token}.ics`;
}

// ───────────────────────────── import ─────────────────────────────

/** Only web links; never the server itself or the local network. */
export function feedUrlProblem(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "الرابط غير صحيح";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "الرابط يجب أن يبدأ بـ https://";
  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(":")
  ) {
    return "الرابط يجب أن يكون لموقع على الإنترنت";
  }
  return null;
}

export type FeedFetcher = (url: string) => Promise<string>;

/** Downloads a calendar (size and time limited). Throws with a short Arabic reason. */
export const fetchFeed: FeedFetcher = async (url) => {
  const problem = feedUrlProblem(url);
  if (problem) throw new Error(problem);
  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: "text/calendar, text/plain, */*", "User-Agent": "JoodRest-Calendar/1.0" },
      redirect: "follow",
    });
  } catch {
    throw new Error("تعذر الوصول إلى الرابط");
  }
  if (!res.ok) throw new Error(`رد الموقع الآخر برمز ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_FEED_BYTES) throw new Error("ملف التقويم كبير جدًا");
  return text;
};

export interface SyncResult {
  ok: boolean;
  error?: string;
  days?: number;
  added?: string[];
}

/**
 * Reads one calendar and replaces its booked days. On failure the days from the last successful
 * read stay (a site that is briefly down never reopens booked days) and the reason is kept.
 * The owner is told about newly booked days (not on the very first read) and about any day that
 * is also booked on our site.
 */
export async function syncFeed(db: PrismaClient, feedId: string, fetcher: FeedFetcher, whatsapp: WhatsAppSender | null): Promise<SyncResult> {
  const feed = await db.calendarFeed.findUnique({ where: { id: feedId }, include: { blocks: { select: { date: true } } } });
  if (!feed) return { ok: false, error: "التقويم غير موجود" };
  const now = new Date();
  let days: string[];
  try {
    days = blockedDays(parseIcs(await fetcher(feed.url)));
  } catch (err) {
    const error = (err instanceof Error ? err.message : "خطأ غير معروف").slice(0, 300);
    await db.calendarFeed.update({ where: { id: feed.id }, data: { lastTryAt: now, lastError: error } });
    return { ok: false, error };
  }

  const before = new Set(feed.blocks.map((b) => toIsoDate(b.date)));
  const added = days.filter((d) => !before.has(d));
  await db.$transaction([
    db.externalBlock.deleteMany({ where: { feedId: feed.id } }),
    db.externalBlock.createMany({ data: days.map((d) => ({ feedId: feed.id, date: fromIsoDate(d) })) }),
    db.calendarFeed.update({ where: { id: feed.id }, data: { lastTryAt: now, lastSyncAt: now, lastError: null } }),
  ]);

  const today = todayInRiyadh();
  const upcoming = added.filter((d) => d >= today);
  if (feed.lastSyncAt && upcoming.length > 0) {
    await notifyOwner(db, { type: "SYSTEM", title: `حجز جديد في ${feed.name}`, body: `أيام محجوزة: ${upcoming.map(formatDateAr).join("، ")}\nأُغلقت هذه الأيام في الموقع تلقائيًا.` }, whatsapp);
  }
  // A day booked there and here: a double booking the owner must sort out.
  if (upcoming.length > 0) {
    const clash = await db.bookingLock.findMany({ where: { date: { in: upcoming.map(fromIsoDate) } }, select: { date: true, booking: { select: { reference: true } } } });
    if (clash.length > 0) {
      const refs = [...new Set(clash.map((c) => c.booking.reference))].join("، ");
      const dates = [...new Set(clash.map((c) => toIsoDate(c.date)))].sort().map(formatDateAr).join("، ");
      await notifyOwner(db, { type: "SYSTEM", title: `تعارض مع ${feed.name}`, body: `${dates} محجوز في ${feed.name} وفي الموقع (${refs}). راجع الحجزين.` }, whatsapp);
    }
  }
  return { ok: true, days: days.length, added };
}

/** Reads every active calendar (every 30 minutes, and on demand). */
export async function syncAllFeeds(db: PrismaClient, fetcher: FeedFetcher, whatsapp: WhatsAppSender | null) {
  const feeds = await db.calendarFeed.findMany({ where: { active: true }, select: { id: true } });
  for (const f of feeds) await syncFeed(db, f.id, fetcher, whatsapp);
}

/**
 * Days among `dates` booked on another site (active calendars only), with the calendar names.
 * Guests can never book them; the owner sees a warning (they may be recording that same booking).
 */
export async function externallyBlocked(db: Db, dates: string[]): Promise<Map<string, string[]>> {
  if (dates.length === 0) return new Map();
  const rows = await db.externalBlock.findMany({
    where: { date: { in: dates.map(fromIsoDate) }, feed: { active: true } },
    select: { date: true, feed: { select: { name: true } } },
  });
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const d = toIsoDate(r.date);
    out.set(d, [...(out.get(d) ?? []), r.feed.name]);
  }
  return out;
}
