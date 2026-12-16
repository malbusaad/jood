import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router";
import { CalendarDays, Check, KeyRound, LogOut, MapPin, MessageCircle, Phone, Wifi } from "lucide-react";
import { api, ApiError } from "../api/client";
import Pattern from "../components/Pattern";
import CopyButton from "../components/CopyButton";
import { formatDateAr, formatSAR, formatTimeAr } from "../lib/format";
import { LangProvider, LangToggle, langFromSearch, useLang, type Lang } from "../lib/i18n";

interface Portal {
  siteName: string;
  guestName: string;
  reference: string;
  startDate: string;
  endDate: string;
  checkIn: string;
  checkOut: string;
  items: string[];
  houseRules: string[];
  departureInstructions: string[];
  contact: { phone: string | null; whatsapp: string | null; email: string | null; mapUrl: string | null };
  location: { district: string; city: string; country: string };
  codes: { entryCode: string | null; wifiName: string | null; wifiPassword: string | null } | null;
  codesAvailableOn: string | null;
  /** Money still owed: codes stay hidden until it is paid and verified. */
  paymentPending?: { bookingRemaining: number; depositRemaining: number; dueBy: string | null } | null;
  /** The guest's language, chosen at booking; the page opens in it and can be switched. */
  language?: Lang;
  en?: {
    siteName: string;
    items: string[];
    houseRules: string[];
    departureInstructions: string[];
    location: { district: string; city: string; country: string };
  };
}

