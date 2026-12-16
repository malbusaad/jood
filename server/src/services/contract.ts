import type { PrismaClient } from "@prisma/client";
import { HttpError } from "../lib/http.js";
import { addDays, toIsoDate, todayInRiyadh } from "../lib/dates.js";
import { formatDateAr, formatDateEn, formatSAR, formatSAREn, formatTimeAr, formatTimeEn } from "../lib/format.js";
import { getSettings } from "../settings/registry.js";
import type { QuoteLine } from "./pricing.js";
import type { SecretBox } from "../lib/secretBox.js";

export type ContractBlock =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "ordered"; start: number; items: string[] }
  | { type: "bullets"; items: string[] }
  | { type: "table"; rows: [string, string][] }
  | { type: "prices"; rows: { date: string; item: string; price: string }[]; total: string }
  /** A bilingual table: Arabic label, the value (and its English form when it differs), English label. */
  | { type: "biTable"; rows: { ar: string; en: string; value: string; valueEn?: string }[] }
  /** The daily prices, consecutive days at the same price grouped in one row. */
  | { type: "biPrices"; rows: { dateAr: string; dateEn: string; item: string; itemEn: string; days: number; price: string }[]; total: string };

/** One clause in both languages, side by side; its tables (bilingual) follow, full width. */
export interface BilingualSection {
  ar: ContractBlock[];
  en: ContractBlock[];
  tables: ContractBlock[];
}

export interface Contract {
  reference: string;
  guestName: string;
  guestPhone: string;
  /** The Arabic contract on its own (kept for older readers and tests). */
  blocks: ContractBlock[];
  /** The bilingual contract: title in both languages, then each clause in Arabic and English. */
  bilingual: { titleAr: string; titleEn: string; sections: BilingualSection[] };
  /** Things the owner should fix before sending (missing bank details, unknown placeholders). */
  warnings: string[];
}

const BLOCK_PLACEHOLDERS = ["bookingDetails", "bankDetails", "houseRules", "cancellationPolicy"] as const;

