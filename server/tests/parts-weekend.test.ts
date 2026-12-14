import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { amenityBySlug, db, fullResource, makeApp, resetDb, signedIn } from "./helpers.js";
import { addDays, dayOfWeek, fromIsoDate, todayInRiyadh } from "../src/lib/dates.js";

const app = makeApp({ bookingLimit: 100_000 });
function next(dow: number, after = 7): string {
  let d = addDays(todayInRiyadh(), after);
  while (dayOfWeek(d) !== dow) d = addDays(d, 1);
  return d;
}
const SUN = next(0);
const MON = addDays(SUN, 1);
const THU = addDays(SUN, 4);

beforeEach(async () => {
  await resetDb();
});
afterAll(() => db.$disconnect());

type Agent = Awaited<ReturnType<typeof signedIn>>["agent"];
/** Two partial units, Sunday–Wednesday, fixed price. */
async function units(agent: Agent) {
  const tent = await amenityBySlug("tent");
  const restrooms = await amenityBySlug("restrooms");
  const majlis = await amenityBySlug("majlis");
  const a = await agent.post("/api/admin/resources").send({ slug: "tent-unit", name: "الخيمة", amenityIds: [tent.id, restrooms.id], price: 400, availableWeekdays: [0, 1, 2, 3] });
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  const b = await agent.post("/api/admin/resources").send({ slug: "majlis-unit", name: "المجلس", amenityIds: [majlis.id], price: 300, availableWeekdays: [0, 1, 2, 3] });
  return { tent: a.body, majlis: b.body };
}
let n = 0;
const book = (resourceIds: string[], startDate: string, nights = 1) =>
  request(app).post("/api/public/bookings").send({ resourceIds, startDate, nights, name: "ضيف تجربة الحجز الجزئي", nationalId: "1023456789", phone: `05710${String(++n).padStart(5, "0")}`, acceptTerms: true });

describe("partial booking units", () => {
  it("are created with a fixed daily price and their days", async () => {
    const { agent } = await signedIn(app);
    const { tent } = await units(agent);
    expect(tent.availableWeekdays).toEqual([0, 1, 2, 3]);
    const q = (await request(app).post("/api/public/quote").send({ resourceIds: [tent.id], startDate: SUN, nights: 2 })).body;
    expect(q).toMatchObject({ available: true, total: 800 });
    // Changing the price replaces it.
    await agent.patch(`/api/admin/resources/${tent.id}`).send({ price: 450 }).expect(200);
    expect((await request(app).post("/api/public/quote").send({ resourceIds: [tent.id], startDate: SUN, nights: 1 })).body.total).toBe(450);
  });

  it("only one partial booking a day: a second unit and the full rest house are refused, and the reverse", async () => {
    const { agent } = await signedIn(app);
    const { tent, majlis } = await units(agent);
    expect((await book([tent.id], SUN)).status).toBe(201);
    expect((await book([majlis.id], SUN)).status).toBe(409);
    expect((await book([(await fullResource()).id], SUN)).status).toBe(409);
    // The full rest house booked first blocks every unit.
    expect((await book([(await fullResource()).id], MON)).status).toBe(201);
    expect((await book([majlis.id], MON)).status).toBe(409);
    // Two units together are never one booking.
    expect((await book([tent.id, majlis.id], addDays(SUN, 7))).status).toBe(400);
  });

  it("is closed outside the unit's days (Thursday–Saturday), on the site and by hand", async () => {
    const { agent } = await signedIn(app);
    const { tent } = await units(agent);
    const r = await book([tent.id], THU);
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("يوم الخميس للحجز الكامل");
    const manual = await agent.post("/api/admin/bookings").send({ resourceIds: [tent.id], startDate: THU, nights: 1, name: "ضيف يدوي", phone: "0572000002", channel: "MANUAL" });
    expect(manual.status).toBe(400);
    // A stay from Wednesday into Thursday too.
    expect((await book([tent.id], addDays(THU, -1), 2)).status).toBe(400);
    expect((await book([(await fullResource()).id], THU)).status).toBe(201);
  });

  it("is closed during a season or special price of the full rest house", async () => {
    const { agent } = await signedIn(app);
    const { tent } = await units(agent);
    const full = await fullResource();
    await db.pricingRule.create({ data: { resourceId: full.id, kind: "SEASON", label: "إجازة", startDate: fromIsoDate(SUN), endDate: fromIsoDate(addDays(SUN, 2)), price: 1500 } });
    const r = await book([tent.id], MON);
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("ضمن موسم");
    const options = (await request(app).get(`/api/public/options?startDate=${MON}&nights=1`)).body.options;
    expect(options.find((o: { id: string }) => o.id === tent.id)).toMatchObject({ available: false, reason: expect.stringContaining("للحجز الكامل فقط") });
    // After the season, the unit is bookable again on its days.
    expect((await book([tent.id], addDays(SUN, 7))).status).toBe(201);
  });
});

describe("owner bookings on past days", () => {
  it("the owner can record a booking on days already passed; guests on the site cannot", async () => {
    const { agent } = await signedIn(app);
    const full = await fullResource();
    const past = addDays(todayInRiyadh(), -3);
    const r = await agent.post("/api/admin/bookings").send({ resourceIds: [full.id], startDate: past, nights: 1, name: "ضيف وصل قبل التسجيل", phone: "0574000001", channel: "MANUAL", initialPayment: { amount: 500, method: "CASH" } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.status).toBe("CONFIRMED"); // the deposit confirms it, no door code for a stay that is over
    expect((await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: past, nights: 1, name: "ضيف موقع تجريبي", nationalId: "1023456789", phone: "0574000002", acceptTerms: true })).status).toBe(400);
  });
});
