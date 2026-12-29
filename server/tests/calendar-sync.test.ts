import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { db, fullResource, makeApp, resetDb, signedIn } from "./helpers.js";
import { addDays, dayOfWeek, todayInRiyadh } from "../src/lib/dates.js";
import { blockedDays, buildIcs, parseIcs, syncFeed, type FeedFetcher } from "../src/services/calendarSync.js";

function nextSunday(): string {
  let d = addDays(todayInRiyadh(), 7);
  while (dayOfWeek(d) !== 0) d = addDays(d, 1);
  return d;
}
const SUN = nextSunday();
const ics = (d: string) => d.replaceAll("-", "");

/** A calendar like a booking site's: one all-day stay of `nights` nights from `start`. */
function siteCalendar(stays: { start: string; nights: number }[]) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Booking site//EN",
    ...stays.flatMap((s, i) => [
      "BEGIN:VEVENT",
      `UID:stay-${i}@site`,
      `DTSTART;VALUE=DATE:${ics(s.start)}`,
      `DTEND;VALUE=DATE:${ics(addDays(s.start, s.nights))}`,
      "SUMMARY:Reserved - Guest Name",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ].join("\r\n");
}

/** The other site's calendar, changed by each test; `fail` makes the download fail. */
let remote = { body: siteCalendar([]), fail: false };
const fetcher: FeedFetcher = async () => {
  if (remote.fail) throw new Error("تعذر الوصول إلى الرابط");
  return remote.body;
};
const app = makeApp({ calendarFetch: fetcher, publicBaseUrl: "https://jood.example" });
const FEED = "https://liwanee.example/calendar/ical/abc123.ics?s=1";

beforeEach(async () => {
  await resetDb();
  remote = { body: siteCalendar([]), fail: false };
});
afterAll(() => db.$disconnect());

function guest(i = 1) {
  return { name: `ضيف تجربة رقم${i}`, nationalId: "10234567" + String(i).padStart(2, "0"), phone: `05000000${String(i).padStart(2, "0")}`, acceptTerms: true };
}

describe("reading iCal calendars", () => {
  it("all-day events: nights from the start up to (not including) the end day", () => {
    const events = parseIcs(siteCalendar([{ start: SUN, nights: 2 }]));
    expect(events).toEqual([{ start: SUN, end: addDays(SUN, 2) }]);
    expect(blockedDays(events)).toEqual([SUN, addDays(SUN, 1)]);
  });

  it("timed events (UTC → Saudi date), folded lines, missing end, and cancelled events", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      // 12:00 UTC = 15:00 in Riyadh on that day; ends 01:00 UTC next day (04:00 Riyadh).
      `DTSTART:${ics(SUN)}T120000Z`,
      `DTEND:${ics(addDays(SUN, 1))}T010000Z`,
      "SUMMARY:A very long summary that the site folded",
      "  onto a second line",
      "END:VEVENT",
      "BEGIN:VEVENT",
      `DTSTART;VALUE=DATE:${ics(addDays(SUN, 3))}`,
      "END:VEVENT",
      "BEGIN:VEVENT",
      `DTSTART;VALUE=DATE:${ics(addDays(SUN, 5))}`,
      `DTEND;VALUE=DATE:${ics(addDays(SUN, 6))}`,
      "STATUS:CANCELLED",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    expect(blockedDays(parseIcs(text))).toEqual([SUN, addDays(SUN, 3)]);
  });

  it("a page that is not a calendar is refused", () => {
    expect(() => parseIcs("<html>login</html>")).toThrow(/تقويم/);
  });
});

describe("our calendar link (export)", () => {
  it("lists every booked day as «Booked» runs — no guest data — and only with the right token", async () => {
    const full = await fullResource();
    const r = await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: SUN, nights: 2, ...guest() });
    expect(r.status).toBe(201);

    const { agent } = await signedIn(app);
    const state = await agent.get("/api/admin/calendar-sync");
    expect(state.status).toBe(200);
    expect(state.body.exportUrl).toMatch(/^https:\/\/jood\.example\/api\/calendar\/[a-f0-9]{48}\.ics$/);
    const path = new URL(state.body.exportUrl).pathname;

    const cal = await request(app).get(path);
    expect(cal.status).toBe(200);
    expect(cal.headers["content-type"]).toMatch(/text\/calendar/);
    expect(cal.text).toContain(`DTSTART;VALUE=DATE:${ics(SUN)}`);
    expect(cal.text).toContain(`DTEND;VALUE=DATE:${ics(addDays(SUN, 2))}`);
    expect(cal.text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(cal.text).not.toContain("ضيف");
    expect(cal.text).not.toContain("0500");

    expect((await request(app).get("/api/calendar/" + "0".repeat(48) + ".ics")).status).toBe(404);
    expect((await request(app).get("/api/calendar/nope.ics")).status).toBe(404);

    // A new link: the old one stops working.
    const rotated = await agent.post("/api/admin/calendar-sync/export/rotate").send({});
    expect(rotated.body.exportUrl).not.toBe(state.body.exportUrl);
    expect((await request(app).get(path)).status).toBe(404);
    expect((await request(app).get(new URL(rotated.body.exportUrl).pathname)).status).toBe(200);
  });

  it("days that came from the other calendar are not sent back", () => {
    expect(buildIcs([])).not.toContain("VEVENT");
  });
});