function Section({ title, Icon, children }: { title: string; Icon: typeof KeyRound; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl bg-white/90 p-5 shadow-sm">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-jood-green">
        <Icon aria-hidden className="size-5 text-jood-gold" strokeWidth={1.5} /> {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/**
 * The guest's private page, opened from the link the owner sends on WhatsApp after confirmation.
 * It opens in the guest's language (a ?lang= in the link wins) and has an Arabic/English toggle.
 */
export default function GuestPortalPage() {
  const { token } = useParams();
  const [portal, setPortal] = useState<Portal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlLang = langFromSearch(useLocation().search);
  const en = urlLang === "en";

  useEffect(() => {
    document.title = en ? "Your booking | Al Jood Rest House" : "حجزك | استراحة الجود";
    // Keep the private link out of search engines and referrers.
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    api<Portal>(`/api/guest/${encodeURIComponent(token ?? "")}`, en ? { headers: { "X-Lang": "en" } } : {})
      .then(setPortal)
      .catch((e) => setError(e instanceof ApiError ? e.message : en ? "Could not connect; please try again" : "تعذر الاتصال، حاول مرة أخرى"));
    return () => meta.remove();
  }, [token, en]);

  if (error) {
    return (
      <div className="grid min-h-dvh place-items-center bg-jood-green-950 px-6 text-center text-jood-beige">
        <div>
          <p className="font-display text-2xl">{en ? "Al Jood Rest House" : "استراحة الجود"}</p>
          <p className="mt-4 leading-8 text-jood-beige/80" role="alert">{error}</p>
        </div>
      </div>
    );
  }
  if (!portal) return <div className="min-h-dvh bg-jood-green-950" aria-busy="true" aria-label={en ? "Loading" : "جارٍ التحميل"} />;

  return (
    <LangProvider initial={urlLang ?? portal.language ?? "ar"}>
      <PortalView portal={portal} />
    </LangProvider>
  );
}

function PortalView({ portal }: { portal: Portal }) {
  const { tr, en } = useLang();
  useEffect(() => {
    document.title = en ? "Your booking | Al Jood Rest House" : "حجزك | استراحة الجود";
  }, [en]);
  // English texts written by the owner; the Arabic ones stay when there is no English version.
  const p: Portal = en && portal.en
    ? {
        ...portal,
        siteName: portal.en.siteName,
        items: portal.en.items,
        houseRules: portal.en.houseRules,
        departureInstructions: portal.en.departureInstructions,
        location: portal.en.location,
      }
    : portal;
  const firstName = p.guestName.split(" ")[0];
  const wa = p.contact.whatsapp ?? p.contact.phone;
  const hasCodes = p.codes && (p.codes.entryCode || p.codes.wifiName || p.codes.wifiPassword);

  return (
    <div className="min-h-dvh bg-jood-beige pb-10">
      <header className="relative isolate overflow-hidden bg-jood-green-950 px-5 pt-10 pb-16 text-jood-beige">
        <Pattern className="-z-10 text-jood-gold" opacity={0.08} />
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm tracking-[0.25em] text-jood-gold">{p.siteName}</p>
          <LangToggle />
        </div>
        <h1 className="mt-3 font-display text-3xl font-semibold">{tr("أهلًا", "Welcome,")} {firstName}</h1>
        <p className="mt-2 text-jood-beige/75">{tr("حجزك مؤكد، ويسعدنا استقبالك.", "Your booking is confirmed, and we look forward to welcoming you.")}</p>
        <p className="mt-4 text-sm text-jood-beige/60">{tr("رقم الحجز", "Booking number")} <span dir="ltr" className="font-display text-jood-beige">{p.reference}</span></p>
      </header>

      <main className="relative z-10 mx-auto -mt-8 max-w-lg space-y-4 px-4">
        <Section title={tr("موعد الإقامة", "Your stay")} Icon={CalendarDays}>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-2xl bg-jood-beige p-3">
              <dt className="text-jood-ink/55">{tr("الدخول", "Check-in")}</dt>
              <dd className="mt-1 font-medium">{formatDateAr(p.startDate)}</dd>
              <dd className="font-display text-lg text-jood-green">{formatTimeAr(p.checkIn)}</dd>
            </div>
            <div className="rounded-2xl bg-jood-beige p-3">
              <dt className="text-jood-ink/55">{tr("الخروج", "Check-out")}</dt>
              <dd className="mt-1 font-medium">{formatDateAr(p.endDate)}</dd>
              <dd className="font-display text-lg text-jood-green">{formatTimeAr(p.checkOut)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-sm text-jood-ink/70">{tr("المحجوز:", "Booked:")} {p.items.join(tr("، ", ", "))}</p>
        </Section>

        <Section title={tr("الدخول والواي فاي", "Entry and Wi-Fi")} Icon={KeyRound}>
          {p.codes === null && p.paymentPending ? (
            <div className="text-sm leading-7 text-jood-ink/75">
              <p>{tr("يظهر رمز الدخول وبيانات الواي فاي هنا بعد اكتمال السداد والتحقق منه:", "The door code and Wi-Fi details appear here once payment is complete and checked:")}</p>
              <ul className="mt-2 list-inside list-disc">
                {p.paymentPending.bookingRemaining > 0 && <li>{tr("المتبقي من مبلغ الحجز:", "Remaining booking amount:")} {formatSAR(p.paymentPending.bookingRemaining)}</li>}
                {p.paymentPending.depositRemaining > 0 && <li>{tr("مبلغ التأمين (يُسترد بعد المغادرة):", "Security deposit (refunded after departure):")} {formatSAR(p.paymentPending.depositRemaining)}</li>}
              </ul>
              <p className="mt-2">{tr("تواصل معنا عبر واتساب بعد التحويل.", "Please contact us on WhatsApp after the transfer.")}</p>
            </div>
          ) : p.codes === null ? (
            <p className="text-sm leading-7 text-jood-ink/75">{tr("يظهر رمز الدخول وبيانات الواي فاي هنا يوم وصولك،", "The door code and Wi-Fi details appear here on the day you arrive,")} {formatDateAr(p.codesAvailableOn!)}.</p>
          ) : !hasCodes ? (
            <p className="text-sm leading-7 text-jood-ink/75">{tr("سنرسل لك تفاصيل الدخول قبل موعدك.", "We will send you the entry details before your stay.")}</p>
          ) : (
            <dl className="space-y-3">
              {p.codes.entryCode && (
                <div className="rounded-2xl bg-jood-green p-4 text-jood-beige">
                  <dt className="text-xs text-jood-beige/70">{tr("رمز الدخول", "Door code")}</dt>
                  <dd dir="ltr" className="mt-1 flex items-center gap-3" aria-label={en ? `Door code ${p.codes.entryCode} then the # key` : `رمز الدخول ${p.codes.entryCode} ثم زر #`}>
                    <span className="font-display text-3xl tracking-[0.2em] text-jood-gold">{p.codes.entryCode}</span>
                    <span aria-hidden className="grid size-10 place-items-center rounded-lg border-2 border-jood-gold/70 font-display text-2xl text-jood-gold">#</span>
                  </dd>
                  <ol className="mt-3 list-inside list-decimal space-y-1 border-t border-white/10 pt-3 text-sm leading-6 text-jood-beige/85" aria-label={tr("طريقة فتح الباب", "How to open the door")}>
                    <li>{tr("المس لوحة الأرقام في القفل حتى تضيء.", "Touch the keypad on the lock until it lights up.")}</li>
                    <li>{tr("اكتب الرقم", "Enter the code")} <span dir="ltr" className="font-semibold text-jood-gold">{p.codes.entryCode}</span>.</li>
                    <li>{tr("اضغط زر المربع", "Press the")} <span className="font-semibold text-jood-gold">#</span> {tr("لفتح الباب.", "key to open the door.")}</li>
                  </ol>
                </div>
              )}
              {(p.codes.wifiName || p.codes.wifiPassword) && (
                <div className="rounded-2xl bg-jood-beige p-4 text-sm">
                  <div className="flex items-center gap-2 text-jood-ink/60"><Wifi aria-hidden className="size-4" /> {tr("الواي فاي", "Wi-Fi")}</div>
                  {p.codes.wifiName && <div className="mt-2 flex justify-between gap-2"><dt>{tr("الشبكة", "Network")}</dt><dd dir="ltr" className="font-medium">{p.codes.wifiName}</dd></div>}
                  {p.codes.wifiPassword && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <dt>{tr("كلمة المرور", "Password")}</dt>
                      <dd className="flex items-center gap-2"><span dir="ltr" className="font-mono">{p.codes.wifiPassword}</span><CopyButton value={p.codes.wifiPassword} /></dd>
                    </div>
                  )}
                </div>
              )}
            </dl>
          )}
        </Section>

        <Section title={tr("تعليمات الاستراحة", "House rules")} Icon={Check}>
          <ul className="space-y-2 text-sm leading-7">
            {p.houseRules.map((r) => (
              <li key={r} className="flex gap-2"><Check aria-hidden className="mt-1.5 size-3.5 shrink-0 text-jood-gold" />{r}</li>
            ))}
          </ul>
        </Section>

        {p.departureInstructions.length > 0 && (
          <Section title={tr("عند المغادرة", "When you leave")} Icon={LogOut}>
            <ul className="space-y-2 text-sm leading-7">
              {p.departureInstructions.map((r) => (
                <li key={r} className="flex gap-2"><Check aria-hidden className="mt-1.5 size-3.5 shrink-0 text-jood-gold" />{r}</li>
              ))}
            </ul>
          </Section>
        )}

        <Section title={tr("التواصل", "Contact")} Icon={Phone}>
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2"><MapPin aria-hidden className="size-4 text-jood-gold" />{p.location.district}{tr("، ", ", ")}{p.location.city}</p>
            {p.contact.mapUrl && <a href={p.contact.mapUrl} target="_blank" rel="noopener noreferrer" className="block text-jood-green underline">{tr("الموقع على الخريطة", "Location on the map")}</a>}
            {wa && (
              <a href={`https://wa.me/${wa.replace(/\D/g, "")}?text=${encodeURIComponent(en ? `Hello, about my booking ${p.reference}` : `مرحبًا، بخصوص حجزي رقم ${p.reference}`)}`} target="_blank" rel="noopener noreferrer" className="mt-2 flex items-center justify-center gap-2 rounded-full bg-[#1f7a4d] px-5 py-3 text-white">
                <MessageCircle aria-hidden className="size-4" /> {tr("تواصل معنا عبر واتساب", "Contact us on WhatsApp")}
              </a>
            )}
            {p.contact.phone && <a href={`tel:+${p.contact.phone}`} className="flex items-center justify-center gap-2 rounded-full border border-jood-green/25 px-5 py-3 text-jood-green"><Phone aria-hidden className="size-4" /> {tr("اتصال", "Call")}</a>}
          </div>
        </Section>

        <p className="pt-2 text-center text-xs text-jood-ink/50">{tr("هذا الرابط خاص بحجزك، فلا تشاركه مع غيرك.", "This link is for your booking only; please do not share it.")}</p>
      </main>
    </div>
  );
}
