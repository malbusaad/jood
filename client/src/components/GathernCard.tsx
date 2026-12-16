import { ExternalLink } from "lucide-react";
import PendingNotice from "./PendingNotice";
import type { SiteContent } from "../content/types";
import { useLang } from "../lib/i18n";

export default function GathernCard({ gathern }: { gathern: SiteContent["gathern"] }) {
  const { tr } = useLang();
  return (
    <div className="rounded-3xl border border-jood-green/15 bg-white/80 p-6 sm:p-8">
      <h3 className="font-display text-2xl font-semibold text-jood-green">{tr("الحجز عبر جاذر إن", "Book on Gathern")}</h3>
      <p className="mt-3 leading-8 text-jood-ink/75">{gathern.notice}</p>
      {gathern.url ? (
        <a
          href={gathern.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-6 inline-flex items-center gap-2 rounded-full border border-jood-green px-6 py-3 text-jood-green transition hover:bg-jood-green hover:text-jood-beige"
        >
          {tr("الانتقال إلى جاذر إن", "Go to Gathern")}
          <ExternalLink aria-hidden className="size-4" />
        </a>
      ) : (
        <PendingNotice className="mt-6">{tr("رابط صفحة الاستراحة على جاذر إن قيد الإعداد وسيُضاف قريبًا.", "The Gathern page link will be added soon.")}</PendingNotice>
      )}
    </div>
  );
}
