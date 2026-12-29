import { Prisma, type BookingChannel, type BookingStatus, type DepositTiming, type PaymentMethod, type PaymentPlan, type PaymentPurpose, type PrismaClient } from "@prisma/client";
import type { Request } from "express";
import { HttpError } from "../lib/http.js";
import { addDays, dayOfWeek, eachDate, fromIsoDate, todayInRiyadh, toIsoDate } from "../lib/dates.js";

const WEEKDAY_NAMES = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
import { audit } from "../lib/audit.js";
import { formatDateAr } from "../lib/format.js";
import { getSetting } from "../settings/registry.js";
import { quote, ruleApplies, type Quote } from "./pricing.js";
import { blockedResources, lockKeysByResource, resourcesCompatible } from "./conflicts.js";
import { externallyBlocked } from "./calendarSync.js";
import { notifyOwner, type WhatsAppSender } from "./notifications.js";
import type { SecretBox } from "../lib/secretBox.js";
import { computeDiscount, findCode, redeem, type AppliedDiscount } from "./discounts.js";
import { paymentSummary, upfrontFor } from "./payments.js";
import { onBookingAccepted, onBookingClosed, onBookingConfirmed, onBookingRequested } from "./waAutomation.js";

type Db = PrismaClient | Prisma.TransactionClient;

export const ACTIVE_STATUSES: BookingStatus[] = ["NEW", "AWAITING_PAYMENT", "AWAITING_VERIFICATION", "CONFIRMED"];

/** Allowed admin status changes. Confirmation additionally needs accepted payments covering the total. */
export const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  NEW: ["AWAITING_PAYMENT", "CONFIRMED", "REJECTED", "CANCELLED"],
  AWAITING_PAYMENT: ["AWAITING_VERIFICATION", "CONFIRMED", "CANCELLED"],
  AWAITING_VERIFICATION: ["CONFIRMED", "AWAITING_PAYMENT", "CANCELLED"],
  CONFIRMED: ["CANCELLED", "COMPLETED"],
  CANCELLED: [],
  REJECTED: [],
  EXPIRED: [],
  // A booking marked completed by mistake can be brought back while its stay has not ended.
  COMPLETED: ["CONFIRMED"],
};

export const STATUS_LABELS: Record<BookingStatus, string> = {
  NEW: "طلب جديد",
  AWAITING_PAYMENT: "بانتظار الدفع",
  AWAITING_VERIFICATION: "بانتظار التحقق",
  CONFIRMED: "مؤكد",
  CANCELLED: "ملغي",
  REJECTED: "مرفوض",
  EXPIRED: "منتهي",
  COMPLETED: "مكتمل",
};

export interface Selection {
  resourceIds: string[];
  startDate: string;
  nights: number;
  /** «حجز يدوي» only: specific, possibly separate days (e.g. Thursday and Saturday) instead of startDate + nights. */
  dates?: string[] | null;
}

export interface Evaluation {
  dates: string[];
  endDate: string;
  resources: { id: string; name: string; kind: "FULL" | "PART" }[];
  quote: Quote;
  deposit: number;
}

/**
 * Validates a selection against the owner's rules and current bookings, and prices it.
 * Throws HttpError with an Arabic reason when it cannot be booked. Used for quotes, for
 * creating a booking (inside its transaction) and never trusts anything from the browser.
 */
