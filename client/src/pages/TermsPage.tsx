import { Check } from "lucide-react";
import PageHeader from "../components/PageHeader";
import SectionHeading from "../components/SectionHeading";
import PendingNotice from "../components/PendingNotice";
import { useSiteContent } from "../hooks/useSiteContent";
import { formatTimeAr } from "../lib/format";
import { useLang } from "../lib/i18n";

export default function TermsPage() {
  const { tr } = useLang();
  const site = useSiteContent();
  return (
    <>
      <PageHeader title={tr("الشروط والتعليمات", "Terms & house rules")}>{tr("نرجو قراءة التعليمات التالية قبل الحجز، حرصًا على راحة الجميع.", "Please read the following before booking, for everyone's comfort.")}</PageHeader>
      <section className="mx-auto max-w-4xl space-y-16 px-4 py-16">
        <div>
          <SectionHeading title={tr("أوقات الدخول والخروج", "Check-in and check-out times")} />
          <dl className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-white/80 p-6">
              <dt className="text-sm text-jood-ink/60">{tr("الدخول", "Check-in")}</dt>
              <dd className="mt-1 font-display text-2xl text-jood-green">{formatTimeAr(site.stay.checkIn)}</dd>
            </div>
            <div className="rounded-2xl bg-white/80 p-6">
              <dt className="text-sm text-jood-ink/60">{tr("الخروج", "Check-out")}</dt>
              <dd className="mt-1 font-display text-2xl text-jood-green">{formatTimeAr(site.stay.checkOut)}</dd>
              <dd className="mt-1 text-xs text-jood-ink/60">{tr("من اليوم التالي", "the next day")}</dd>
            </div>
          </dl>
        </div>

        <div>
          <SectionHeading title={tr("تعليمات الاستراحة", "House rules")} />
          <ul className="mt-8 grid gap-3">
            {site.houseRules.map((r) => (
              <li key={r} className="flex items-start gap-3 rounded-2xl bg-white/70 px-5 py-4 leading-7">
                <Check aria-hidden className="mt-1 size-4 shrink-0 text-jood-gold" />
                {r}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <SectionHeading title={tr("الحجز والدفع", "Booking and payment")} />
          <ul className="mt-8 list-disc space-y-3 ps-5 leading-8">
            <li>{tr("إرسال طلب الحجز لا يعني تأكيده.", "Sending a booking request does not mean it is confirmed.")}</li>
            <li>{tr("لا يتأكد الحجز إلا بعد تحقق المالك من وصول مبلغ التحويل فعليًا، ورفع إثبات التحويل وحده لا يكفي.", "A booking is confirmed only once the owner has checked that the transfer has actually arrived; uploading a transfer receipt alone is not enough.")}</li>
            <li>{tr("تظهر بيانات التحويل البنكي بعد إرسال طلب الحجز، ولا تُنشر في الصفحات العامة.", "Bank transfer details appear after you send a booking request and are not published on public pages.")}</li>
            <li>{tr("الحجز عبر منصة جاذر إن يخضع لشروط المنصة، وقد تُطبق عليه رسوم إضافية منها.", "Bookings through Gathern follow the platform's terms and may carry extra platform fees.")}</li>
          </ul>
        </div>

        <div>
          <SectionHeading title={tr("الإلغاء والاسترداد", "Cancellation and refunds")} />
          {site.cancellationPolicy.text ? (
            <p className="mt-8 whitespace-pre-line leading-8">{site.cancellationPolicy.text}</p>
          ) : (
            <PendingNotice className="mt-8">{tr("سياسة الإلغاء والاسترداد يحددها المالك وستُضاف هنا.", "The cancellation and refund policy is set by the owner and will be added here.")}</PendingNotice>
          )}
        </div>
      </section>
    </>
  );
}