/** Parses the owner's contract text into blocks (see settings/contract-template.ts for the format). */
export function parseTemplate(
  template: string,
  inline: Record<string, string>,
  blocks: Record<(typeof BLOCK_PLACEHOLDERS)[number], ContractBlock[]>,
): { blocks: ContractBlock[]; unknown: string[] } {
  const out: ContractBlock[] = [];
  const unknown = new Set<string>();
  const fill = (s: string) =>
    s.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key: string) => {
      if (key in inline) return inline[key]!;
      unknown.add(key);
      return m;
    });

  for (const raw of template.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const blockKey = /^\{\{\s*(\w+)\s*\}\}$/.exec(line)?.[1];
    if (blockKey && (BLOCK_PLACEHOLDERS as readonly string[]).includes(blockKey)) {
      out.push(...blocks[blockKey as (typeof BLOCK_PLACEHOLDERS)[number]]);
      continue;
    }
    const last = out.at(-1);
    let m: RegExpExecArray | null;
    if ((m = /^#\s+(.*)$/.exec(line))) out.push({ type: "title", text: fill(m[1]!) });
    else if ((m = /^##\s+(.*)$/.exec(line))) out.push({ type: "heading", text: fill(m[1]!) });
    else if ((m = /^(\d+)[.)]\s+(.*)$/.exec(line))) {
      if (last?.type === "ordered") last.items.push(fill(m[2]!));
      else out.push({ type: "ordered", start: Number(m[1]), items: [fill(m[2]!)] });
    } else if ((m = /^[-•]\s+(.*)$/.exec(line))) {
      if (last?.type === "bullets") last.items.push(fill(m[1]!));
      else out.push({ type: "bullets", items: [fill(m[1]!)] });
    } else out.push({ type: "paragraph", text: fill(line) });
  }
  return { blocks: out, unknown: [...unknown] };
}

/** Builds the filled contract for one booking from the owner's template and current settings. */
export async function buildContract(db: PrismaClient, bookingId: string, box: SecretBox): Promise<Contract> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    include: { guest: true, items: { include: { resource: { select: { name: true, nameEn: true, kind: true } } } } },
  });
  if (!booking) throw new HttpError(404, "الحجز غير موجود");

  const s = await getSettings(db, ["contract", "bank", "stay", "houseRules", "cancellationPolicy", "bookingPolicy", "contentEn"]);
  const warnings: string[] = [];

  const start = toIsoDate(booking.startDate);
  const end = toIsoDate(booking.endDate);
  const bookedDays = [...new Set(booking.items.map((i) => toIsoDate(i.date)))].sort();
  const days = bookedDays.length || Math.round((booking.endDate.getTime() - booking.startDate.getTime()) / 86_400_000);
  // Separate days (e.g. Thursday and Saturday) are listed one by one.
  const separate = bookedDays.length > 0 && bookedDays.length !== Math.round((booking.endDate.getTime() - booking.startDate.getTime()) / 86_400_000);
  // Runs of consecutive rented days (Thursday + Friday, then the next Thursday → two runs).
  const runs: string[][] = [];
  for (const d of bookedDays) {
    const run = runs.at(-1);
    if (run && addDays(run.at(-1)!, 1) === d) run.push(d);
    else runs.push([d]);
  }
  const resources = [...new Map(booking.items.map((i) => [i.resourceId, i.resource])).values()];
  const enName = (r: { name: string; nameEn: string | null; kind: string }) => r.nameEn ?? (r.kind === "FULL" ? "Entire rest house" : r.name);
  const total = Number(booking.totalAmount);
  const deposit = Number(booking.depositAmount);
  const discount = Number(booking.discountAmount);
  const subtotal = total + discount;
  const checkIn = { ar: formatTimeAr(s.stay.checkIn), en: formatTimeEn(s.stay.checkIn) };
  const checkOut = { ar: formatTimeAr(s.stay.checkOut), en: formatTimeEn(s.stay.checkOut) };
  const due = s.bookingPolicy.balanceDueHours;
  type Row = { ar: string; en: string; value: string; valueEn?: string };
  const row = (ar: string, en: string, value: string, valueEn?: string): Row => ({ ar, en, value, ...(valueEn && valueEn !== value ? { valueEn } : {}) });

  const rows: Row[] = [
    row("المحجوز", "Booked", resources.map((r) => r.name).join("، "), resources.map(enName).join(", ")),
    ...(separate
      ? // Separate days: the rented days themselves, each with its own check-in and check-out — not a period.
        [
          row("الأيام المستأجرة", "Rented days", `${days} ${days === 2 ? "يومان" : days <= 10 ? "أيام" : "يومًا"} متفرقة (لا تشمل الأيام بينها)`, `${days} separate days (not the days in between)`),
          ...runs.map((r, i) =>
            row(
              `${r.length === 1 ? "اليوم" : "الفترة"} ${i + 1}`,
              `${r.length === 1 ? "Day" : "Period"} ${i + 1}`,
              `${r.length === 1 ? formatDateAr(r[0]!) : `من ${formatDateAr(r[0]!)} إلى ${formatDateAr(r.at(-1)!)}`} — الدخول الساعة ${checkIn.ar}، والخروج ${formatDateAr(addDays(r.at(-1)!, 1))} الساعة ${checkOut.ar}`,
              `${r.length === 1 ? formatDateEn(r[0]!) : `${formatDateEn(r[0]!)} to ${formatDateEn(r.at(-1)!)}`} — check-in ${checkIn.en}, check-out ${formatDateEn(addDays(r.at(-1)!, 1))} ${checkOut.en}`,
            ),
          ),
        ]
      : [
          row("الدخول", "Check-in", `${formatDateAr(start)} — الساعة ${checkIn.ar}`, `${formatDateEn(start)} — ${checkIn.en}`),
          row("الخروج", "Check-out", `${formatDateAr(end)} — الساعة ${checkOut.ar}`, `${formatDateEn(end)} — ${checkOut.en}`),
          row("عدد الأيام", "Days", String(days)),
        ]),
    ...(booking.guestCount ? [row("عدد الضيوف المتوقع", "Expected guests", String(booking.guestCount))] : []),
    ...(discount > 0
      ? [
          row("مبلغ الحجز قبل الخصم", "Amount before discount", formatSAR(subtotal), formatSAREn(subtotal)),
          row(`الخصم${booking.discountCode ? ` (كود ${booking.discountCode})` : ""}`, `Discount${booking.discountCode ? ` (code ${booking.discountCode})` : ""}`, `− ${formatSAR(discount)}`, `− ${formatSAREn(discount)}`),
        ]
      : []),
    row("مبلغ الحجز", "Booking amount", formatSAR(total), formatSAREn(total)),
    row("مبلغ التأمين (مسترد)", "Security deposit (refundable)", formatSAR(deposit), formatSAREn(deposit)),
    row("الإجمالي المستحق", "Total due", formatSAR(total + deposit), formatSAREn(total + deposit)),
    ...(booking.legacyPayment
      ? []
      : [
          row(
            "طريقة السداد",
            "Payment",
            booking.paymentPlan === "FULL"
              ? "كامل مبلغ الحجز مقدمًا"
              : `عربون ${formatSAR(Number(booking.upfrontAmount))} مقدمًا، والباقي ${formatSAR(total - Number(booking.upfrontAmount))} قبل موعد الدخول بـ ${due} ساعة`,
            booking.paymentPlan === "FULL"
              ? "Full booking amount in advance"
              : `Deposit ${formatSAREn(Number(booking.upfrontAmount))} in advance, the remaining ${formatSAREn(total - Number(booking.upfrontAmount))} ${due} hours before check-in`,
          ),
          row(
            "سداد التأمين",
            "Security deposit payment",
            deposit === 0 ? "لا يوجد" : booking.depositTiming === "WITH_FIRST_PAYMENT" ? "مع الدفعة الأولى" : `قبل موعد الدخول بـ ${due} ساعة`,
            deposit === 0 ? "None" : booking.depositTiming === "WITH_FIRST_PAYMENT" ? "With the first payment" : `${due} hours before check-in`,
          ),
        ]),
  ];

  // Daily prices, with consecutive days of the same item and price in one row (keeps the contract short).
  const lines = booking.priceBreakdown as unknown as QuoteLine[];
  const nameEnById = new Map(booking.items.map((i) => [i.resourceId, enName(i.resource)]));
  const groups: { from: string; to: string; item: string; itemEn: string; price: string; days: number }[] = [];
  for (const l of [...lines].sort((x, y) => x.date.localeCompare(y.date) || x.resourceName.localeCompare(y.resourceName))) {
    const g = groups.find((x) => x.item === l.resourceName && x.price === l.price && addDays(x.to, 1) === l.date);
    if (g) {
      g.to = l.date;
      g.days++;
    } else groups.push({ from: l.date, to: l.date, item: l.resourceName, itemEn: nameEnById.get(l.resourceId) ?? l.resourceName, price: l.price, days: 1 });
  }
  const prices: ContractBlock = {
    type: "biPrices",
    rows: groups.map((g) => ({
      dateAr: g.days === 1 ? formatDateAr(g.from) : `${formatDateAr(g.from)} — ${formatDateAr(g.to)}`,
      dateEn: g.days === 1 ? formatDateEn(g.from) : `${formatDateEn(g.from)} – ${formatDateEn(g.to)}`,
      item: g.item,
      itemEn: g.itemEn,
      days: g.days,
      price: formatSAR(g.price),
    })),
    total: formatSAR(subtotal),
  };
  const details: ContractBlock[] = [{ type: "biTable", rows }, prices];

  const bank = s.bank;
  if (!bank.iban || !bank.bankName || !bank.accountHolder) warnings.push("بيانات الحساب البنكي غير مكتملة في الإعدادات.");
  const bankBlock: ContractBlock[] = [
    {
      type: "biTable",
      rows: [row("البنك", "Bank", bank.bankName ?? "—"), row("اسم صاحب الحساب", "Account holder", bank.accountHolder ?? "—"), row("رقم الآيبان", "IBAN", bank.iban ?? "—")],
    },
  ];

  const toLines = (t: string | null) => (t ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const policyLines = toLines(s.cancellationPolicy.text);
  if (policyLines.length === 0) warnings.push("سياسة الإلغاء غير محددة في الإعدادات.");
  const en = s.contentEn;
  const policyLinesEn = toLines(en.cancellationPolicy);
  const listOr = (items: string[], fallback: ContractBlock[]): ContractBlock[] => (items.length ? [{ type: "ordered", start: 1, items }] : fallback);

  const guestIdNumber = booking.guest.nationalIdEnc ? box.open(booking.guest.nationalIdEnc) : null;
  if (!guestIdNumber) warnings.push("رقم هوية/إقامة المستأجر غير مسجل في بيانات الضيف.");

  const hours = s.bookingPolicy.unpaidExpiryHours;
  const common = { reference: booking.reference, guestName: booking.guest.name, guestPhone: booking.guest.phone ?? "—", guestIdNumber: guestIdNumber ?? "—" };
  const { blocks, unknown } = parseTemplate(
    s.contract.template,
    {
      ...common,
      issueDate: formatDateAr(todayInRiyadh()),
      checkIn: checkIn.ar,
      checkOut: checkOut.ar,
      deposit: formatSAR(deposit),
      total: formatSAR(total),
      // Separate days: {{startDate}} lists the rented days rather than suggesting one continuous period.
      startDate: separate ? bookedDays.map((d) => formatDateAr(d)).join("، ") : formatDateAr(start),
      endDate: formatDateAr(end),
      paymentDeadline: hours ? `${hours} ساعة` : "المدة التي يحددها الطرف الأول",
    },
    {
      bookingDetails: details,
      bankDetails: bankBlock,
      houseRules: listOr(s.houseRules, [{ type: "paragraph", text: "—" }]),
      cancellationPolicy: listOr(policyLines, [{ type: "paragraph", text: "—" }]),
    },
  );
  if (unknown.length) warnings.push(`متغيرات غير معروفة في نص العقد: ${unknown.map((u) => `{{${u}}}`).join("، ")}`);

  // The English side: the same clauses; the bilingual tables appear once (from the Arabic side).
  const { blocks: blocksEn } = parseTemplate(
    s.contract.templateEn,
    {
      ...common,
      issueDate: formatDateEn(todayInRiyadh()),
      checkIn: checkIn.en,
      checkOut: checkOut.en,
      deposit: formatSAREn(deposit),
      total: formatSAREn(total),
      startDate: separate ? bookedDays.map((d) => formatDateEn(d)).join(", ") : formatDateEn(start),
      endDate: formatDateEn(end),
      paymentDeadline: hours ? `${hours} hours` : "the period set by the First Party",
    },
    {
      bookingDetails: [],
      bankDetails: [],
      houseRules: listOr(en.houseRules.length ? en.houseRules : s.houseRules, [{ type: "paragraph", text: "—" }]),
      cancellationPolicy: listOr(policyLinesEn.length ? policyLinesEn : policyLines, [{ type: "paragraph", text: "—" }]),
    },
  );

  return {
    reference: booking.reference,
    guestName: booking.guest.name,
    guestPhone: booking.guest.phone ?? "—",
    blocks,
    bilingual: pairSections(blocks, blocksEn),
    warnings,
  };
}

