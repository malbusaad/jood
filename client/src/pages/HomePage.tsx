import { Link } from "react-router";
import { ArrowLeft, Clock, MapPin, Moon } from "lucide-react";
import Pattern from "../components/Pattern";
import Reveal from "../components/Reveal";
import SectionHeading from "../components/SectionHeading";
import AmenityGrid from "../components/AmenityGrid";
import PricingCards from "../components/PricingCards";
import GalleryGrid from "../components/GalleryGrid";
import VideoBlock from "../components/VideoBlock";
import ContactDetails from "../components/ContactDetails";
import TourismLicense from "../components/TourismLicense";
import { useSiteContent } from "../hooks/useSiteContent";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatTimeAr } from "../lib/format";
import { useLang } from "../lib/i18n";

function MoreLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="group inline-flex items-center gap-2 text-jood-green underline decoration-jood-gold/60 underline-offset-8 transition hover:decoration-jood-gold"
    >
      {children}
      <ArrowLeft aria-hidden className="size-4 transition group-hover:-translate-x-1 ltr:rotate-180 ltr:group-hover:translate-x-1" />
    </Link>
  );
}

export default function HomePage() {
  usePageTitle();
  const site = useSiteContent();
  const { tr } = useLang();

  const facts = [
    { Icon: MapPin, label: tr("الموقع", "Location"), value: `${site.general.location.district}${tr("، ", ", ")}${site.general.location.city}` },
    { Icon: Clock, label: tr("الدخول", "Check-in"), value: formatTimeAr(site.stay.checkIn) },
    { Icon: Moon, label: tr("الخروج", "Check-out"), value: formatTimeAr(site.stay.checkOut) },
  ];

  return (
    <>
      <TourismLicense license={site.tourismLicense} />
      {/* الواجهة الرئيسية */}
      <section className="relative isolate overflow-hidden bg-jood-green-950 text-jood-beige">
        {site.media.heroImageUrl ? (
          <>
            <img
              src={site.media.heroImageUrl}
              alt=""
              fetchPriority="high"
              className="absolute inset-0 -z-20 size-full object-cover"
            />
            <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-l ltr:bg-gradient-to-r from-jood-green-950/90 via-jood-green-950/60 to-transparent" />
          </>
        ) : (
          <>
            <div
              aria-hidden
              className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_70%_20%,var(--color-jood-green-800),var(--color-jood-green-950)_70%)]"
            />
            <Pattern className="-z-10 text-jood-gold" opacity={0.07} />
          </>
        )}
        <div className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-6xl flex-col justify-center px-4 py-20">
          <Reveal>
            <p className="text-sm tracking-[0.3em] text-jood-gold">{site.general.tagline}</p>
          </Reveal>
          <Reveal delay={100}>
            <h1 className="mt-5 max-w-3xl text-5xl leading-[1.15] font-semibold sm:text-7xl">{site.general.welcome}</h1>
          </Reveal>
          <Reveal delay={200}>
            <p className="mt-6 max-w-xl text-lg leading-9 text-jood-beige/80">{site.general.description}</p>
          </Reveal>
          <Reveal delay={300}>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link
                to="/booking"
                className="rounded-full bg-jood-gold px-8 py-3.5 font-medium text-jood-green-950 transition hover:bg-jood-gold-light"
              >
                {tr("احجز الآن", "Book now")}
              </Link>
              <Link
                to="/amenities"
                className="rounded-full border border-jood-gold/60 px-8 py-3.5 transition hover:bg-white/5"
              >
                {tr("استكشف الاستراحة", "Explore the rest house")}
              </Link>
            </div>
          </Reveal>
          <Reveal delay={400}>
            <dl className="mt-16 grid max-w-2xl grid-cols-3 gap-4 border-t border-white/10 pt-8">
              {facts.map(({ Icon, label, value }) => (
                <div key={label}>
                  <dt className="flex items-center gap-2 text-xs text-jood-beige/60">
                    <Icon aria-hidden className="size-4 text-jood-gold" strokeWidth={1.5} />
                    {label}
                  </dt>
                  <dd className="mt-1 font-display text-base sm:text-lg">{value}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </section>

      {/* المرافق */}
      <section className="mx-auto max-w-6xl px-4 py-24">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionHeading eyebrow={tr("المرافق", "Amenities")} title={tr("كل ما تحتاجه لجمعة مريحة", "Everything you need for a relaxed gathering")}>
            {tr("جلسات داخلية وخارجية تتسع لمختلف المناسبات، مع مطبخ متكامل ومساحات للعب.", "Indoor and outdoor seating for every kind of occasion, with a fully equipped kitchen and space to play.")}
          </SectionHeading>
          <MoreLink to="/amenities">{tr("جميع المرافق", "All amenities")}</MoreLink>
        </div>
        <div className="mt-12">
          <AmenityGrid amenities={site.amenities.slice(0, 6)} />
        </div>
      </section>

      {/* الأسعار */}
      <section className="bg-white/50 py-24">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 lg:grid-cols-2">
          <div>
            <SectionHeading eyebrow={tr("الأسعار", "Prices")} title={tr("أسعار واضحة", "Clear prices")}>
              {tr("أسعار حجز الاستراحة كاملة لليوم. يظهر لك السعر النهائي وتفاصيله قبل إرسال طلب الحجز.", "Daily prices for the entire rest house. You will see the final price and its breakdown before you send a booking request.")}
            </SectionHeading>
            <div className="mt-10">
              <PricingCards weekdayPrices={site.weekdayPrices} />
            </div>
            <div className="mt-8">
              <MoreLink to="/booking">{tr("الأسعار والحجز", "Prices & booking")}</MoreLink>
            </div>
          </div>
          {/* التقويم يظهر في صفحة الحجز فقط */}
          <div className="flex flex-col justify-center rounded-3xl bg-jood-green-950 p-8 text-jood-beige sm:p-10">
            <p className="text-sm tracking-[0.2em] text-jood-gold">{tr("الإتاحة والحجز", "Availability & booking")}</p>
            <h2 className="mt-3 text-3xl font-semibold">{tr("اختر اليوم المناسب لك", "Choose the day that suits you")}</h2>
            <p className="mt-4 leading-8 text-jood-beige/80">
              {tr("اطّلع على الأيام المتاحة وسعر كل يوم، واختر الاستراحة كاملة أو جزءًا منها، من صفحة الحجز.", "See the available days and the price of each one, and book the entire rest house or part of it, from the booking page.")}
            </p>
            <div className="mt-8">
              <Link
                to="/booking"
                className="inline-block rounded-full bg-jood-gold px-8 py-3.5 font-medium text-jood-green-950 transition hover:bg-jood-gold-light"
              >
                {tr("احجز الآن", "Book now")}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* الصور */}
      <section className="mx-auto max-w-6xl px-4 py-24">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionHeading eyebrow={tr("الصور والفيديو", "Photos & video")} title={tr("لمحات من الاستراحة", "A glimpse of the rest house")} />
          <MoreLink to="/gallery">{tr("المعرض كاملًا", "Full gallery")}</MoreLink>
        </div>
        {site.media.video && (
          <Reveal className="mt-12">
            <VideoBlock url={site.media.videoUrl} poster={site.media.heroImageUrl} video={site.media.video} />
          </Reveal>
        )}
        <div className="mt-12">
          <GalleryGrid images={site.media.gallery.slice(0, 6)} />
        </div>
      </section>

      {/* التواصل */}
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-24 lg:grid-cols-2">
        <div>
          <SectionHeading eyebrow={tr("تواصل معنا", "Contact us")} title={tr("يسعدنا استقبالكم", "We look forward to welcoming you")} />
          <div className="mt-8">
            <ContactDetails site={site} />
          </div>
        </div>
        <div className="rounded-3xl bg-jood-green p-10 text-jood-beige">
          <h3 className="font-display text-3xl font-semibold">{tr("جاهز لحجز يومك؟", "Ready to book your day?")}</h3>
          <p className="mt-3 leading-8 text-jood-beige/75">{tr("اختر التاريخ والمرافق التي تناسبك وأرسل طلب الحجز.", "Choose the date and the spaces that suit you, then send your booking request.")}</p>
          <Link
            to="/booking"
            className="mt-8 inline-block rounded-full bg-jood-gold px-8 py-3.5 font-medium text-jood-green-950 transition hover:bg-jood-gold-light"
          >
            {tr("احجز الآن", "Book now")}
          </Link>
        </div>
      </section>
    </>
  );
}
