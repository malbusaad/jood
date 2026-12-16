import { lazy, Suspense } from "react";
import { Landmark } from "lucide-react";
import PageHeader from "../components/PageHeader";
import SectionHeading from "../components/SectionHeading";
import GathernCard from "../components/GathernCard";
import PricingCards from "../components/PricingCards";
import { useSiteContent } from "../hooks/useSiteContent";
import { useLang } from "../lib/i18n";

const BookingForm = lazy(() => import("../components/BookingForm"));

const steps = [
  "اختر التاريخ وعدد الأيام.",
  "اختر الاستراحة كاملة أو الأجزاء المتاحة.",
  "راجع السعر النهائي وتفاصيله.",
  "أدخل بياناتك وأرسل الطلب، واحصل على رقم الطلب.",
  "يتواصل معك المالك عبر واتساب لتأكيد التفاصيل وإرسال العقد.",
  "حوّل المبلغ، ويتأكد الحجز بعد تحقق المالك من وصوله.",
];

const stepsEn = [
  "Choose the date and number of days.",
  "Choose the entire rest house or one of the available parts.",
  "Review the final price and its breakdown.",
  "Enter your details and send the request; you will get a request number.",
  "The owner contacts you on WhatsApp to confirm the details and send the contract.",
  "Transfer the amount; the booking is confirmed once the owner sees it has arrived.",
];

export default function BookingPage() {
  const { tr, en } = useLang();
  const site = useSiteContent();
  return (
    <>
      <PageHeader title={tr("الأسعار والحجز", "Prices & booking")}>{tr("اختر يومك وشاهد سعره مباشرة، واحجز الاستراحة كاملة أو أجزاء منها حسب الإتاحة.", "Pick your day and see its price right away. Book the entire rest house, or part of it when available.")}</PageHeader>
      <section className="mx-auto max-w-6xl px-4 pt-8">
        <PricingCards weekdayPrices={site.weekdayPrices} compact />
        <p className="mt-2 text-xs text-jood-ink/60">{tr("لحجز الاستراحة كاملة لليوم. سعر كل يوم ظاهر تحته في التقويم، وقد يختلف في المواسم والمناسبات.", "For the entire rest house per day. Each day's price is shown under it in the calendar and may differ in seasons and holidays.")}</p>
      </section>
      <section className="mx-auto grid max-w-6xl gap-10 px-4 pt-6 pb-12 lg:grid-cols-[1fr_22rem]">
        <Suspense fallback={<div className="h-96 rounded-3xl border border-jood-green/10 bg-white/60" aria-busy="true" />}>
          <BookingForm />
        </Suspense>

        <aside className="space-y-8">
          <div>
            <SectionHeading title={tr("خطوات الحجز", "How booking works")} />
            <ol className="mt-6 space-y-3">
              {(en ? stepsEn : steps).map((s, i) => (
                <li key={s} className="flex items-start gap-3 text-sm">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-jood-green font-display text-xs text-jood-gold">{i + 1}</span>
                  <span className="pt-1 leading-6">{s}</span>
                </li>
              ))}
            </ol>
          </div>
          <details className="rounded-3xl border border-jood-green/15 bg-white/80 p-6">
            <summary className="cursor-pointer font-display text-lg font-semibold text-jood-green">{tr("ملاحظات على الأسعار", "Notes on prices")}</summary>
            <ul className="mt-3 list-disc space-y-2 ps-5 text-sm leading-7 text-jood-ink/75">
              <li>{tr("الأسعار أعلاه لحجز الاستراحة كاملة لليوم، وسعر كل يوم ظاهر تحته في التقويم.", "The prices above are for the entire rest house per day; each day's price is shown under it in the calendar.")}</li>
              <li>{tr("قد تختلف الأسعار في المواسم والإجازات والتواريخ الخاصة.", "Prices may differ in seasons, holidays and special dates.")}</li>
              <li>{tr("يمكن حجز بعض أجزاء الاستراحة بصورة مستقلة، بأسعار تظهر عند اختيارها.", "Some parts of the rest house can be booked on their own, at prices shown when you choose them.")}</li>
              <li>{tr("يظهر لك السعر النهائي وتفصيله بوضوح قبل إرسال طلب الحجز.", "You will see the final price and its breakdown clearly before sending your booking request.")}</li>
              <li>{tr("الحجز عبر منصة جاذر إن قد تُطبق عليه رسوم إضافية من المنصة.", "Bookings through the Gathern platform may carry extra platform fees.")}</li>
            </ul>
          </details>
          <div className="rounded-3xl border border-jood-green/15 bg-white/80 p-6">
            <Landmark aria-hidden className="size-6 text-jood-gold" strokeWidth={1.25} />
            <h3 className="mt-3 font-display text-xl font-semibold text-jood-green">{tr("التحويل البنكي", "Bank transfer")}</h3>
            <p className="mt-2 text-sm leading-7 text-jood-ink/75">
              {tr("تظهر لك بيانات التحويل بعد إرسال طلب الحجز. يتحقق المالك من وصول المبلغ يدويًا، ثم يتأكد الحجز.", "The transfer details appear after you send your booking request. The owner checks that the amount has arrived, then the booking is confirmed.")}
            </p>
          </div>
          <GathernCard gathern={site.gathern} />
        </aside>
      </section>
    </>
  );
}
