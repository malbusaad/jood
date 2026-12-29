import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { buildIcs, exportTokenMatches, ourBookedDays } from "../services/calendarSync.js";

/**
 * Our booked days as an iCal link for other booking sites (ربط التقويم): /api/calendar/<token>.ics.
 * The token is private (from the admin page); a wrong one gets 404. Only dates, no guest data.
 */
export function calendarExportRouter(db: PrismaClient) {
  const router = Router();
  router.get("/:file", async (req, res) => {
    const m = String(req.params.file).match(/^([a-f0-9]{32,64})\.ics$/);
    if (!m || !(await exportTokenMatches(db, m[1]!))) return void res.status(404).json({ error: "غير موجود" });
    res.set("Content-Type", "text/calendar; charset=utf-8");
    res.set("Content-Disposition", 'inline; filename="jood-rest.ics"');
    res.set("Cache-Control", "no-store");
    res.set("X-Robots-Tag", "noindex");
    res.send(buildIcs(await ourBookedDays(db)));
  });
  return router;
}
