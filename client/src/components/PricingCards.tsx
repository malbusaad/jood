import PendingNotice from "./PendingNotice";
import { groupWeekdayPrices } from "../lib/pricing";
import { useLang } from "../lib/i18n";

const numberFmt = new Intl.NumberFormat("en-US");

export default function PricingCards({ weekdayPrices, compact = false }: { weekdayPrices: (number | null)[]; compact?: boolean }) {
  const { tr } = useLang();
  const groups = groupWeekdayPrices(weekdayPrices);
  if (groups.length === 0) return <PendingNotice>{tr("الأسعار قيد التحديث.", "Prices are being updated.")}</PendingNotice>;
  // A slim one-line version for the booking page, so the calendar stays near the top on phones.
  if (compact) {
    return (
      <ul aria-label={tr("أسعار الاستراحة كاملة لليوم", "Daily prices for the entire rest house")} className="flex flex-wrap gap-2">
        {groups.map(({ label, price }) => {
          return (
            <li key={label} className="flex items-center gap-2 rounded-full border border-jood-green/15 bg-white/80 px-4 py-2 text-sm">
              <span>{label}</span>
              <strong className="font-display text-base text-jood-green">{numberFmt.format(price)}</strong>
              <span className="text-jood-ink/60">{tr("ريال", "SAR")}</span>
            </li>
          );
        })}
      </ul>
    );
  }
  const top = Math.max(...groups.map((g) => g.price));

  return (
    <div className={`grid gap-5 ${groups.length > 1 ? "sm:grid-cols-2" : ""}`}>
      {groups.map(({ label, price }) => {
        const featured = groups.length > 1 && price === top;
        return (
          <div
            key={label}
            // An odd last card (e.g. a third price) takes the full row instead of leaving a gap.
            className={`relative overflow-hidden rounded-3xl p-8 sm:[&:last-child:nth-child(odd)]:col-span-2 ${
              featured
                ? "bg-jood-green text-jood-beige shadow-xl shadow-jood-green/20"
                : "border border-jood-green/15 bg-white/80 text-jood-ink"
            }`}
          >
            <p className={`text-sm ${featured ? "text-jood-beige/70" : "text-jood-ink/60"}`}>{tr("حجز الاستراحة كاملة", "Entire rest house")}</p>
            <h3 className="mt-1 font-display text-xl font-semibold">{label}</h3>
            <p className="mt-6 flex items-baseline gap-2">
              <span className={`font-display text-5xl font-semibold ${featured ? "text-jood-gold" : "text-jood-green"}`}>
                {numberFmt.format(price)}
              </span>
              <span className="text-sm">{tr("ريال / اليوم", "SAR / day")}</span>
            </p>
          </div>
        );
      })}
    </div>
  );
}
