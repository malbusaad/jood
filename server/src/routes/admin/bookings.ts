import { Router } from "express";
import { externallyBlocked } from "../../services/calendarSync.js";
import { z } from "zod";
import { Prisma, type BookingStatus, type PrismaClient } from "@prisma/client";
import { HttpError, parse, uuidParam } from "../../lib/http.js";
import { audit } from "../../lib/audit.js";
import { addDays, eachDate, fromIsoDate, isoDate, todayInRiyadh, toIsoDate } from "../../lib/dates.js";
import { rescheduleTimed } from "../../services/waAutomation.js";
import { nationalIdSchema, phoneSchema } from "../../settings/registry.js";
import {
  STATUS_LABELS,
  TRANSITIONS,
  acceptPendingPayment,
  acceptedPaid,
  changeStatus,
  confirmWithDeposit,
  createBooking,
  editBooking,
  evaluateSelection,
  expireStaleBookings,
  recordRefund,
  recordVerifiedPayment,
  rejectPayment,
} from "../../services/bookings.js";
import { buildContract } from "../../services/contract.js";
import { issueGuestLink, revokeGuestLinks } from "../../services/guestAccess.js";
import { currentDoorCode, doorCodeSchedule, issueDoorCode, revokeDoorCodes } from "../../services/doorCodes.js";
import { notifyOwner } from "../../services/notifications.js";
import type { LockClient } from "../../services/ttlock.js";
import type { SecretBox } from "../../lib/secretBox.js";
import { getSetting, getSettings } from "../../settings/registry.js";
import { paymentSummary } from "../../services/payments.js";
import { requireRole } from "../../auth/session.js";
import type { WhatsAppSender } from "../../services/notifications.js";

const statuses = ["NEW", "AWAITING_PAYMENT", "AWAITING_VERIFICATION", "CONFIRMED", "CANCELLED", "REJECTED", "EXPIRED", "COMPLETED"] as const;