export async function evaluateSelection(
  db: Db,
  sel: Selection,
  opts: {
    channel: BookingChannel;
    /** When editing a booking: its own days are not «taken», and days it already has may stay even if past. */
    editing?: { bookingId: string; keepDates: string[] };
  },
): Promise<Evaluation> {
  const policy = await getSetting(db, "bookingPolicy");
  const ids = [...new Set(sel.resourceIds)];
  if (ids.length === 0) throw new HttpError(400, "اختر ما تريد حجزه");
  const separate = opts.channel !== "WEBSITE" && sel.dates && sel.dates.length > 0;
  const nights = separate ? new Set(sel.dates).size : sel.nights;
  if (!Number.isInteger(nights) || nights < 1 || nights > policy.maxNights) {
    throw new HttpError(400, `عدد الأيام من 1 إلى ${policy.maxNights}`);
  }
  const dates = separate ? [...new Set(sel.dates)].sort() : eachDate(sel.startDate, addDays(sel.startDate, sel.nights));
  const startDate = dates[0]!;

  const today = todayInRiyadh();
  // Guests book from today on. The owner may record a booking on past days (e.g. a guest who arrived
  // before the booking and contract were done).
  if (opts.channel === "WEBSITE" && dates.some((d) => d < today && !opts.editing?.keepDates.includes(d))) {
    throw new HttpError(400, "لا يمكن الحجز في تاريخ سابق");
  }
  if (opts.channel === "WEBSITE" && startDate > addDays(today, policy.maxAdvanceDays)) {
    throw new HttpError(400, `يمكن الحجز حتى ${policy.maxAdvanceDays} يومًا مقدمًا`);
  }

  const resources = await db.bookingResource.findMany({
    where: { id: { in: ids } },
    include: { amenities: { include: { amenity: { select: { name: true, available: true } } } } },
  });
  if (resources.length !== ids.length || resources.some((r) => !r.active)) {
    throw new HttpError(400, "بعض ما اخترته غير متاح للحجز");
  }
  if (resources.some((r) => r.kind === "FULL") && resources.length > 1) {
    throw new HttpError(400, "الاستراحة كاملة تشمل كل الأجزاء؛ لا تحتاج إلى اختيار أجزاء معها");
  }
  for (const r of resources) {
    const off = r.kind === "PART" ? r.amenities.find((a) => !a.amenity.available) : undefined;
    if (off) throw new HttpError(400, `${r.name} غير متاح حاليًا (${off.amenity.name})`);
  }
  if (!(await resourcesCompatible(db, ids))) throw new HttpError(400, "الأجزاء المختارة لا يمكن حجزها معًا");
  // «الحجز الجزئي»: a unit is bookable only on its days, and never inside a season or special price.
  for (const r of resources.filter((x) => x.kind === "PART")) {
    const off = r.availableWeekdays.length > 0 ? dates.find((d) => !r.availableWeekdays.includes(dayOfWeek(d))) : undefined;
    if (off) {
      throw new HttpError(400, `${r.name} يُحجز أيام ${[...r.availableWeekdays].sort().map((i) => WEEKDAY_NAMES[i]).join("، ")} فقط — يوم ${WEEKDAY_NAMES[dayOfWeek(off)]} للحجز الكامل`);
    }
  }
  if (resources.some((r) => r.kind === "PART")) {
    const seasons = await db.pricingRule.findMany({ where: { active: true, kind: { in: ["SEASON", "SPECIAL"] }, resource: { kind: "FULL" } } });
    const inSeason = dates.find((d) => seasons.some((rule) => ruleApplies(rule, d)));
    if (inSeason) throw new HttpError(400, `يوم ${formatDateAr(inSeason)} ضمن موسم — للحجز الكامل فقط`);
  }

  const q = await quote(db, ids, dates);
  if (q.missing.length > 0) {
    const m = q.missing[0]!;
    throw new HttpError(400, `${m.resourceName} غير متاح للحجز يوم ${formatDateAr(m.date)}`);
  }

  const blocked = await blockedResources(db, ids, dates, opts.editing?.bookingId);
  if (blocked.size > 0) {
    const [resourceId, days] = [...blocked.entries()][0]!;
    const name = resources.find((r) => r.id === resourceId)?.name ?? "";
    throw new HttpError(409, `${name} محجوز يوم ${formatDateAr([...days].sort()[0]!)}`);
  }
  // Days booked on another site (ربط التقويم) are closed to guests. The owner may still record a
  // booking on them (often that very booking); their booking form shows a warning instead.
  if (opts.channel === "WEBSITE") {
    const external = [...(await externallyBlocked(db, dates)).keys()].sort();
    if (external.length > 0) throw new HttpError(409, `محجوز يوم ${formatDateAr(external[0]!)}`);
  }

  return {
    dates,
    endDate: addDays(dates.at(-1)!, 1),
    resources: resources.map((r) => ({ id: r.id, name: r.name, kind: r.kind })),
    quote: q,
    deposit: policy.securityDeposit,
  };
}

/**
 * The owner's manual discount on a «حجز يدوي», from the server's own base price (the day prices are
 * never changed). Fixed amount, percentage, or the agreed final price; it can never exceed the base.
 */
export function manualDiscountAmount(base: Prisma.Decimal, d: { type: "FIXED" | "PERCENT" | "FINAL_PRICE"; value: number }) {
  const v = new Prisma.Decimal(d.value);
  let amount: Prisma.Decimal;
  if (d.type === "FIXED") amount = v;
  else if (d.type === "PERCENT") {
    if (v.greaterThan(100)) throw new HttpError(400, "نسبة الخصم لا تتجاوز 100%");
    amount = base.mul(v).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  } else {
    if (v.greaterThan(base)) throw new HttpError(400, `السعر المتفق عليه أكبر من السعر الأساسي (${base.toFixed(2)} ريال)`);
    amount = base.sub(v);
  }
  if (amount.lessThan(0)) throw new HttpError(400, "قيمة الخصم غير صحيحة");
  if (amount.greaterThan(base)) throw new HttpError(400, `الخصم أكبر من السعر الأساسي (${base.toFixed(2)} ريال)`);
  return { amount: amount.toFixed(2), total: base.sub(amount).toFixed(2) };
}