describe("the other site's calendar (import)", () => {
  it("its booked days close booking for guests; the owner may still record a booking, with a warning", async () => {
    remote.body = siteCalendar([{ start: SUN, nights: 1 }]);
    const { agent } = await signedIn(app);
    const added = await agent.post("/api/admin/calendar-sync/feeds").send({ name: "ليواني", url: FEED });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body.result).toMatchObject({ ok: true, days: 1 });
    expect(added.body.feeds[0]).toMatchObject({ name: "ليواني", upcoming: [SUN], lastError: null });

    const full = await fullResource();
    const cal = await request(app).get("/api/public/calendar").query({ from: SUN, to: addDays(SUN, 2) });
    expect(cal.body.days.map((d: { available: boolean }) => d.available)).toEqual([false, true]);

    const booking = await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: SUN, nights: 1, ...guest() });
    expect(booking.status).toBe(409);
    const en = await request(app).post("/api/public/quote").set("X-Lang", "en").send({ resourceIds: [full.id], startDate: SUN, nights: 1 });
    expect(en.body).toMatchObject({ available: false, reason: "One of the chosen days is already booked" });
    expect((await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: addDays(SUN, 1), nights: 1, ...guest() })).status).toBe(201);

    const q = await agent.post("/api/admin/bookings/quote").send({ resourceIds: [full.id], startDate: SUN, nights: 1 });
    expect(q.body).toMatchObject({ available: true, external: [{ date: SUN, names: ["ليواني"] }] });
    const manual = await agent.post("/api/admin/bookings").send({ resourceIds: [full.id], startDate: SUN, nights: 1, name: "ضيف ليواني", phone: "0581234567", channel: "MANUAL", securityDeposit: 0 });
    expect(manual.status, JSON.stringify(manual.body)).toBe(201);

    const adminCal = await agent.get("/api/admin/calendar").query({ from: SUN, to: addDays(SUN, 7) });
    expect(adminCal.body.external).toEqual([{ date: SUN, names: ["ليواني"] }]);

    // Turned off or deleted: the days open again.
    const id = added.body.feeds[0].id;
    await agent.patch(`/api/admin/calendar-sync/feeds/${id}`).send({ active: false });
    // (SUN itself now holds the owner's booking; the calendar's day no longer counts.)
    const off = await agent.post("/api/admin/bookings/quote").send({ resourceIds: [full.id], startDate: addDays(SUN, 2), nights: 1 });
    expect(off.body.external).toEqual([]);
    expect((await agent.get("/api/admin/calendar").query({ from: SUN, to: addDays(SUN, 7) })).body.external).toEqual([]);
    await agent.patch(`/api/admin/calendar-sync/feeds/${id}`).send({ active: true });
    const del = await agent.delete(`/api/admin/calendar-sync/feeds/${id}`);
    expect(del.body.feeds).toEqual([]);
    expect(await db.externalBlock.count()).toBe(0);
  });

  it("a failed read keeps the last booked days and shows the reason; the next read replaces them", async () => {
    remote.body = siteCalendar([{ start: SUN, nights: 2 }]);
    const { agent } = await signedIn(app);
    const id = (await agent.post("/api/admin/calendar-sync/feeds").send({ name: "ليواني", url: FEED })).body.feeds[0].id;

    remote.fail = true;
    const failed = await agent.post(`/api/admin/calendar-sync/feeds/${id}/sync`).send({});
    expect(failed.body.result).toMatchObject({ ok: false, error: "تعذر الوصول إلى الرابط" });
    expect(failed.body.feeds[0]).toMatchObject({ lastError: "تعذر الوصول إلى الرابط", upcoming: [SUN, addDays(SUN, 1)] });

    remote = { body: siteCalendar([{ start: addDays(SUN, 3), nights: 1 }]), fail: false };
    const ok = await agent.post(`/api/admin/calendar-sync/feeds/${id}/sync`).send({});
    expect(ok.body.feeds[0]).toMatchObject({ lastError: null, upcoming: [addDays(SUN, 3)] });
  });

  it("tells the owner about new bookings there (not on the first read) and about clashes with ours", async () => {
    const full = await fullResource();
    expect((await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: addDays(SUN, 5), nights: 1, ...guest() })).status).toBe(201);
    remote.body = siteCalendar([{ start: SUN, nights: 1 }]);
    const { agent } = await signedIn(app);
    const id = (await agent.post("/api/admin/calendar-sync/feeds").send({ name: "ليواني", url: FEED })).body.feeds[0].id;
    const titles = async () => (await db.notification.findMany({ where: { type: "SYSTEM" }, orderBy: { createdAt: "asc" } })).map((n) => n.title);
    expect(await titles()).toEqual([]);

    remote.body = siteCalendar([{ start: SUN, nights: 1 }, { start: addDays(SUN, 5), nights: 1 }]);
    const r = await syncFeed(db, id, fetcher, null);
    expect(r).toMatchObject({ ok: true, added: [addDays(SUN, 5)] });
    expect(await titles()).toEqual(["حجز جديد في ليواني", "تعارض مع ليواني"]);

    // Nothing new: no more notices.
    await syncFeed(db, id, fetcher, null);
    expect(await titles()).toHaveLength(2);
  });

  it("only web links; owner only", async () => {
    const { agent } = await signedIn(app);
    for (const url of ["http://localhost:4000/x.ics", "https://127.0.0.1/x.ics", "file:///etc/passwd", "not a link"]) {
      expect((await agent.post("/api/admin/calendar-sync/feeds").send({ name: "x", url })).status).toBe(400);
    }
    const staff = await signedIn(app, "STAFF");
    expect((await staff.agent.get("/api/admin/calendar-sync")).status).toBe(403);
  });
});