const listQuery = z.object({
  status: z
    .union([z.enum(statuses), z.array(z.enum(statuses))])
    .optional()
    .transform((v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v])),
  from: isoDate.optional(),
  to: isoDate.optional(),
  q: z.string().trim().max(100).optional(),
  channel: z.enum(["WEBSITE", "GATHERN", "MANUAL"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

/** A guest as the admin sees it: the encrypted ID is replaced by the clear number (full) or its last 4 digits (lists). */
function presentGuest<G extends { nationalIdEnc: string | null; nationalIdLast4: string | null }>(g: G, box: SecretBox | null) {
  const { nationalIdEnc, nationalIdLast4, ...rest } = g;
  return {
    ...rest,
    nationalId: box && nationalIdEnc ? box.open(nationalIdEnc) : null,
    nationalIdMasked: nationalIdLast4 ? `••••••${nationalIdLast4}` : null,
  };
}

function net(groups: { kind: string; _sum: { amount: Prisma.Decimal | null } }[]) {
  const of = (k: string) => Number(groups.find((g) => g.kind === k)?._sum.amount ?? 0);
  return of("PAYMENT") - of("REFUND");
}

/** Phone search that matches both local (05…) and international (9665…) forms. */
function phoneFragment(q: string): string | null {
  const digits = q.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 3 ? digits : null;
}

const listInclude = {
  guest: { select: { id: true, name: true, phone: true } },
  items: { select: { resource: { select: { id: true, name: true, kind: true } } }, distinct: ["resourceId"] },
  payments: { select: { amount: true, status: true, purpose: true, kind: true } },
  _count: { select: { items: true } },
} satisfies Prisma.BookingInclude;

function summarize<T extends { payments: { amount: Prisma.Decimal; status: string; purpose: string; kind: string }[]; items: { resource: { name: string } }[]; _count: { items: number } }>(b: T) {
  const { payments, items, _count, ...rest } = b;
  return {
    ...rest,
    resources: items.map((i) => i.resource),
    // Booked days (one item per resource per day); separate days are not counted from the date span.
    days: items.length ? Math.round(_count.items / items.length) : 0,
    paid: acceptedPaid(payments).toFixed(2),
    pendingPayments: payments.filter((p) => p.status === "PENDING").length,
  };
}

export function bookingsRouter(
  db: PrismaClient,
  opts: { whatsapp: WhatsAppSender | null; publicBaseUrl: string; lock: LockClient | null; secretBox: SecretBox },
) {
  const router = Router();

  router.get("/", async (req, res) => {
    const { status, from, to, q, channel, page } = parse(listQuery, req.query);
    await expireStaleBookings(db);
    const where: Prisma.BookingWhereInput = {
      ...(status ? { status: { in: status } } : {}),
      ...(channel ? { channel } : {}),
      // Overlap with [from, to]
      ...(from ? { endDate: { gt: fromIsoDate(from) } } : {}),
      ...(to ? { startDate: { lte: fromIsoDate(to) } } : {}),
      ...(q
        ? {
            OR: [
              { reference: { contains: q, mode: "insensitive" } },
              { guest: { name: { contains: q, mode: "insensitive" } } },
              ...(phoneFragment(q) ? [{ guest: { phone: { contains: phoneFragment(q)! } } }] : []),
            ],
          }
        : {}),
    };
    const pageSize = 30;
    const [items, total] = await Promise.all([
      db.booking.findMany({ where, include: listInclude, orderBy: [{ createdAt: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
      db.booking.count({ where }),
    ]);
    res.json({ items: items.map(summarize), total, page, pageSize });
  });

  router.get("/:id", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const b = await db.booking.findUnique({
      where: { id },
      include: {
        guest: true,
        items: { include: { resource: { select: { id: true, name: true, nameEn: true, kind: true } } }, orderBy: { date: "asc" } },
        payments: { include: { verifiedBy: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
        confirmedBy: { select: { name: true } },
        // Never the token itself — only its status.
        accessTokens: { select: { id: true, createdAt: true, expiresAt: true, revokedAt: true, lastUsedAt: true }, orderBy: { createdAt: "desc" } },
        doorCodes: { select: { id: true, status: true, startsAt: true, endsAt: true, error: true, createdAt: true, deletedAt: true }, orderBy: { createdAt: "desc" } },
      },
    });
    if (!b) throw new HttpError(404, "الحجز غير موجود");
    const s = await getSettings(db, ["bookingPolicy", "stay"]);
    const payment = paymentSummary(b, { checkIn: s.stay.checkIn, balanceDueHours: s.bookingPolicy.balanceDueHours });
    const history = await db.auditLog.findMany({
      where: { entityType: "booking", entityId: id },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { name: true } } },
    });
    res.json({
      ...b,
      guest: presentGuest(b.guest, opts.secretBox),
      // The clear-text door code is shown to the owner only.
      doorCode: req.user!.role === "OWNER" ? await currentDoorCode(db, opts.secretBox, b.id) : null,
      // Each upcoming booked day's window and code (separate days may each have their own).
      doorCodeSchedule: req.user!.role === "OWNER" ? await doorCodeSchedule(db, opts.secretBox, b.id) : [],
      lockConfigured: Boolean(opts.lock),
      paid: payment.bookingPaid,
      payment,
      allowedTransitions: TRANSITIONS[b.status],
      statusLabel: STATUS_LABELS[b.status],
      history,
    });
  });

  /** Manual booking by the admin — e.g. a Gathern booking or one agreed by phone. Same conflict rules. */
  router.post("/", async (req, res) => {
    const input = parse(
      z.object({
        resourceIds: z.array(z.uuid()).min(1).max(20),
        startDate: isoDate,
        nights: z.number().int().min(1).max(30),
        /** Separate days (e.g. Thursday and Saturday) in one booking; replaces startDate + nights when given. */
        dates: z.array(isoDate).min(1).max(30).nullable().optional(),
        // A returning customer chosen from the suggestions: name and phone come from their record.
        guestId: z.uuid().nullable().optional(),
        name: z.string().trim().min(2).max(120).optional(),
        phone: phoneSchema.nullable().optional(),
        // Optional for bookings recorded by the owner (e.g. from Gathern), required on the website.
        nationalId: nationalIdSchema.nullable().optional(),
        email: z.email().max(254).nullable().optional(),
        guestCount: z.number().int().min(1).max(500).nullable().optional(),
        adminNotes: z.string().trim().max(2000).nullable().optional(),
        channel: z.enum(["GATHERN", "MANUAL"]),
        guestLanguage: z.enum(["AR", "EN"]).optional(),
        paymentPlan: z.enum(["FULL", "DEPOSIT"]).optional(),
        depositTiming: z.enum(["WITH_FIRST_PAYMENT", "BEFORE_CHECKIN"]).optional(),
        /** e.g. 0 when no security deposit is taken for a Gathern booking */
        securityDeposit: z.number().min(0).max(100_000).multipleOf(0.01).nullable().optional(),
        /** The price agreed with the guest: a fixed amount, a percentage, or the final price. */
        manualDiscount: z
          .object({ type: z.enum(["FIXED", "PERCENT", "FINAL_PRICE"]), value: z.number().min(0).max(1_000_000).multipleOf(0.01) })
          .nullable()
          .optional(),
        /** Money already received when recording the booking (verified by the owner). */
        initialPayment: z
          .object({ amount: z.number().positive().max(1_000_000).multipleOf(0.01), method: z.enum(["BANK_TRANSFER", "GATHERN", "CASH"]) })
          .nullable()
          .optional(),
      }).refine((v) => v.guestId || (v.name && v.phone), { message: "اختر عميلًا سابقًا أو أدخل الاسم ورقم الجوال", path: ["name"] }),
      req.body,
    );
    const { booking } = await createBooking(
      db,
      {
        resourceIds: input.resourceIds,
        startDate: input.startDate,
        nights: input.nights,
        dates: input.dates ?? null,
        guest: { name: input.name ?? "", phone: input.phone ?? null, email: input.email ?? null, nationalId: input.nationalId ?? null },
        guestId: input.guestId ?? null,
        guestCount: input.guestCount ?? null,
        adminNotes: input.adminNotes ?? null,
        channel: input.channel,
        guestLanguage: input.guestLanguage,
        paymentPlan: input.paymentPlan,
        depositTiming: input.depositTiming,
        securityDeposit: input.securityDeposit ?? null,
        manualDiscount: input.manualDiscount ?? null,
        initialPayment: input.initialPayment ?? null,
      },
      { req, whatsapp: opts.whatsapp, secretBox: opts.secretBox },
    );
    // A deposit received when recording the booking confirms it straight away.
    if (input.initialPayment) {
      const confirmed = await confirmWithDeposit(db, req, booking.id, null);
      await afterStatus(req, booking.id, "CONFIRMED", confirmed.reference);
      return void res.status(201).json(confirmed);
    }
    res.status(201).json(booking);
  });

  router.post("/quote", async (req, res) => {
    const sel = parse(
      z.object({
        resourceIds: z.array(z.uuid()).min(1).max(20),
        startDate: isoDate,
        nights: z.number().int().min(1).max(30),
        dates: z.array(isoDate).min(1).max(30).nullable().optional(),
        /** Quoting a change to this booking: its own days are not counted as taken. */
        bookingId: z.uuid().optional(),
      }),
      req.body,
    );
    try {
      let editing: { bookingId: string; keepDates: string[] } | undefined;
      if (sel.bookingId) {
        const items = await db.bookingItem.findMany({ where: { bookingId: sel.bookingId }, select: { date: true } });
        editing = { bookingId: sel.bookingId, keepDates: items.map((i) => toIsoDate(i.date)) };
      }
      const ev = await evaluateSelection(db, sel, { channel: "MANUAL", editing });
      // Days booked on another site: allowed for the owner (often the same booking), shown as a warning.
      const external = [...(await externallyBlocked(db, ev.dates)).entries()].sort().map(([date, names]) => ({ date, names }));
      res.json({ available: true, lines: ev.quote.lines, total: Number(ev.quote.total), deposit: ev.deposit, external });
    } catch (err) {
      if (err instanceof HttpError && err.status < 500) return void res.json({ available: false, reason: err.message });
      throw err;
    }
  });

  /** Door code follows the booking: created on confirmation, deleted on cancellation/rejection. */
  async function afterStatus(req: import("express").Request, id: string, status: string, reference: string) {
    // Lock problems never undo the status change; the owner is told and can retry from the booking page.
    const lockSettings = await getSetting(db, "doorLock");
    if (!opts.lock || !lockSettings.enabled) return;
    if (status === "CONFIRMED") {
      // A booking recorded after its stay ended needs no door code (and no failure alert).
      const b = await db.booking.findUnique({ where: { id }, select: { endDate: true } });
      if (b && toIsoDate(b.endDate) < todayInRiyadh()) return;
      await issueDoorCode(db, opts.lock, opts.secretBox, id, req).catch((err) =>
        notifyOwner(db, { type: "SYSTEM", title: `تعذر إنشاء رقم الباب ${reference}`, body: err instanceof Error ? err.message : "خطأ", bookingId: id }, null),
      );
    } else if (status === "CANCELLED" || status === "REJECTED") {
      const failures = await revokeDoorCodes(db, opts.lock, id, req);
      if (failures > 0) {
        await notifyOwner(db, { type: "SYSTEM", title: `تعذر حذف رقم الباب ${reference}`, body: "احذفه من تطبيق TTLock أو أعد المحاولة من صفحة الحجز.", bookingId: id }, null);
      }
    }
  }

  /**
   * «استلمت المبلغ — أكّد الحجز» in one tap: records the verified amount still needed to confirm
   * (the up-front booking part, plus the security deposit when the guest chose to pay it with it)
   * and confirms. Only for money the owner has actually received.
   */
  /** «تسجيل العربون وتأكيد الحجز»: records the deposit received and confirms the booking. */
  router.post("/:id/deposit-confirm", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(
      // Without an amount: confirm with the booking money already recorded (e.g. a reported payment you accepted).
      z.object({ amount: z.number().positive().max(1_000_000).multipleOf(0.01).optional(), method: z.enum(["BANK_TRANSFER", "GATHERN", "CASH"]).default("BANK_TRANSFER") }),
      req.body,
    );
    const updated = await confirmWithDeposit(db, req, id, input.amount ? { amount: input.amount, method: input.method } : null);
    await afterStatus(req, id, "CONFIRMED", updated.reference);
    res.json(updated);
  });

  router.post("/:id/quick-confirm", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { method } = parse(z.object({ method: z.enum(["BANK_TRANSFER", "GATHERN", "CASH"]) }), req.body);
    const b = await db.booking.findUnique({ where: { id }, include: { payments: true } });
    if (!b) throw new HttpError(404, "الحجز غير موجود");
    if (!TRANSITIONS[b.status].includes("CONFIRMED")) throw new HttpError(409, `لا يمكن تأكيد حجز «${STATUS_LABELS[b.status]}»`);
    const sum = paymentSummary(b);
    const bookingPart = Number(sum.upfrontRemaining);
    const depositPart = !b.legacyPayment && b.depositTiming === "WITH_FIRST_PAYMENT" ? Number(sum.depositRemaining) : 0;
    if (bookingPart > 0) await recordVerifiedPayment(db, req, id, { method, purpose: "BOOKING", amount: bookingPart, note: "تسجيل سريع عند التأكيد" });
    if (depositPart > 0) await recordVerifiedPayment(db, req, id, { method, purpose: "SECURITY_DEPOSIT", amount: depositPart, note: "تسجيل سريع عند التأكيد" });
    const updated = await changeStatus(db, req, id, "CONFIRMED", null);
    await afterStatus(req, id, "CONFIRMED", updated.reference);
    res.json({ ...updated, recorded: { booking: bookingPart, deposit: depositPart } });
  });

  router.post("/:id/status", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { status, reason } = parse(
      z.object({ status: z.enum(statuses), reason: z.string().trim().max(500).nullable().optional() }),
      req.body,
    );
    const updated = await changeStatus(db, req, id, status as BookingStatus, reason ?? null);
    await afterStatus(req, id, status, updated.reference);
    res.json(updated);
  });

  router.post("/:id/door-code", requireRole("OWNER"), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const row = await issueDoorCode(db, opts.lock, opts.secretBox, id, req);
    res.status(201).json({ id: row.id, startsAt: row.startsAt, endsAt: row.endsAt, code: await currentDoorCode(db, opts.secretBox, id) });
  });

  router.delete("/:id/door-code", requireRole("OWNER"), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const failures = await revokeDoorCodes(db, opts.lock, id, req);
    if (failures > 0) throw new HttpError(502, "تعذر حذف رقم الباب من القفل. حاول مرة أخرى أو احذفه من تطبيق TTLock.");
    res.status(204).end();
  });

  router.patch("/:id", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(
      z.object({
        adminNotes: z.string().trim().max(2000).nullable(),
        guestCount: z.number().int().min(1).max(500).nullable(),
        contractSent: z.boolean(),
        contractAccepted: z.boolean(),
      }).partial(),
      req.body,
    );
    const { contractSent, contractAccepted, ...rest } = input;
    const data: Prisma.BookingUpdateInput = { ...rest };
    if (contractSent !== undefined) data.contractSentAt = contractSent ? new Date() : null;
    if (contractAccepted !== undefined) data.contractAcceptedAt = contractAccepted ? new Date() : null;
    const updated = await db.booking.update({ where: { id }, data });
    await audit(db, req, { action: "booking.update", entityType: "booking", entityId: id, details: input });
    res.json(updated);
  });

  /**
   * «حذف نهائي» of a closed booking (cancelled, rejected or expired) — owner only, typing the booking
   * number to confirm. Its days, payments, messages and links go with it (the days are already free).
   * A record of what was deleted stays in the audit log. The customer is removed too only when asked
   * and they have no other booking.
   */
  router.delete("/:id", requireRole("OWNER"), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(z.object({ reference: z.string().trim().max(20), deleteGuest: z.boolean().optional() }), req.body ?? {});
    const result = await db.$transaction(async (tx) => {
      const b = await tx.booking.findUnique({
        where: { id },
        include: { guest: { select: { id: true, name: true } }, payments: { select: { amount: true, status: true, kind: true, purpose: true } }, doorCodes: { where: { status: "ACTIVE" }, select: { id: true } } },
      });
      if (!b) throw new HttpError(404, "الحجز غير موجود");
      if (!["CANCELLED", "REJECTED", "EXPIRED"].includes(b.status)) throw new HttpError(409, "يُحذف نهائيًا الحجز الملغي أو المرفوض أو المنتهي فقط؛ ألغِ الحجز أولًا");
      if (input.reference.toUpperCase() !== b.reference) throw new HttpError(400, `اكتب رقم الحجز ${b.reference} للتأكيد`);
      if (b.doorCodes.length > 0) throw new HttpError(409, "للحجز رقم باب لم يُحذف من القفل بعد؛ احذفه من بطاقة رقم الباب أولًا");
      await audit(tx, req, {
        action: "booking.delete",
        entityType: "booking",
        entityId: id,
        details: {
          reference: b.reference,
          guest: b.guest.name,
          status: b.status,
          startDate: toIsoDate(b.startDate),
          total: b.totalAmount.toFixed(2),
          payments: b.payments.filter((p) => p.status === "ACCEPTED").map((p) => `${p.kind === "REFUND" ? "-" : ""}${p.amount.toFixed(2)} ${p.purpose}`),
        },
      });
      await tx.booking.delete({ where: { id } });
      let guestDeleted = false;
      if (input.deleteGuest && (await tx.booking.count({ where: { guestId: b.guest.id } })) === 0) {
        await tx.guest.delete({ where: { id: b.guest.id } });
        await audit(tx, req, { action: "guest.delete", entityType: "guest", entityId: b.guest.id, details: { name: b.guest.name } });
        guestDeleted = true;
      }
      return { reference: b.reference, guestDeleted };
    });
    res.json(result);
  });

  /** «تعديل الحجز»: days, booking type, price/discount and details of an active (even confirmed) booking. */
  router.post("/:id/edit", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(
      z.object({
        resourceIds: z.array(z.uuid()).min(1).max(20).optional(),
        dates: z.array(isoDate).min(1).max(30).optional(),
        manualDiscount: z
          .object({ type: z.enum(["FIXED", "PERCENT", "FINAL_PRICE"]), value: z.number().min(0).max(1_000_000).multipleOf(0.01) })
          .nullable()
          .optional(),
        securityDeposit: z.number().min(0).max(100_000).multipleOf(0.01).optional(),
        paymentPlan: z.enum(["FULL", "DEPOSIT"]).optional(),
        depositTiming: z.enum(["WITH_FIRST_PAYMENT", "BEFORE_CHECKIN"]).optional(),
        guestCount: z.number().int().min(1).max(500).nullable().optional(),
        adminNotes: z.string().trim().max(2000).nullable().optional(),
        guestLanguage: z.enum(["AR", "EN"]).optional(),
      }),
      req.body,
    );
    const r = await editBooking(db, req, id, input);
    if (r.stayChanged) {
      // Scheduled WhatsApp messages and the door code follow the new days.
      await rescheduleTimed(db);
      if (r.booking.status === "CONFIRMED") await afterStatus(req, id, "CONFIRMED", r.booking.reference);
    }
    res.json({ ...r.booking, overpaid: r.overpaid });
  });

  router.post("/:id/payments", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(
      z.object({
        method: z.enum(["BANK_TRANSFER", "GATHERN", "CASH"]),
        purpose: z.enum(["BOOKING", "SECURITY_DEPOSIT"]).default("BOOKING"),
        amount: z.number().positive().max(1_000_000).multipleOf(0.01),
        reportedAt: z.iso.datetime({ offset: true }).nullable().optional(),
        externalRef: z.string().trim().max(100).nullable().optional(),
        note: z.string().trim().max(500).nullable().optional(),
      }),
      req.body,
    );
    res.status(201).json(await recordVerifiedPayment(db, req, id, input));
  });

  /** Money returned to the guest. Recorded as a new entry; nothing is edited or deleted. Owner only. */
  router.post("/:id/refunds", requireRole("OWNER"), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(
      z.object({
        purpose: z.enum(["BOOKING", "SECURITY_DEPOSIT"]),
        method: z.enum(["BANK_TRANSFER", "GATHERN", "CASH"]),
        amount: z.number().positive().max(1_000_000).multipleOf(0.01),
        note: z.string().trim().max(500).nullable().optional(),
      }),
      req.body,
    );
    res.status(201).json(await recordRefund(db, req, id, input));
  });

  /**
   * Correct a payment entered by mistake (owner only): change its amount, method or note. The booking
   * money can never end up above the booking amount. The change is kept in the audit log.
   */
  router.patch("/payments/:id", requireRole("OWNER"), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(
      z.object({
        amount: z.number().positive().max(1_000_000).multipleOf(0.01).optional(),
        method: z.enum(["BANK_TRANSFER", "GATHERN", "CASH"]).optional(),
        note: z.string().trim().max(500).nullable().optional(),
      }),
      req.body,
    );
    const updated = await db.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id }, include: { booking: { include: { payments: true } } } });
      if (!p) throw new HttpError(404, "الدفعة غير موجودة");
      if (input.amount !== undefined && p.kind === "PAYMENT" && p.status !== "REJECTED") {
        // The other entries for the same purpose, plus the new amount, must stay within what is owed.
        const others = paymentSummary({ ...p.booking, payments: p.booking.payments.filter((x) => x.id !== id) });
        const left = new Prisma.Decimal(p.purpose === "BOOKING" ? others.bookingRemaining : others.depositRemaining);
        if (left.lessThan(input.amount)) throw new HttpError(400, `المبلغ أكبر من المتبقي ${p.purpose === "BOOKING" ? "من مبلغ الحجز" : "من التأمين"} (${left.toFixed(2)} ريال)`);
      }
      const u = await tx.payment.update({ where: { id }, data: { ...input } });
      await audit(tx, req, {
        action: "payment.update",
        entityType: "booking",
        entityId: p.bookingId,
        details: { paymentId: id, before: { amount: p.amount.toFixed(2), method: p.method, note: p.note }, after: { amount: u.amount.toFixed(2), method: u.method, note: u.note } },
      });
      return u;
    });
    res.json(updated);
  });

  /** Delete a payment entered by mistake (owner only). A record of it stays in the audit log. */
  router.delete("/payments/:id", requireRole("OWNER"), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    await db.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id } });
      if (!p) throw new HttpError(404, "الدفعة غير موجودة");
      await tx.payment.delete({ where: { id } });
      await audit(tx, req, {
        action: "payment.delete",
        entityType: "booking",
        entityId: p.bookingId,
        details: { paymentId: id, amount: p.amount.toFixed(2), kind: p.kind, purpose: p.purpose, method: p.method, status: p.status, note: p.note },
      });
    });
    res.status(204).end();
  });

  router.post("/payments/:id/accept", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.json(await acceptPendingPayment(db, req, id));
  });

  router.post("/payments/:id/reject", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { note } = parse(z.object({ note: z.string().trim().max(500).nullable().optional() }), req.body);
    res.json(await rejectPayment(db, req, id, note ?? null));
  });

  router.post("/:id/guest-link", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.status(201).json(await issueGuestLink(db, req, id, opts.publicBaseUrl));
  });

  router.delete("/:id/guest-link", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    await revokeGuestLinks(db, req, id);
    res.status(204).end();
  });

  router.get("/:id/contract", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.json(await buildContract(db, id, opts.secretBox));
  });

  return router;
}