export interface NewBooking extends Selection {
  guest: { name: string; phone: string | null; email?: string | null; nationalId?: string | null };
  /** «حجز يدوي» only: a discount the owner agreed with the guest (separate from discount codes). */
  manualDiscount?: { type: "FIXED" | "PERCENT" | "FINAL_PRICE"; value: number } | null;
  /** «حجز يدوي» only: booking money already received, recorded as a verified payment in the same transaction. */
  initialPayment?: { amount: number; method: PaymentMethod } | null;
  /** The guest's language: WhatsApp messages and the portal follow it. */
  guestLanguage?: "AR" | "EN";
  /** «حجز يدوي» for a returning customer: link to this existing record instead of matching by phone. */
  guestId?: string | null;
  guestCount?: number | null;
  guestNotes?: string | null;
  adminNotes?: string | null;
  channel: BookingChannel;
  /** كود الخصم كما أدخله الضيف (مُطبّع) — يُتحقق منه ويُحسب في الخادم */
  discountCode?: string | null;
  /** كامل المبلغ أو عربون — الافتراضي كامل المبلغ */
  paymentPlan?: PaymentPlan;
  /** متى يُدفع التأمين — الافتراضي مع الدفعة الأولى */
  depositTiming?: DepositTiming;
  /** للحجوزات اليدوية فقط: مبلغ تأمين مختلف (مثل 0 لحجز جاذر إن) */
  securityDeposit?: number | null;
}