const isTable = (b: ContractBlock) => b.type === "biTable" || b.type === "biPrices" || b.type === "table" || b.type === "prices";

/** Splits both texts at their clause headings and pairs them in order; tables go after the clause, once. */
export function pairSections(ar: ContractBlock[], en: ContractBlock[]): Contract["bilingual"] {
  const split = (blocks: ContractBlock[]) => {
    const out: ContractBlock[][] = [[]];
    for (const b of blocks) {
      if (b.type === "title") continue;
      if (b.type === "heading" && out.at(-1)!.length > 0) out.push([]);
      out.at(-1)!.push(b);
    }
    return out;
  };
  const a = split(ar);
  const e = split(en);
  const sections: BilingualSection[] = Array.from({ length: Math.max(a.length, e.length) }, (_, i) => ({
    ar: (a[i] ?? []).filter((b) => !isTable(b)),
    en: (e[i] ?? []).filter((b) => !isTable(b)),
    tables: (a[i] ?? []).filter(isTable),
  })).filter((x) => x.ar.length || x.en.length || x.tables.length);
  const title = (blocks: ContractBlock[], fallback: string) => {
    const t = blocks.find((b) => b.type === "title");
    return t && t.type === "title" ? t.text : fallback;
  };
  return { titleAr: title(ar, "عقد حجز"), titleEn: title(en, "Booking contract"), sections };
}