export function calendarRouter(db: PrismaClient) {
  const router = Router();
  router.get("/", async (req, res) => {
    const { from, to } = parse(
      z.object({ from: isoDate, to: isoDate }).refine((r) => r.to > r.from && r.to <= addDays(r.from, 62), "النطاق الأقصى 62 يومًا"),
      req.query,
    );
    await expireStaleBookings(db);
    const bookings = await db.booking.findMany({
      where: {
        status: { in: ["NEW", "AWAITING_PAYMENT", "AWAITING_VERIFICATION", "CONFIRMED", "COMPLETED"] },
        startDate: { lt: fromIsoDate(to) },
        endDate: { gt: fromIsoDate(from) },
      },
      include: {
        guest: { select: { name: true, phone: true } },
        items: { select: { date: true, resource: { select: { id: true, name: true, kind: true } } } },
      },
      orderBy: { startDate: "asc" },
    });
    res.json({
      bookings: bookings.map((b) => ({
        id: b.id,
        reference: b.reference,
        status: b.status,
        channel: b.channel,
        startDate: b.startDate,
        endDate: b.endDate,
        guest: b.guest,
        kind: b.items.some((i) => i.resource.kind === "FULL") ? "FULL" : "PART",
        resources: [...new Map(b.items.map((i) => [i.resource.id, i.resource])).values()],
        // The booked days themselves: a booking on separate days is not shown on the days in between.
        days: [...new Set(b.items.map((i) => toIsoDate(i.date)))].sort(),
      })),
      // Days booked on other sites (ربط التقويم).
      external: [...(await externallyBlocked(db, eachDate(from, to))).entries()].sort().map(([date, names]) => ({ date, names })),
    });
  });
  return router;
}

