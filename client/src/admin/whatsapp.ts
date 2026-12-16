import type { BookingDetail } from "./types";
import { formatDateAr } from "../lib/format";
import { money, nightsBetween } from "./ui";

/** Opens WhatsApp on the guest's chat; without a number, WhatsApp asks which chat to use. */
export function waLink(phone: string | null, text?: string) {
  return `https://wa.me/${(phone ?? "").replace(/\D/g, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

const sarEn = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const moneyEn = (v: string | number) => `SAR ${sarEn.format(Number(v))}`;
const dateEn = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

/** Ready-made WhatsApp messages for each step of the owner's flow, in the guest's language. */
export function waMessages(b: BookingDetail) {
  if (b.guestLanguage === "EN") return waMessagesEn(b);
  const name = b.guest.name.split(" ")[0];
  const what = [...new Map(b.items.map((i) => [i.resource.id, i.resource.name])).values()].join("، ");
  const days = nightsBetween(b.startDate, b.endDate);
  const when = `${formatDateAr(b.startDate)}${days > 1 ? ` (${days} أيام)` : ""}`;
  const amounts = `مبلغ الحجز ${money(b.totalAmount)}${Number(b.depositAmount) > 0 ? ` + تأمين ${money(b.depositAmount)} يُسترد بعد المغادرة` : ""}`;
  const total = Number(b.totalAmount);
  // The deposit asked for: the agreed one if set, otherwise half the booking amount.
  const deposit = b.payment?.plan === "DEPOSIT" ? Number(b.payment.upfrontAmount) : Math.round(total / 2);
  const ps = b.payment;
  const bookingLeft = Number(ps?.bookingRemaining ?? total - Number(b.paid));
  const depositLeft = Number(ps?.depositRemaining ?? 0);
  const leftParts = [
    bookingLeft > 0 ? `المتبقي من مبلغ الحجز ${money(bookingLeft)}` : null,
    depositLeft > 0 ? `التأمين ${money(depositLeft)} (يُسترد بعد المغادرة)` : null,
  ].filter(Boolean);
  return [
    {
      key: "deposit",
      label: "المطالبة بدفع العربون",
      text: `مرحبًا ${name}، معك استراحة الجود بخصوص طلب الحجز رقم ${b.reference}.\n${what} — ${when}.\n${amounts}.\nلتأكيد الحجز نرجو تحويل العربون ${money(deposit)} وإرسال صورة الإيصال هنا، ويتأكد الحجز مباشرة بعد وصوله.`,
    },
    {
      key: "contract",
      label: "إرسال العقد",
      text: `مرحبًا ${name}، وصلنا العربون لحجزك رقم ${b.reference} — ${when}، شكرًا لك.\nأرفقت لك عقد الحجز للاطلاع والاحتفاظ به.`,
    },
    {
      key: "balance",
      label: "المطالبة بالمتبقي والتأمين",
      text: `مرحبًا ${name}، نذكّرك بسداد ${leftParts.join(" و")}${leftParts.length > 1 ? `، بإجمالي ${money(bookingLeft + depositLeft)}` : ""} لحجزك رقم ${b.reference} قبل موعد الدخول، وإرسال صورة الإيصال هنا. بعد وصوله يصلك رابط الدخول والتعليمات.`,
    },
  ];
}

/** The same messages in English, for guests who chose English. The labels stay Arabic for the owner. */
function waMessagesEn(b: BookingDetail) {
  const name = b.guest.name.split(" ")[0];
  const what = [...new Map(b.items.map((i) => [i.resource.id, i.resource.nameEn || (i.resource.kind === "FULL" ? "Entire rest house" : i.resource.name)])).values()].join(", ");
  const days = nightsBetween(b.startDate, b.endDate);
  const when = `${dateEn(b.startDate)}${days > 1 ? ` (${days} days)` : ""}`;
  const amounts = `Booking amount ${moneyEn(b.totalAmount)}${Number(b.depositAmount) > 0 ? ` + security deposit ${moneyEn(b.depositAmount)}, refunded after departure` : ""}`;
  const total = Number(b.totalAmount);
  const deposit = b.payment?.plan === "DEPOSIT" ? Number(b.payment.upfrontAmount) : Math.round(total / 2);
  const ps = b.payment;
  const bookingLeft = Number(ps?.bookingRemaining ?? total - Number(b.paid));
  const depositLeft = Number(ps?.depositRemaining ?? 0);
  const leftParts = [
    bookingLeft > 0 ? `the remaining booking amount of ${moneyEn(bookingLeft)}` : null,
    depositLeft > 0 ? `the security deposit of ${moneyEn(depositLeft)} (refunded after departure)` : null,
  ].filter(Boolean);
  return [
    {
      key: "deposit",
      label: "المطالبة بدفع العربون",
      text: `Hello ${name}, this is Al Jood Rest House about your booking request ${b.reference}.\n${what} — ${when}.\n${amounts}.\nTo confirm the booking, please transfer the deposit of ${moneyEn(deposit)} and send a photo of the receipt here. The booking is confirmed as soon as it arrives.`,
    },
    {
      key: "contract",
      label: "إرسال العقد",
      text: `Hello ${name}, we have received the deposit for your booking ${b.reference} — ${when}. Thank you.\nPlease find attached your booking contract (Arabic and English) for your records.`,
    },
    {
      key: "balance",
      label: "المطالبة بالمتبقي والتأمين",
      text: `Hello ${name}, a kind reminder to pay ${leftParts.join(" and ")}${leftParts.length > 1 ? `, ${moneyEn(bookingLeft + depositLeft)} in total,` : ""} for your booking ${b.reference} before check-in, and to send a photo of the receipt here. Once it arrives you will receive your entry link and instructions.`,
    },
  ];
}

/** The portal link in the guest's language: an English guest's link opens the portal in English. */
export function portalUrl(b: Pick<BookingDetail, "guestLanguage">, url: string) {
  return b.guestLanguage === "EN" ? `${url}${url.includes("?") ? "&" : "?"}lang=en` : url;
}

/** Message carrying the guest's private portal link, in the guest's language. */
export function waPortalMessage(b: BookingDetail, url: string) {
  const name = b.guest.name.split(" ")[0];
  if (b.guestLanguage === "EN") {
    // The link opens the portal in English (the guest can still switch to Arabic there).
    const link = portalUrl(b, url);
    return `Hello ${name}, welcome to Al Jood Rest House.\nYour booking number is ${b.reference}.\nThis is your private link, with your booking details and the house instructions. Your door code and Wi-Fi details appear in it on the day you arrive:\n${link}\nThis link is for you only; please do not share it.`;
  }
  return `أهلًا ${name}، حياك الله في استراحة الجود.\nرقم حجزك ${b.reference}.\nهذا رابطك الخاص، وفيه تفاصيل الحجز والتعليمات، ويظهر فيه رمز الدخول والواي فاي يوم وصولك:\n${url}\nالرابط خاص بك، فلا تشاركه مع غيرك.`;
}