async function nextReference(tx: Prisma.TransactionClient): Promise<string> {
  const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('booking_reference_seq') AS n`;
  return `JD-${String(row!.n).padStart(6, "0")}`;
}

/**
 * Creates a booking request. Everything happens in one transaction: re-validation, pricing,
 * guest record, booking, items and the lock rows. If another request took any of the same
 * (amenity, day) slots first, the lock insert fails on its primary key and nothing is saved.
 */
export async function createBooking(
  db: PrismaClient,
  input: NewBooking,
  ctx: { req?: Request; whatsapp: WhatsAppSender | null; secretBox: SecretBox },
) {
  await expireStaleBookings(db);

  let created;
  try {
    created = await db.$transaction(async (tx) => {
      const ev = await evaluateSelection(tx, input, { channel: input.channel });
      // The ID number is personal data: stored encrypted, with only the last 4 digits in clear for lists.
      const id = input.guest.nationalId
        ? { nationalIdEnc: ctx.secretBox.seal(input.guest.nationalId), nationalIdLast4: input.guest.nationalId.slice(-4) }
        : {};
      let guest;
      if (input.guestId) {
        // Returning customer chosen from the suggestions: the booking is linked to the same record.
        // Only missing details the admin typed are added; the saved name is kept as it is.
        const existing = await tx.guest.findUnique({ where: { id: input.guestId } });
        if (!existing) throw new HttpError(400, "العميل المختار غير موجود");
        const patch: Prisma.GuestUpdateInput = { ...id };
        if (input.guest.email) patch.email = input.guest.email;
        if (input.guest.phone && input.guest.phone !== existing.phone) {
          if (existing.phone) throw new HttpError(409, "للعميل رقم جوال محفوظ مختلف؛ عدّله من صفحة الضيف أولًا");
          if (await tx.guest.findUnique({ where: { phone: input.guest.phone } })) throw new HttpError(409, "رقم الجوال مسجل لعميل آخر");
          patch.phone = input.guest.phone;
        }
        guest = Object.keys(patch).length ? await tx.guest.update({ where: { id: existing.id }, data: patch }) : existing;
      } else {
        if (!input.guest.phone) throw new HttpError(400, "رقم الجوال مطلوب");
        guest = await tx.guest.upsert({
          where: { phone: input.guest.phone },
          create: { name: input.guest.name, phone: input.guest.phone, email: input.guest.email ?? null, ...id },
          update: { name: input.guest.name, ...(input.guest.email ? { email: input.guest.email } : {}), ...id },
        });
      }

      const manual = input.manualDiscount && input.channel !== "WEBSITE" ? manualDiscountAmount(new Prisma.Decimal(ev.quote.total), input.manualDiscount) : null;
      if (manual && input.discountCode) throw new HttpError(400, "لا يُجمع خصم يدوي مع كود خصم");
      const discount: AppliedDiscount | null = input.discountCode
        ? computeDiscount(await findCode(tx, input.discountCode), {
            lines: ev.quote.lines,
            subtotal: new Prisma.Decimal(ev.quote.total),
            resourceKinds: ev.resources.map((r) => r.kind),
          })
        : null;

      const policy = await getSetting(tx, "bookingPolicy");
      const plan: PaymentPlan = input.paymentPlan ?? "FULL";
      if (plan === "DEPOSIT" && input.channel === "WEBSITE" && !policy.allowDepositPlan) {
        throw new HttpError(400, "خيار العربون غير متاح حاليًا");
      }
      const bookingTotal = discount ? discount.total : manual ? manual.total : ev.quote.total;
      // The deposit percentage applies to the booking amount after any discount; the security deposit is separate.
      const upfront = upfrontFor(plan, bookingTotal, policy.depositPercent);
      const securityDeposit = input.channel !== "WEBSITE" && input.securityDeposit != null ? input.securityDeposit : ev.deposit;

      const booking = await tx.booking.create({
        data: {
          reference: await nextReference(tx),
          guestId: guest.id,
          channel: input.channel,
          startDate: fromIsoDate(ev.dates[0]!),
          endDate: fromIsoDate(ev.endDate),
          totalAmount: bookingTotal,
          discountAmount: discount ? discount.amount : manual ? manual.amount : 0,
          discountCode: discount?.code ?? null,
          manualDiscountType: manual ? input.manualDiscount!.type : null,
          manualDiscountValue: manual ? input.manualDiscount!.value : null,
          depositAmount: securityDeposit,
          paymentPlan: plan,
          upfrontAmount: upfront,
          depositTiming: input.depositTiming ?? "WITH_FIRST_PAYMENT",
          priceBreakdown: ev.quote.lines as unknown as Prisma.InputJsonValue,
          guestCount: input.guestCount ?? null,
          guestLanguage: input.guestLanguage ?? "AR",
          guestNotes: input.guestNotes ?? null,
          adminNotes: input.adminNotes ?? null,
        },
      });

      if (discount) await redeem(tx, discount, booking.id, guest.id);
      if (input.initialPayment && ctx.req?.user) {
        // All or nothing: a wrong amount never leaves a booking without its payment, or the reverse.
        if (new Prisma.Decimal(input.initialPayment.amount).greaterThan(bookingTotal)) {
          throw new HttpError(400, `المبلغ المستلم أكبر من السعر النهائي (${new Prisma.Decimal(bookingTotal).toFixed(2)} ريال)`);
        }
        const p = await tx.payment.create({
          data: {
            bookingId: booking.id,
            purpose: "BOOKING",
            method: input.initialPayment.method,
            amount: input.initialPayment.amount,
            status: "ACCEPTED",
            note: "مستلم عند تسجيل الحجز",
            verifiedAt: new Date(),
            verifiedById: ctx.req.user.id,
          },
        });
        await audit(tx, ctx.req, { action: "payment.verified", entityType: "payment", entityId: p.id, details: { bookingId: booking.id, purpose: "BOOKING", method: input.initialPayment.method, amount: input.initialPayment.amount } });
      }
      // WhatsApp «request received» (sent only if automation is on; one per booking).
      if (input.channel === "WEBSITE") await onBookingRequested(tx, booking.id);

      await tx.bookingItem.createMany({
        data: ev.quote.lines.map((l) => ({ bookingId: booking.id, resourceId: l.resourceId, date: fromIsoDate(l.date), price: l.price })),
      });

      const keys = [...new Set([...(await lockKeysByResource(tx, input.resourceIds)).values()].flat())];
      await tx.bookingLock.createMany({
        data: keys.flatMap((key) => ev.dates.map((d) => ({ key, date: fromIsoDate(d), bookingId: booking.id }))),
      });

      if (ctx.req?.user) {
        await audit(tx, ctx.req, {
          action: "booking.create",
          entityType: "booking",
          entityId: booking.id,
          details: { reference: booking.reference, channel: input.channel },
        });
      }
      return { booking, guest, ev, discount };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      if (JSON.stringify(err.meta ?? {}).includes("discount") || err.message.includes("discount_redemptions")) {
        throw new HttpError(400, "استخدمت كود الخصم هذا من قبل");
      }
      throw new HttpError(409, "عذرًا، حُجز هذا الموعد للتو. اختر تاريخًا آخر.");
    }
    throw err;
  }

  const { booking, guest, ev, discount } = created;
  const what = ev.resources.map((r) => r.name).join("، ");
  const when = ev.dates.length === 1 ? formatDateAr(ev.dates[0]!) : `${formatDateAr(ev.dates[0]!)} (${ev.dates.length} أيام)`;
  if (input.channel === "WEBSITE") {
    await notifyOwner(
      db,
      {
        type: "NEW_BOOKING",
        title: `طلب حجز جديد ${booking.reference}`,
        body: `${guest.name} — ${guest.phone}\n${what}\n${when}\nالمبلغ: ${booking.totalAmount.toFixed(2)} ريال${discount ? ` (بعد خصم ${discount.amount} بكود ${discount.code})` : ""}`,
        bookingId: booking.id,
        whatsappParams: [booking.reference, guest.name, guest.phone ?? "—", when, what],
      },
      ctx.whatsapp,
    );
  }
  return { booking, guest, evaluation: ev, discount };
}

/** Moves unpaid requests past their payment deadline to EXPIRED (a trigger releases their days). */
/**
 * Confirmed bookings whose stay is over (the day after check-out) become «مكتمل» on their own, so
 * the owner never has to mark them — and cannot mark one too early by mistake.
 */
export async function completeFinishedStays(db: PrismaClient) {
  const { count } = await db.booking.updateMany({
    where: { status: "CONFIRMED", endDate: { lt: fromIsoDate(todayInRiyadh()) } },
    data: { status: "COMPLETED" },
  });
  return count;
}

export async function expireStaleBookings(db: Db) {
  const { count } = await db.booking.updateMany({
    where: { status: "AWAITING_PAYMENT", expiresAt: { lt: new Date() } },
    data: { status: "EXPIRED" },
  });
  return count;
}

async function lockBooking(tx: Prisma.TransactionClient, id: string) {
  // Row lock: concurrent admin actions on the same booking run one after another.
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM bookings WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw new HttpError(404, "الحجز غير موجود");
  return tx.booking.findUniqueOrThrow({
    where: { id },
    include: { items: true, payments: true, locks: { select: { key: true } } },
  });
}

/** Verified booking money received, net of refunds. The security deposit is never counted here. */
export function acceptedPaid(payments: { status: string; amount: Prisma.Decimal; purpose?: string; kind?: string }[]) {
  return payments
    .filter((p) => p.status === "ACCEPTED" && (p.purpose ?? "BOOKING") === "BOOKING")
    .reduce((s, p) => (p.kind === "REFUND" ? s.sub(p.amount) : s.add(p.amount)), new Prisma.Decimal(0));
}

/** Statuses in which the owner may still change a booking's days, type, price or details. */
export const EDITABLE: BookingStatus[] = ["NEW", "AWAITING_PAYMENT", "AWAITING_VERIFICATION", "CONFIRMED"];

export interface BookingEdit {
  resourceIds?: string[];
  /** The booking's days — consecutive or separate. */
  dates?: string[];
  /** undefined = keep the current discount; null = remove it; otherwise a manual discount on the (new) base price. */
  manualDiscount?: { type: "FIXED" | "PERCENT" | "FINAL_PRICE"; value: number } | null;
  securityDeposit?: number;
  paymentPlan?: PaymentPlan;
  depositTiming?: DepositTiming;
  guestCount?: number | null;
  adminNotes?: string | null;
  guestLanguage?: "AR" | "EN";
}

/**
 * The owner edits an active booking (confirmed ones included): days, booking type, price/discount and
 * details. All in one transaction with the same availability rules as a new booking; payments already
 * recorded are kept as they are. The day prices, discount codes and other bookings are never changed.
 */
export async function editBooking(db: PrismaClient, req: Request, id: string, input: BookingEdit) {
  try {
    return await db.$transaction(async (tx) => {
      const b = await lockBooking(tx, id);
      if (!EDITABLE.includes(b.status)) throw new HttpError(409, `لا يمكن تعديل حجز حالته «${STATUS_LABELS[b.status]}»`);

      const oldDates = [...new Set(b.items.map((i) => toIsoDate(i.date)))].sort();
      const oldRes = [...new Set(b.items.map((i) => i.resourceId))].sort();
      const dates = input.dates ? [...new Set(input.dates)].sort() : oldDates;
      const resourceIds = input.resourceIds ? [...new Set(input.resourceIds)].sort() : oldRes;
      const stayChanged = dates.join() !== oldDates.join() || resourceIds.join() !== oldRes.join();

      const data: Prisma.BookingUpdateInput = {};
      let base = b.totalAmount.plus(b.discountAmount);
      if (stayChanged) {
        const ev = await evaluateSelection(
          tx,
          { resourceIds, startDate: dates[0]!, nights: dates.length, dates },
          { channel: "MANUAL", editing: { bookingId: id, keepDates: oldDates } },
        );
        await tx.bookingLock.deleteMany({ where: { bookingId: id } });
        await tx.bookingItem.deleteMany({ where: { bookingId: id } });
        await tx.bookingItem.createMany({
          data: ev.quote.lines.map((l) => ({ bookingId: id, resourceId: l.resourceId, date: fromIsoDate(l.date), price: l.price })),
        });
        const keys = [...new Set([...(await lockKeysByResource(tx, resourceIds)).values()].flat())];
        await tx.bookingLock.createMany({ data: keys.flatMap((key) => ev.dates.map((d) => ({ key, date: fromIsoDate(d), bookingId: id }))) });
        base = new Prisma.Decimal(ev.quote.total);
        data.startDate = fromIsoDate(ev.dates[0]!);
        data.endDate = fromIsoDate(ev.endDate);
        data.priceBreakdown = ev.quote.lines as unknown as Prisma.InputJsonValue;
      }

      // Discount: a new manual discount, its removal, or the current one kept (re-applied to a changed base).
      let discount = b.discountAmount;
      if (input.manualDiscount === null) {
        discount = new Prisma.Decimal(0);
        Object.assign(data, { manualDiscountType: null, manualDiscountValue: null, discountCode: null });
      } else if (input.manualDiscount) {
        discount = new Prisma.Decimal(manualDiscountAmount(base, input.manualDiscount).amount);
        Object.assign(data, { manualDiscountType: input.manualDiscount.type, manualDiscountValue: input.manualDiscount.value, discountCode: null });
      } else if (b.manualDiscountType && b.manualDiscountValue) {
        discount = new Prisma.Decimal(manualDiscountAmount(base, { type: b.manualDiscountType, value: Number(b.manualDiscountValue) }).amount);
      } else if (discount.greaterThan(base)) {
        throw new HttpError(400, "الخصم الحالي أكبر من السعر الجديد؛ عدّل الخصم");
      }
      const total = base.sub(discount);
      const plan = input.paymentPlan ?? b.paymentPlan;
      if (!total.equals(b.totalAmount) || plan !== b.paymentPlan) {
        const policy = await getSetting(tx, "bookingPolicy");
        data.upfrontAmount = upfrontFor(plan, total, policy.depositPercent);
        data.balanceAlertAt = null; // a changed amount may need a new reminder
      }
      data.totalAmount = total;
      data.discountAmount = discount;
      data.paymentPlan = plan;
      if (input.depositTiming) data.depositTiming = input.depositTiming;
      if (input.securityDeposit !== undefined) data.depositAmount = input.securityDeposit;
      if (input.guestCount !== undefined) data.guestCount = input.guestCount;
      if (input.adminNotes !== undefined) data.adminNotes = input.adminNotes;
      if (input.guestLanguage) data.guestLanguage = input.guestLanguage;

      const updated = await tx.booking.update({ where: { id }, data });
      await audit(tx, req, {
        action: "booking.edit",
        entityType: "booking",
        entityId: id,
        details: {
          before: { dates: oldDates, resourceIds: oldRes, total: b.totalAmount.toFixed(2), discount: b.discountAmount.toFixed(2), deposit: b.depositAmount.toFixed(2), plan: b.paymentPlan },
          after: { dates, resourceIds, total: total.toFixed(2), discount: discount.toFixed(2), deposit: updated.depositAmount.toFixed(2), plan },
        },
      });
      const paid = acceptedPaid(b.payments);
      return { booking: updated, stayChanged, overpaid: paid.greaterThan(total) ? paid.sub(total).toFixed(2) : null };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new HttpError(409, "عذرًا، حُجز أحد هذه الأيام للتو. اختر يومًا آخر.");
    throw err;
  }
}

export async function changeStatus(db: PrismaClient, req: Request, id: string, to: BookingStatus, reason?: string | null) {
  try {
    return await changeStatusTx(db, req, id, to, reason);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new HttpError(409, "حُجز أحد أيام هذا الحجز لغيره، فلا يمكن إرجاعه");
    throw err;
  }
}

async function changeStatusTx(db: PrismaClient, req: Request, id: string, to: BookingStatus, reason?: string | null) {
  return db.$transaction(async (tx) => {
    const b = await lockBooking(tx, id);
    if (!TRANSITIONS[b.status].includes(to)) {
      throw new HttpError(409, `لا يمكن تغيير الحالة من «${STATUS_LABELS[b.status]}» إلى «${STATUS_LABELS[to]}»`);
    }

    const data: Prisma.BookingUpdateInput = { status: to };
    if (to === "CONFIRMED") {
      // Never confirm on a request or an uploaded receipt alone: the owner must have verified the money arrived.
      // Full plan: the whole booking amount. Deposit plan: the agreed up-front part. Plus the security
      // deposit when the guest chose to pay it with the first payment.
      const sum = paymentSummary(b);
      // Back from «مكتمل» by mistake: it was already confirmed, so the payment rule is not asked again.
      if (b.status !== "COMPLETED" && !sum.canConfirm) {
        const parts = [`المطلوب للتأكيد ${sum.dueToConfirm} ريال`];
        if (Number(sum.upfrontRemaining) > 0) parts.push(`من مبلغ الحجز ${sum.upfrontRemaining}`);
        if (!b.legacyPayment && b.depositTiming === "WITH_FIRST_PAYMENT" && Number(sum.depositRemaining) > 0) parts.push(`ومن التأمين ${sum.depositRemaining}`);
        throw new HttpError(409, `لا يمكن التأكيد قبل تسجيل دفع متحقق منه. ${parts.join(" ")}.`);
      }
      // Re-verify availability at confirmation: every slot must still be held by this booking.
      const resourceIds = [...new Set(b.items.map((i) => i.resourceId))];
      const dates = [...new Set(b.items.map((i) => toIsoDate(i.date)))];
      const keys = new Set([...(await lockKeysByResource(tx, resourceIds)).values()].flat());
      if (b.status === "COMPLETED") {
        // Back from «مكتمل» (pressed by mistake): its days were freed, so hold them again — if still free.
        if (toIsoDate(b.endDate) < todayInRiyadh()) throw new HttpError(409, "انتهى موعد هذا الحجز");
        await tx.booking.update({ where: { id }, data: { status: "CONFIRMED" } });
        await tx.bookingLock.createMany({ data: [...keys].flatMap((key) => dates.map((d) => ({ key, date: fromIsoDate(d), bookingId: id }))) });
        b.locks = [...keys].flatMap((key) => dates.map(() => ({ key })));
      }
      if (b.locks.length < keys.size * dates.length) {
        throw new HttpError(409, "تغيّرت إعدادات الأجزاء منذ الطلب؛ راجع الإتاحة قبل التأكيد");
      }
      data.confirmedAt = new Date();
      data.confirmedBy = { connect: { id: req.user!.id } };
      data.expiresAt = null;
    } else if (to === "AWAITING_PAYMENT") {
      const policy = await getSetting(tx, "bookingPolicy");
      data.expiresAt = policy.unpaidExpiryHours ? new Date(Date.now() + policy.unpaidExpiryHours * 3600_000) : null;
    } else if (to === "CANCELLED" || to === "REJECTED") {
      data.cancelledAt = new Date();
      data.cancelReason = reason ?? null;
      data.expiresAt = null;
      // A cancelled booking's guest link stops working immediately.
      await tx.guestAccessToken.updateMany({ where: { bookingId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    } else if (to === "COMPLETED") {
      // Only once the stay is over (from the check-out day) — never on the day it starts.
      if (toIsoDate(b.endDate) > todayInRiyadh()) throw new HttpError(409, "لا يكتمل الحجز قبل يوم الخروج");
    } else if (to === "AWAITING_VERIFICATION") {
      data.expiresAt = null;
    }

    const updated = await tx.booking.update({ where: { id }, data });
    // Queue the guest's WhatsApp messages for this step (no duplicates; sent by the background worker).
    if (to === "AWAITING_PAYMENT") await onBookingAccepted(tx, id);
    else if (to === "CONFIRMED") await onBookingConfirmed(tx, updated);
    else if (to === "CANCELLED" || to === "REJECTED") await onBookingClosed(tx, id, to === "CANCELLED" ? "أُلغي الحجز" : "رُفض الطلب");
    await audit(tx, req, {
      action: "booking.status",
      entityType: "booking",
      entityId: id,
      details: { from: b.status, to, reason: reason ?? undefined },
    });
    return updated;
  });
}

/**
 * «تسجيل العربون وتأكيد الحجز» — the owner's simple flow: whatever booking money has been received
 * (the deposit, or all of it) confirms the booking at once. The rest of the booking amount — and the
 * security deposit, if not paid yet — become due before check-in (balance reminder as usual).
 * With `payment`, that amount is recorded first (never more than what is still owed).
 */
export async function confirmWithDeposit(db: PrismaClient, req: Request, id: string, payment: { amount: number; method: PaymentMethod } | null) {
  const before = await db.booking.findUnique({ where: { id }, select: { status: true } });
  if (!before) throw new HttpError(404, "الحجز غير موجود");
  if (!TRANSITIONS[before.status].includes("CONFIRMED")) throw new HttpError(409, `لا يمكن تأكيد حجز «${STATUS_LABELS[before.status]}»`);
  if (payment) await recordVerifiedPayment(db, req, id, { method: payment.method, purpose: "BOOKING", amount: payment.amount, note: "العربون" });

  const b = await db.booking.findUniqueOrThrow({ where: { id }, include: { payments: true } });
  const paid = acceptedPaid(b.payments);
  if (!paid.greaterThan(0)) throw new HttpError(400, "سجّل مبلغ العربون أولًا");
  const sum = paymentSummary(b);
  const full = paid.greaterThanOrEqualTo(b.totalAmount);
  await db.booking.update({
    where: { id },
    data: {
      legacyPayment: false,
      paymentPlan: full ? "FULL" : "DEPOSIT",
      upfrontAmount: full ? b.totalAmount : paid,
      // A security deposit not paid yet is due before check-in, so it never blocks the confirmation.
      ...(Number(sum.depositRemaining) > 0 ? { depositTiming: "BEFORE_CHECKIN" as const } : {}),
    },
  });
  return changeStatus(db, req, id, "CONFIRMED", null);
}

export interface PaymentInput {
  method: PaymentMethod;
  /** مبلغ الحجز أو التأمين — الافتراضي مبلغ الحجز */
  purpose?: PaymentPurpose;
  amount: number;
  reportedAt?: string | null;
  externalRef?: string | null;
  note?: string | null;
}

/**
 * Records a payment the admin has verified (money actually received). Recorded manually for both
 * bank transfers and Gathern; no platform fee is ever added or assumed.
 */
export async function recordVerifiedPayment(db: PrismaClient, req: Request, bookingId: string, p: PaymentInput) {
  return db.$transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (!ACTIVE_STATUSES.includes(b.status)) throw new HttpError(409, `لا يمكن تسجيل دفع لحجز «${STATUS_LABELS[b.status]}»`);
    const purpose = p.purpose ?? "BOOKING";
    // Guard against typing mistakes: never record more than what is still owed for that purpose.
    const sum = paymentSummary(b);
    const left = new Prisma.Decimal(purpose === "BOOKING" ? sum.bookingRemaining : sum.depositRemaining);
    if (left.lessThan(p.amount)) {
      throw new HttpError(400, `المبلغ أكبر من المتبقي ${purpose === "BOOKING" ? "من مبلغ الحجز" : "من التأمين"} (${left.toFixed(2)} ريال)`);
    }
    const payment = await tx.payment.create({
      data: {
        bookingId,
        purpose,
        method: p.method,
        amount: p.amount,
        status: "ACCEPTED",
        reportedAt: p.reportedAt ? new Date(p.reportedAt) : null,
        externalRef: p.externalRef ?? null,
        note: p.note ?? null,
        verifiedAt: new Date(),
        verifiedById: req.user!.id,
      },
    });
    await audit(tx, req, {
      action: "payment.verified",
      entityType: "payment",
      entityId: payment.id,
      details: { bookingId, purpose, method: p.method, amount: p.amount, externalRef: p.externalRef ?? undefined },
    });
    // Once everything is paid, an entry-code message held back for missing payment goes out automatically.
    if (paymentSummary({ ...b, payments: [...b.payments, payment] }).fullySettled) {
      await tx.whatsAppMessage.updateMany({
        where: { bookingId, kind: "ACCESS", status: "BLOCKED", lastError: "لم يكتمل السداد والتأمين" },
        data: { status: "SCHEDULED", scheduledAt: new Date(), lastError: null },
      });
    }
    return payment;
  });
}

/**
 * Records money returned to the guest (e.g. the security deposit after departure, or the booking amount
 * after a cancellation 72+ hours ahead). A refund is a new record: payments are never edited or deleted.
 */
export async function recordRefund(
  db: PrismaClient,
  req: Request,
  bookingId: string,
  r: { purpose: PaymentPurpose; method: PaymentMethod; amount: number; note?: string | null },
) {
  return db.$transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    const sum = paymentSummary(b);
    const refundable = new Prisma.Decimal(r.purpose === "BOOKING" ? sum.bookingPaid : sum.depositPaid).sub(
      r.purpose === "BOOKING" ? 0 : sum.depositRefunded,
    );
    if (refundable.lessThan(r.amount)) {
      throw new HttpError(400, `مبلغ الاسترداد أكبر من المدفوع ${r.purpose === "BOOKING" ? "من مبلغ الحجز" : "من التأمين"} (${refundable.toFixed(2)} ريال)`);
    }
    const refund = await tx.payment.create({
      data: {
        bookingId,
        purpose: r.purpose,
        kind: "REFUND",
        method: r.method,
        amount: r.amount,
        status: "ACCEPTED",
        note: r.note ?? null,
        verifiedAt: new Date(),
        verifiedById: req.user!.id,
      },
    });
    await audit(tx, req, {
      action: "payment.refund",
      entityType: "payment",
      entityId: refund.id,
      details: { bookingId, purpose: r.purpose, method: r.method, amount: r.amount },
    });
    return refund;
  });
}

/**
 * Once per booking: when the balance deadline (N hours before check-in) has passed and the booking
 * or the deposit is still not fully paid, the owner is alerted and decides what to do. Nothing is
 * cancelled automatically. Safe to run repeatedly and from several places (the flag is set atomically).
 */
export async function alertUnpaidBalances(db: PrismaClient, whatsapp: WhatsAppSender | null, now = new Date()) {
  const [policy, stay] = await Promise.all([getSetting(db, "bookingPolicy"), getSetting(db, "stay")]);
  const horizon = addDays(todayInRiyadh(), Math.ceil(policy.balanceDueHours / 24) + 1);
  const candidates = await db.booking.findMany({
    where: { status: "CONFIRMED", legacyPayment: false, balanceAlertAt: null, startDate: { lte: fromIsoDate(horizon) } },
    include: { payments: true, guest: { select: { name: true, phone: true } } },
  });
  let sent = 0;
  for (const b of candidates) {
    const sum = paymentSummary(b, { checkIn: stay.checkIn, balanceDueHours: policy.balanceDueHours });
    if (sum.fullySettled || !sum.balanceDueAt || sum.balanceDueAt > now) continue;
    // Claim the alert first, so two runs never send it twice.
    const { count } = await db.booking.updateMany({ where: { id: b.id, balanceAlertAt: null }, data: { balanceAlertAt: now } });
    if (count === 0) continue;
    const missing = [
      Number(sum.bookingRemaining) > 0 ? `المتبقي من مبلغ الحجز: ${sum.bookingRemaining} ريال` : null,
      Number(sum.depositRemaining) > 0 ? `التأمين غير مسدد: ${sum.depositRemaining} ريال` : null,
    ].filter(Boolean) as string[];
    await notifyOwner(
      db,
      {
        type: "PAYMENT_DUE",
        title: `لم يكتمل السداد ${b.reference}`,
        body: `${b.guest.name} — ${b.guest.phone}\nالدخول: ${formatDateAr(toIsoDate(b.startDate))}\n${missing.join("\n")}\nرمز الباب لن يظهر للضيف حتى يكتمل السداد.`,
        bookingId: b.id,
        whatsappParams: [b.reference, b.guest.name, b.guest.phone ?? "—", formatDateAr(toIsoDate(b.startDate)), missing.join("، ")],
      },
      whatsapp,
    );
    sent++;
  }
  return sent;
}

export async function rejectPayment(db: PrismaClient, req: Request, paymentId: string, note: string | null) {
  return db.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw new HttpError(404, "الدفعة غير موجودة");
    if (p.status !== "PENDING") throw new HttpError(409, "تمت مراجعة هذه الدفعة مسبقًا");
    const updated = await tx.payment.update({
      where: { id: paymentId },
      data: { status: "REJECTED", verifiedAt: new Date(), verifiedById: req.user!.id, note },
    });
    await audit(tx, req, { action: "payment.rejected", entityType: "payment", entityId: paymentId, details: { note } });
    return updated;
  });
}

export async function acceptPendingPayment(db: PrismaClient, req: Request, paymentId: string) {
  return db.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw new HttpError(404, "الدفعة غير موجودة");
    if (p.status !== "PENDING") throw new HttpError(409, "تمت مراجعة هذه الدفعة مسبقًا");
    const updated = await tx.payment.update({
      where: { id: paymentId },
      data: { status: "ACCEPTED", verifiedAt: new Date(), verifiedById: req.user!.id },
    });
    await audit(tx, req, { action: "payment.verified", entityType: "payment", entityId: paymentId });
    return updated;
  });
}
