import { useSiteContent } from "../hooks/useSiteContent";
import { useLang } from "../lib/i18n";

/**
 * شعار استراحة الجود. {tr("الشعار", "Logo")} الرسمي لم يُزوَّد بعد، فيظهر مكان مخصص له.
 * لن يُنشأ شعار نهائي دون موافقة المالك؛ يُرفع {tr("الشعار", "Logo")} من لوحة الإدارة.
 */
export default function LogoSlot({ className = "" }: { className?: string }) {
  const { tr } = useLang();
  const { general, media } = useSiteContent();
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      {media.logoUrl ? (
        <img src={media.logoUrl} alt="" className="h-10 w-auto" />
      ) : (
        <span
          className="grid size-10 place-items-center rounded-md border border-dashed border-jood-gold/70 text-[10px] text-jood-gold"
          title={tr("مكان الشعار — بانتظار الشعار الرسمي", "Logo")}
          aria-hidden
        >
          {tr("الشعار", "Logo")}
        </span>
      )}
      <span className="font-display text-xl font-semibold tracking-wide">{general.name}</span>
    </span>
  );
}