export function dashboardRouter(db: PrismaClient) {
  const router = Router();
  router.get("/", async (_req, res) => {
    await expireStaleBookings(db);
    const today = fromIsoDate(todayInRiyadh());
    const monthStart = fromIsoDate(`${todayInRiyadh().slice(0, 7)}-01`);
    const active = ["NEW", "AWAITING_PAYMENT", "AWAITING_VERIFICATION", "CONFIRMED"] as BookingStatus[];
    const [upcoming, confirmedUpcoming, newRequests, awaitingVerification, pendingPayments, revenueMonth, revenueAll, cancelledMonth, unavailableAmenities, unread, next] =
      await Promise.all([
        db.booking.count({ where: { status: { in: active }, endDate: { gt: today } } }),
        db.booking.count({ where: { status: "CONFIRMED", endDate: { gt: today } } }),
        db.booking.count({ where: { status: "NEW" } }),
        db.booking.count({ where: { status: "AWAITING_VERIFICATION" } }),
        db.payment.count({ where: { status: "PENDING" } }),
        // Revenue = booking money received minus booking refunds; security deposits are not income.
        db.payment.groupBy({ by: ["kind"], _sum: { amount: true }, where: { status: "ACCEPTED", purpose: "BOOKING", verifiedAt: { gte: monthStart } } }),
        db.payment.groupBy({ by: ["kind"], _sum: { amount: true }, where: { status: "ACCEPTED", purpose: "BOOKING" } }),
        db.booking.count({ where: { status: "CANCELLED", cancelledAt: { gte: monthStart } } }),
        db.amenity.findMany({ where: { available: false }, select: { id: true, name: true } }),
        db.notification.count({ where: { readAt: null } }),
        db.booking.findMany({
          where: { status: { in: active }, endDate: { gt: today } },
          include: listInclude,
          orderBy: { startDate: "asc" },
          take: 8,
        }),
      ]);
    res.json({
      upcoming,
      confirmedUpcoming,
      newRequests,
      awaitingVerification,
      pendingPayments,
      revenueMonth: net(revenueMonth).toString(),
      revenueAll: net(revenueAll).toString(),
      cancelledMonth,
      unavailableAmenities,
      unreadNotifications: unread,
      next: next.map(summarize),
    });
  });
  return router;
}

