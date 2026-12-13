import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { amenityBySlug, db, fullResource, makeApp, resetDb, signedIn } from "./helpers.js";
import { addDays, dayOfWeek, todayInRiyadh } from "../src/lib/dates.js";

const app = makeApp({ bookingLimit: 100_000 });
function next(dow: number): string {
  let d = addDays(todayInRiyadh(), 7);
  while (dayOfWeek(d) !== dow) d = addDays(d, 1);
  return d;
}
const SUN = next(0);
const THU = next(4);

beforeEach(async () => {
  await resetDb();
});
afterAll(() => db.$disconnect());

type Agent = Awaited<ReturnType<typeof signedIn>>["agent"];
async function parts(agent: Agent) {
  const majlis = await amenityBySlug("majlis");
  const restrooms = await amenityBySlug("restrooms");
  // «المجلس الداخلي وملحقاته» and «الاستراحة كاملة ما عدا المجلس الداخلي»
  const inner = (await agent.post("/api/admin/resources").send({ slug: "inner-majlis", name: "المجلس الداخلي", amenityIds: [majlis.id, restrooms.id] })).body;
  const rest = await agent.post("/api/admin/resources").send({ slug: "without-majlis", name: "الاستراحة بدون المجلس الداخلي", amenityIds: [majlis.id, restrooms.id], allExcept: true });
  expect(rest.status, JSON.stringify(rest.body)).toBe(201);
  for (const r of [inner, rest.body]) await db.pricingRule.create({ data: { resourceId: r.id, kind: "WEEKDAY", price: 500 } });
  return { inner, rest: rest.body, majlis, restrooms };
}
const book = (resourceIds: string[], startDate: string, phone: string) =>
  request(app).post("/api/public/bookings").send({ resourceIds, startDate, nights: 1, name: "ضيف تجربة الأجزاء", nationalId: "1023456789", phone, acceptTerms: true });

describe("«الاستراحة كاملة ما عدا…» part", () => {
  it("includes every amenity but the excluded ones, and amenities added later join it", async () => {
    const { agent } = await signedIn(app);
    const { rest, majlis, restrooms } = await parts(agent);
    const total = await db.amenity.count();
    const links = await db.resourceAmenity.findMany({ where: { resourceId: rest.id } });
    expect(links).toHaveLength(total - 2);
    expect(links.map((l) => l.amenityId)).not.toContain(majlis.id);
    expect(links.map((l) => l.amenityId)).not.toContain(restrooms.id);
    expect(rest.allExcept).toBe(true);
    // A new amenity joins the full rest house and the «ما عدا» part.
    const a = await agent.post("/api/admin/amenities").send({ slug: "new-court", name: "ملعب جديد", icon: "football" });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(await db.resourceAmenity.count({ where: { amenityId: a.body.id, resourceId: { in: [rest.id, (await fullResource()).id] } } })).toBe(2);
    // Excluding everything is refused.
    const all = (await db.amenity.findMany()).map((x) => x.id);
    expect((await agent.post("/api/admin/resources").send({ slug: "nothing", name: "لا شيء", amenityIds: all, allExcept: true })).status).toBe(400);
  });

  it("can be booked with the inner majlis by different guests, never with the full rest house", async () => {
    const { agent } = await signedIn(app);
    const { inner, rest } = await parts(agent);
    expect((await book([rest.id], SUN, "0571000001")).status).toBe(201);
    expect((await book([inner.id], SUN, "0571000002")).status).toBe(201);
    expect((await book([(await fullResource()).id], SUN, "0571000003")).status).toBe(409);
  });
});

describe("days for the full rest house only (no parts)", () => {
  async function fullOnly(days: number[]) {
    await db.siteSetting.upsert({
      where: { key: "bookingPolicy" },
      create: { key: "bookingPolicy", value: { unpaidExpiryHours: 15, securityDeposit: 500, maxAdvanceDays: 365, maxNights: 7, fullOnlyWeekdays: days } },
      update: { value: { unpaidExpiryHours: 15, securityDeposit: 500, maxAdvanceDays: 365, maxNights: 7, fullOnlyWeekdays: days } },
    });
  }

  it("refuses parts on Thursday–Saturday (website and manual), allows them on other days, and the full rest house always", async () => {
    const { agent } = await signedIn(app);
    const { rest } = await parts(agent);
    await fullOnly([4, 5, 6]);
    const r = await book([rest.id], THU, "0572000001");
    expect(r.status).toBe(400);
    expect(r.body.error).toContain("الخميس للحجز الكامل فقط");
    const manual = await agent.post("/api/admin/bookings").send({ resourceIds: [rest.id], startDate: THU, nights: 1, name: "ضيف يدوي", phone: "0572000002", channel: "MANUAL" });
    expect(manual.status).toBe(400);
    // A stay starting Wednesday that runs into Thursday is refused too.
    const q = await request(app).post("/api/public/quote").send({ resourceIds: [rest.id], startDate: addDays(THU, -1), nights: 2 });
    expect(q.body.available === false || q.status === 400).toBe(true);
    expect(JSON.stringify(q.body)).toContain("الخميس للحجز الكامل فقط");
    expect((await book([rest.id], SUN, "0572000003")).status).toBe(201);
    expect((await book([(await fullResource()).id], THU, "0572000004")).status).toBe(201);
    // The booking page explains why the part is not available that day.
    const options = (await request(app).get(`/api/public/options?startDate=${addDays(THU, 7)}&nights=1`)).body.options;
    expect(options.find((o: { id: string }) => o.id === rest.id)).toMatchObject({ available: false, reason: expect.stringContaining("للحجز الكامل فقط") });
  });

  it("is off by default", async () => {
    const { agent } = await signedIn(app);
    const { rest } = await parts(agent);
    expect((await book([rest.id], THU, "0573000001")).status).toBe(201);
  });
});
