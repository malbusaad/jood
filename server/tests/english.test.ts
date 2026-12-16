import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { db, fullResource, makeApp, resetDb, signedIn } from "./helpers.js";
import { addDays, dayOfWeek, todayInRiyadh } from "../src/lib/dates.js";
import { errorToEnglish } from "../src/lib/errorsEn.js";

const app = makeApp({ publicBaseUrl: "https://jood.example" });

function nextSunday(): string {
  let d = addDays(todayInRiyadh(), 7);
  while (dayOfWeek(d) !== 0) d = addDays(d, 1);
  return d;
}

beforeEach(() => resetDb());
afterAll(() => db.$disconnect());

const guest = { name: "John Michael Smith", nationalId: "2023456789", phone: "0500000002", acceptTerms: true };

describe("English for guests", () => {
  it("stores the language the guest booked in", async () => {
    const full = await fullResource();
    const r = await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: nextSunday(), nights: 1, ...guest, language: "en" });
    expect(r.status).toBe(201);
    const b = await db.booking.findUniqueOrThrow({ where: { reference: r.body.reference } });
    expect(b.guestLanguage).toBe("EN");
    // Arabic stays the default.
    const r2 = await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: addDays(nextSunday(), 1), nights: 1, ...guest, phone: "0500000003" });
    expect((await db.booking.findUniqueOrThrow({ where: { reference: r2.body.reference } })).guestLanguage).toBe("AR");
  });

  it("answers the English site in English and the owner in Arabic", async () => {
    const full = await fullResource();
    const bad = { resourceIds: [full.id], startDate: nextSunday(), nights: 1, ...guest, name: "John" };
    const en = await request(app).post("/api/public/bookings").set("X-Lang", "en").send(bad);
    expect(en.status).toBe(400);
    expect(en.body.error).toBe("Some of the details entered are not valid");
    expect(en.body.details.some((d: { message: string }) => d.message.startsWith("Please write your full name"))).toBe(true);
    const ar = await request(app).post("/api/public/bookings").send(bad);
    expect(ar.body.error).toBe("البيانات المدخلة غير صحيحة");
    // A reason in a quote.
    const past = await request(app).post("/api/public/quote").set("X-Lang", "en").send({ resourceIds: [full.id], startDate: addDays(todayInRiyadh(), -3), nights: 1 });
    expect(past.body).toMatchObject({ available: false, reason: "Dates in the past cannot be booked" });
  });

  it("translates messages with numbers and leaves unknown ones as they are", () => {
    expect(errorToEnglish("عدد الأيام من 1 إلى 7")).toBe("You can book from 1 to 7 days");
    expect(errorToEnglish("يمكن الحجز حتى 180 يومًا مقدمًا")).toBe("Bookings can be made up to 180 days in advance");
    expect(errorToEnglish("رسالة غير معروفة")).toBe("رسالة غير معروفة");
  });

  it("lets the owner set and change the guest language", async () => {
    const { agent } = await signedIn(app);
    const full = await fullResource();
    const r = await agent.post("/api/admin/bookings").send({ resourceIds: [full.id], startDate: nextSunday(), nights: 1, name: "Jane Doe", phone: "0500000004", channel: "MANUAL", guestLanguage: "EN" });
    expect(r.status).toBe(201);
    expect((await agent.get(`/api/admin/bookings/${r.body.id}`)).body.guestLanguage).toBe("EN");
    await agent.post(`/api/admin/bookings/${r.body.id}/edit`).send({ guestLanguage: "AR" }).expect(200);
    expect((await db.booking.findUniqueOrThrow({ where: { id: r.body.id } })).guestLanguage).toBe("AR");
  });

  it("gives the guest portal its language and the English texts", async () => {
    const { agent } = await signedIn(app);
    const full = await fullResource();
    const r = await request(app).post("/api/public/bookings").send({ resourceIds: [full.id], startDate: nextSunday(), nights: 1, ...guest, language: "en" });
    const b = await db.booking.findUniqueOrThrow({ where: { reference: r.body.reference } });
    await agent.post(`/api/admin/bookings/${b.id}/payments`).send({ method: "BANK_TRANSFER", amount: Number(b.totalAmount) }).expect(201);
    await agent.post(`/api/admin/bookings/${b.id}/payments`).send({ method: "BANK_TRANSFER", purpose: "SECURITY_DEPOSIT", amount: Number(b.depositAmount) }).expect(201);
    await agent.post(`/api/admin/bookings/${b.id}/status`).send({ status: "CONFIRMED" }).expect(200);
    const link = await agent.post(`/api/admin/bookings/${b.id}/guest-link`).send({});
    const token = link.body.url.split("/g/")[1];
    const p = await request(app).get(`/api/guest/${token}`);
    expect(p.status).toBe(200);
    expect(p.body.language).toBe("en");
    expect(p.body.en.siteName).toBe("Al Jood Rest House");
    expect(p.body.en.items).toEqual(["Entire rest house"]);
    expect(p.body.en.houseRules[0]).toMatch(/^[A-Z]/);
    expect(p.body.en.location.city).toBe("Al Khobar");
    // The Arabic version is still there for the toggle.
    expect(p.body.items).toEqual([full.name]);
    // An English visitor gets English errors from the portal too.
    const bad = await request(app).get("/api/guest/not-a-real-token-but-long-enough-to-check-123456").set("X-Lang", "en");
    expect(bad.body.error).toBe("This link is not valid");
  });

  it("lets the owner edit the English content and amenity names", async () => {
    const { agent } = await signedIn(app);
    const site = (await request(app).get("/api/public/site")).body;
    const contentEn = { ...site.contentEn, general: { ...site.contentEn.general, welcome: "Welcome home" } };
    await agent.put("/api/admin/settings/contentEn").send(contentEn).expect(200);
    expect((await request(app).get("/api/public/site")).body.contentEn.general.welcome).toBe("Welcome home");
    const a = await db.amenity.findFirstOrThrow({ where: { slug: "majlis" } });
    await agent.patch(`/api/admin/amenities/${a.id}`).send({ nameEn: "Grand majlis" }).expect(200);
    const after = (await request(app).get("/api/public/site")).body.amenities.find((x: { slug: string }) => x.slug === "majlis");
    expect(after.nameEn).toBe("Grand majlis");
  });

  it("keeps a custom English contract when only the Arabic one is saved", async () => {
    const { agent } = await signedIn(app);
    await agent.put("/api/admin/settings/contract").send({ template: "# عقد\n## البند الأول\nنص", templateEn: "# Contract\n## Clause 1\nText" }).expect(200);
    const s = (await agent.get("/api/admin/settings")).body.contract;
    expect(s.templateEn).toBe("# Contract\n## Clause 1\nText");
  });
});
