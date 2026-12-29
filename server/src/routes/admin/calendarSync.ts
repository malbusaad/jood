import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { HttpError, parse } from "../../lib/http.js";
import { audit } from "../../lib/audit.js";
import { fromIsoDate, toIsoDate, todayInRiyadh } from "../../lib/dates.js";
import type { WhatsAppSender } from "../../services/notifications.js";
import { exportToken, exportUrl, feedUrlProblem, rotateExportToken, syncFeed, type FeedFetcher } from "../../services/calendarSync.js";

const feedUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => feedUrlProblem(v) === null, { message: "الرابط غير صحيح — الصق رابط التقويم الذي ينتهي بـ ‎.ics" });
const feedName = z.string().trim().min(1, "اكتب اسمًا للتقويم").max(80);

/** «ربط التقويم» (owner only): our export link and the other sites' calendars we read. */
export function calendarSyncRouter(db: PrismaClient, opts: { publicBaseUrl: string; fetcher: FeedFetcher; whatsapp: WhatsAppSender | null }) {
  const router = Router();

  async function state() {
    const today = fromIsoDate(todayInRiyadh());
    const feeds = await db.calendarFeed.findMany({
      orderBy: { createdAt: "asc" },
      include: { blocks: { where: { date: { gte: today } }, select: { date: true }, orderBy: { date: "asc" } } },
    });
    return {
      exportUrl: exportUrl(opts.publicBaseUrl, await exportToken(db)),
      feeds: feeds.map((f) => ({
        id: f.id,
        name: f.name,
        url: f.url,
        active: f.active,
        lastSyncAt: f.lastSyncAt,
        lastTryAt: f.lastTryAt,
        lastError: f.lastError,
        /** Upcoming days booked there (closed on our site while the calendar is on). */
        upcoming: f.blocks.map((b) => toIsoDate(b.date)),
      })),
    };
  }

  router.get("/", async (_req, res) => {
    res.json(await state());
  });

  router.post("/feeds", async (req, res) => {
    const body = parse(z.object({ name: feedName, url: feedUrl }), req.body);
    if ((await db.calendarFeed.count()) >= 10) throw new HttpError(400, "الحد الأقصى 10 تقاويم");
    const feed = await db.calendarFeed.create({ data: body });
    await audit(db, req, { action: "calendarFeed.create", entityType: "calendarFeed", entityId: feed.id, details: { name: body.name } });
    const result = await syncFeed(db, feed.id, opts.fetcher, opts.whatsapp);
    res.status(201).json({ ...(await state()), result });
  });

  router.patch("/feeds/:id", async (req, res) => {
    const id = parse(z.uuid(), req.params.id);
    const body = parse(z.object({ name: feedName.optional(), url: feedUrl.optional(), active: z.boolean().optional() }), req.body);
    const existing = await db.calendarFeed.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "التقويم غير موجود");
    await db.calendarFeed.update({ where: { id }, data: body });
    await audit(db, req, { action: "calendarFeed.update", entityType: "calendarFeed", entityId: id, details: { name: body.name, active: body.active, urlChanged: body.url !== undefined } });
    // A new link is read at once (its days replace the old link's).
    const result = body.url !== undefined && body.url !== existing.url ? await syncFeed(db, id, opts.fetcher, opts.whatsapp) : undefined;
    res.json({ ...(await state()), result });
  });

  router.delete("/feeds/:id", async (req, res) => {
    const id = parse(z.uuid(), req.params.id);
    const existing = await db.calendarFeed.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "التقويم غير موجود");
    await db.calendarFeed.delete({ where: { id } });
    await audit(db, req, { action: "calendarFeed.delete", entityType: "calendarFeed", entityId: id, details: { name: existing.name } });
    res.json(await state());
  });

  router.post("/feeds/:id/sync", async (req, res) => {
    const id = parse(z.uuid(), req.params.id);
    if (!(await db.calendarFeed.findUnique({ where: { id } }))) throw new HttpError(404, "التقويم غير موجود");
    const result = await syncFeed(db, id, opts.fetcher, opts.whatsapp);
    res.json({ ...(await state()), result });
  });

  /** A new export link; the old one stops working (the other site must be given the new one). */
  router.post("/export/rotate", async (req, res) => {
    await rotateExportToken(db);
    await audit(db, req, { action: "calendarExport.rotate", entityType: "setting", entityId: "calendarExportToken" });
    res.json(await state());
  });

  return router;
}
