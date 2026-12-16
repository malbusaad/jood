import PageHeader from "../components/PageHeader";
import ContactDetails from "../components/ContactDetails";
import MediaPlaceholder from "../components/MediaPlaceholder";
import { useSiteContent } from "../hooks/useSiteContent";
import { useLang } from "../lib/i18n";

export default function ContactPage() {
  const { tr } = useLang();
  const site = useSiteContent();
  return (
    <>
      <PageHeader title={tr("تواصل معنا", "Contact us")}>{tr("لأي استفسار عن الحجز أو المرافق، يسعدنا تواصلكم.", "For any question about booking or the amenities, we are happy to hear from you.")}</PageHeader>
      <section className="mx-auto grid max-w-6xl gap-12 px-4 py-16 lg:grid-cols-2">
        <ContactDetails site={site} />
        <MediaPlaceholder label={tr("خريطة الموقع قريبًا", "Map coming soon")} className="aspect-[4/3]" />
      </section>
    </>
  );
}
