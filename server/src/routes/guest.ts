import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { HttpError, parse } from "../lib/http.js";
import { hashToken } from "../lib/tokens.js";
import { todayInRiyadh, toIsoDate } from "../lib/dates.js";
import { getSettings } from "../settings/registry.js";
import { currentDoorCode } from "../services/doorCodes.js";
import { paymentSummary } from "../services/payments.js";
import type { SecretBox } from "../lib/secretBox.js";

const tokenParam = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/) });

/**
 * Guest portal API. The only credential is the private link's random token; nothing here is
 * reachable by booking reference, guest name or phone.
 */
export function guestRouter(db: PrismaClient, opts: { secretBox: SecretBox }) {
  const router = Router();

  router.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 120,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "عدد كبير من الطلبات، حاول لاحقًا" },
    }),
  );
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/:token", async (req, res) => {
    const parsed = tokenParam.safeParse(req.params);
    if (!parsed.success) throw new HttpError(404, "الرابط غير صحيح");
    const access = await db.guestAccessToken.findUnique({
      where: { tokenHash: hashToken(parsed.data.token) },
      include: {
        booking: {
          include: {
            payments: { select: { purpose: true, kind: true, status: true, amount: true } },
            guest: { select: { name: true } },
            items: { select: { resource: { select: { id: true, name: true, nameEn: true, kind: true } } } },
          },
        },
      },
    });
    if (!access) throw new HttpError(404, "الرابط غير صحيح");
    const b = access.booking;
    if (access.revokedAt || access.expiresAt <= new Date() || !["CONFIRMED", "COMPLETED"].includes(b.status)) {
      throw new HttpError(410, "انتهت صلاحية هذا الرابط. تواصل معنا إذا احتجت المساعدة.");
    }
    await db.guestAccessToken.update({ where: { id: access.id }, data: { lastUsedAt: new Date() } });

    const s = await getSettings(db, ["general", "stay", "houseRules", "contact", "guestPortal", "bookingPolicy", "contentEn"]);
    const start = toIsoDate(b.startDate);
    // Entry codes are released only when the whole booking amount and the deposit are verified.
    const pay = paymentSummary(b, { checkIn: s.stay.checkIn, balanceDueHours: s.bookingPolicy.balanceDueHours });
    const timeOk = s.guestPortal.showCodesFrom === "IMMEDIATELY" || todayInRiyadh() >= start;
    const showCodes = timeOk && pay.fullySettled;
    // A booking's own TTLock code takes the place of the fixed entry code.
    const doorCode = showCodes ? await currentDoorCode(db, opts.secretBox, b.id) : null;

    res.json({
      siteName: s.general.name,
      guestName: b.guest.name,
      reference: b.reference,
      startDate: start,
      endDate: toIsoDate(b.endDate),
      checkIn: s.stay.checkIn,
      checkOut: s.stay.checkOut,
      items: [...new Map(b.items.map((i) => [i.resource.id, i.resource.name])).values()],
      houseRules: s.houseRules,
      departureInstructions: s.guestPortal.departureInstructions,
      // The portal opens in the guest's language; both are sent so the guest can switch.
      language: b.guestLanguage === "EN" ? "en" : "ar",
      en: {
        siteName: s.contentEn.general.name,
        items: [...new Map(b.items.map((i) => [i.resource.id, i.resource.nameEn ?? (i.resource.kind === "FULL" ? "Entire rest house" : i.resource.name)])).values()],
        houseRules: s.contentEn.houseRules.length ? s.contentEn.houseRules : s.houseRules,
        departureInstructions: s.guestPortal.departureInstructionsEn.length ? s.guestPortal.departureInstructionsEn : s.guestPortal.departureInstructions,
        location: s.contentEn.general.location,
      },
      contact: s.contact,
      location: s.general.location,
      codes: showCodes
        ? { entryCode: doorCode ?? s.guestPortal.entryCode, wifiName: s.guestPortal.wifiName, wifiPassword: s.guestPortal.wifiPassword }
        : null,
      codesAvailableOn: timeOk ? null : start,
      // When money is still owed, the guest sees what is left instead of the codes.
      paymentPending: pay.fullySettled
        ? null
        : { bookingRemaining: Number(pay.bookingRemaining), depositRemaining: Number(pay.depositRemaining), dueBy: pay.balanceDueAt },
      expiresAt: access.expiresAt,
    });
  });

  return router;
}