export function guestsRouter(db: PrismaClient, box: SecretBox) {
  const router = Router();

  /**
   * Customer suggestions while typing a name in «حجز يدوي». Searches the existing customer records
   * (no separate list): any part of the name — every typed word must appear — ignoring Arabic letter
   * variants (أ/إ/آ/ا, ة/ه, ى/ي, tatweel, diacritics) — or part of the phone number.
   * Most recently booked customers first.
   */
  router.get("/suggest", async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().min(1).max(100) }), req.query);
    const norm = (v: string) =>
      v
        .toLowerCase()
        .replace(/[أإآ]/g, "ا")
        .replace(/ى/g, "ي")
        .replace(/ة/g, "ه")
        .replace(/[\u064B-\u0652\u0640]/g, "");
    const words = norm(q).split(/\s+/).filter(Boolean).slice(0, 5);
    const like = (w: string) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    // Same normalisation in SQL: diacritics and tatweel are dropped (no counterpart in the target string).
    const nameSql = Prisma.sql`translate(lower("name"), 'أإآىةًٌٍَُِّْـ', 'ااايه')`;
    const nameMatch = Prisma.join(words.map((w) => Prisma.sql`${nameSql} LIKE ${like(w)}`), " AND ");
    const digits = phoneFragment(q);
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT g."id"
      FROM "guests" g
      LEFT JOIN LATERAL (SELECT max(b."start_date") AS last FROM "bookings" b WHERE b."guest_id" = g."id") lb ON true
      WHERE (${nameMatch})${digits ? Prisma.sql` OR g."phone" LIKE ${`%${digits}%`}` : Prisma.empty}
      ORDER BY lb.last DESC NULLS LAST, g."name"
      LIMIT 8`;
    const guests = await db.guest.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      include: { _count: { select: { bookings: true } }, bookings: { select: { startDate: true }, orderBy: { startDate: "desc" }, take: 1 } },
    });
    const byId = new Map(guests.map((g) => [g.id, g]));
    res.json(
      rows
        .map((r) => byId.get(r.id))
        .filter((g) => g !== undefined)
        .map(({ bookings, _count, ...g }) => ({ ...presentGuest(g, null), bookingCount: _count.bookings, lastStay: bookings[0]?.startDate ?? null })),
    );
  });
  router.get("/", async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().max(100).optional() }), req.query);
    const guests = await db.guest.findMany({
      where: q
        ? { OR: [{ name: { contains: q, mode: "insensitive" } }, ...(phoneFragment(q) ? [{ phone: { contains: phoneFragment(q)! } }] : []), { email: { contains: q, mode: "insensitive" } }] }
        : {},
      include: { _count: { select: { bookings: true } }, bookings: { select: { startDate: true }, orderBy: { startDate: "desc" }, take: 1 } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(
      guests.map(({ bookings, _count, ...g }) => ({ ...presentGuest(g, null), bookingCount: _count.bookings, lastStay: bookings[0]?.startDate ?? null })),
    );
  });
  router.get("/:id", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const g = await db.guest.findUnique({
      where: { id },
      include: { bookings: { include: listInclude, orderBy: { startDate: "desc" } } },
    });
    if (!g) throw new HttpError(404, "الضيف غير موجود");
    res.json({ ...presentGuest(g, box), bookings: g.bookings.map(summarize) });
  });
  router.patch("/:id", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const input = parse(
      z
        .object({
          name: z.string().trim().min(2).max(120),
          email: z.email().max(254).nullable(),
          notes: z.string().trim().max(2000).nullable(),
          nationalId: nationalIdSchema.nullable(),
        })
        .partial(),
      req.body,
    );
    const { nationalId, ...rest } = input;
    const data = {
      ...rest,
      ...(nationalId !== undefined
        ? { nationalIdEnc: nationalId ? box.seal(nationalId) : null, nationalIdLast4: nationalId ? nationalId.slice(-4) : null }
        : {}),
    };
    const g = await db.guest.update({ where: { id }, data });
    await audit(db, req, { action: "guest.update", entityType: "guest", entityId: id, details: input });
    res.json(presentGuest(g, box));
  });
  return router;
}
