import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import PendingNotice from "./PendingNotice";
import type { SiteContent } from "../content/types";
import { useLang } from "../lib/i18n";

export default function ContactDetails({ site }: { site: SiteContent }) {
  const { tr } = useLang();
  const { phone, whatsapp, email, mapUrl } = site.contact;
  const hasAny = phone || whatsapp || email;
  const row = "flex items-center gap-3";
  return (
    <div className="space-y-4">
      <p className={row}>
        <MapPin aria-hidden className="size-5 text-jood-gold" />
        {site.general.location.district}{tr("، ", ", ")}{site.general.location.city} — {site.general.location.country}
        {mapUrl && (
          <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-jood-gold underline-offset-4">
            {tr("الموقع على الخريطة", "Location on the map")}
          </a>
        )}
      </p>
      {phone && (
        <a href={`tel:${phone}`} className={row} dir="ltr">
          <Phone aria-hidden className="size-5 text-jood-gold" />
          {phone}
        </a>
      )}
      {whatsapp && (
        <a href={`https://wa.me/${whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className={row}>
          <MessageCircle aria-hidden className="size-5 text-jood-gold" />
          {tr("واتساب", "WhatsApp")}
        </a>
      )}
      {email && (
        <a href={`mailto:${email}`} className={row}>
          <Mail aria-hidden className="size-5 text-jood-gold" />
          {email}
        </a>
      )}
      {!hasAny && <PendingNotice>{tr("بيانات التواصل (الهاتف وواتساب والبريد) قيد الإعداد وستُضاف قريبًا.", "Contact details (phone, WhatsApp and email) will be added soon.")}</PendingNotice>}
    </div>
  );
}
