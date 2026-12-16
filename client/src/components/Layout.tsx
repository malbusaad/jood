import { Suspense, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { MessageCircle } from "lucide-react";
import LogoSlot from "./LogoSlot";
import ScrollToTop from "./ScrollToTop";
import NewsTicker from "./NewsTicker";
import { useSiteContent } from "../hooks/useSiteContent";
import { publicPages } from "../routes";
import { LangToggle, useLang } from "../lib/i18n";

const headerLinks = publicPages.filter((p) =>
  ["/", "/amenities", "/gallery", "/booking", "/faq", "/contact"].includes(p.path),
);

export default function Layout() {
  const [open, setOpen] = useState(false);
  const site = useSiteContent();
  const { tr } = useLang();
  const { pathname } = useLocation();
  const showBar = pathname !== "/booking";
  const wa = site.contact.whatsapp
    ? `https://wa.me/${site.contact.whatsapp}?text=${encodeURIComponent(tr(`السلام عليكم، أرغب بالاستفسار عن حجز ${site.general.name}`, `Hello, I would like to ask about booking ${site.general.name}`))}`
    : null;

  return (
    <div className="flex min-h-dvh flex-col">
      <ScrollToTop />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:rounded-md focus:bg-jood-gold focus:px-4 focus:py-2 focus:text-jood-green-950">
        {tr("انتقل إلى المحتوى", "Skip to content")}
      </a>
      <NewsTicker ticker={site.ticker} />
      <header className="sticky top-0 z-40 border-b border-white/5 bg-jood-green-950/90 text-jood-beige backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link to="/" onClick={() => setOpen(false)}>
            <LogoSlot />
          </Link>

          <nav className="hidden items-center gap-6 lg:flex" aria-label={tr("التنقل الرئيسي", "Main navigation")}>
            {headerLinks.map((p) => (
              <NavLink
                key={p.path}
                to={p.path}
                end
                className={({ isActive }) =>
                  `text-sm transition-colors hover:text-jood-gold ${isActive ? "text-jood-gold" : ""}`
                }
              >
                {tr(p.label, p.labelEn)}
              </NavLink>
            ))}
            <Link
              to="/booking"
              className="rounded-full bg-jood-gold px-5 py-2 text-sm font-medium text-jood-green-950 transition hover:bg-jood-gold-light"
            >
              {tr("احجز الآن", "Book now")}
            </Link>
            <LangToggle />
          </nav>

          <div className="flex items-center gap-2 lg:hidden">
          <LangToggle />
          <button
            type="button"
            className="rounded-md p-2"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? tr("إغلاق القائمة", "Close menu") : tr("فتح القائمة", "Open menu")}
            onClick={() => setOpen((v) => !v)}
          >
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.5">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
          </div>
        </div>

        {open && (
          <nav id="mobile-nav" className="border-t border-white/10 px-4 pb-4 lg:hidden" aria-label={tr("التنقل", "Navigation")}>
            {publicPages.map((p) => (
              <NavLink
                key={p.path}
                to={p.path}
                end
                onClick={() => setOpen(false)}
                className="block py-2 text-sm hover:text-jood-gold"
              >
                {tr(p.label, p.labelEn)}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      <main id="main" className={`flex-1 ${showBar ? "pb-20 lg:pb-0" : ""}`}>
        <Suspense fallback={<div className="min-h-[60dvh]" aria-busy="true" />}>
          <Outlet />
        </Suspense>
      </main>

      {/* Phones: booking is always one tap away. */}
      {showBar && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-jood-gold/20 bg-jood-green-950/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-md gap-2">
            <Link to="/booking" className="flex-1 rounded-full bg-jood-gold py-3 text-center font-medium text-jood-green-950">
              {tr("احجز الآن", "Book now")}
            </Link>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={tr("استفسار عبر واتساب", "Ask on WhatsApp")} className="grid size-12 place-items-center rounded-full border border-jood-gold/50 text-jood-gold">
                <MessageCircle aria-hidden className="size-5" />
              </a>
            )}
          </div>
        </div>
      )}

      <footer className="bg-jood-green-950 text-jood-beige/80">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:grid-cols-2">
          <div>
            <LogoSlot className="text-jood-beige" />
            <p className="mt-3 text-sm">
              {site.general.location.district}{tr("، ", ", ")}{site.general.location.city} — {site.general.location.country}
            </p>
          </div>
          <nav className="grid grid-cols-2 gap-2 text-sm" aria-label={tr("روابط التذييل", "Footer links")}>
            {publicPages.map((p) => (
              <Link key={p.path} to={p.path} className="hover:text-jood-gold">
                {tr(p.label, p.labelEn)}
              </Link>
            ))}
          </nav>
        </div>
        <p className="border-t border-white/10 py-4 text-center text-xs">
          © {new Date().getFullYear()} {site.general.name}
        </p>
      </footer>
    </div>
  );
}
