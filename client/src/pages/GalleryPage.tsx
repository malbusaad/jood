import { Link, useSearchParams } from "react-router";
import PageHeader from "../components/PageHeader";
import GalleryGrid from "../components/GalleryGrid";
import VideoBlock from "../components/VideoBlock";
import PendingNotice from "../components/PendingNotice";
import { useSiteContent } from "../hooks/useSiteContent";
import { useLang } from "../lib/i18n";

export default function GalleryPage() {
  const { tr } = useLang();
  const { media, amenities } = useSiteContent();
  const [params] = useSearchParams();
  const selected = params.get("amenity");
  // Only amenities that have photos get a filter chip.
  const withPhotos = amenities.filter((a) => media.gallery.some((g) => g.amenityId === a.id));
  const images = selected ? media.gallery.filter((g) => g.amenityId === selected) : media.gallery;
  const chip = (active: boolean) => `rounded-full px-4 py-1.5 text-sm transition ${active ? "bg-jood-green text-jood-beige" : "bg-white text-jood-ink/75 hover:bg-jood-gold/15"}`;
  return (
    <>
      <PageHeader title={tr("الصور والفيديو", "Photos & video")}>{tr("جولة في الاستراحة ومرافقها.", "A tour of the rest house and its amenities.")}</PageHeader>
      <section className="mx-auto max-w-6xl space-y-8 px-4 py-16">
        {/* The intro video first — the quickest way to see the place — then the photos. */}
        {media.video && !selected && (
          <VideoBlock url={media.videoUrl} poster={media.heroImageUrl} video={media.video} />
        )}
        {media.gallery.length === 0 && <PendingNotice>{tr("صور الاستراحة الحقيقية قيد الإضافة وستظهر هنا قريبًا.", "Photos of the rest house are being added and will appear here soon.")}</PendingNotice>}
        {withPhotos.length > 0 && (
          <nav aria-label={tr("تصفية الصور حسب المرفق", "Filter photos by amenity")} className="flex flex-wrap gap-2">
            <Link to="/gallery" className={chip(!selected)} aria-current={!selected ? "page" : undefined}>{tr("الكل", "All")}</Link>
            {withPhotos.map((a) => (
              <Link key={a.id} to={`/gallery?amenity=${a.id}`} className={chip(selected === a.id)} aria-current={selected === a.id ? "page" : undefined}>
                {a.name}
              </Link>
            ))}
          </nav>
        )}
        <GalleryGrid images={images} placeholders={6} />
        <div className="text-center">
          <Link to="/booking" className="inline-block rounded-full bg-jood-gold px-8 py-3.5 font-medium text-jood-green-950 transition hover:bg-jood-gold-light">{tr("احجز الآن", "Book now")}</Link>
        </div>
      </section>
    </>
  );
}
