import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

/**
 * Site language. Arabic is the default; English is chosen with the header toggle or a link
 * ending in ?lang=en (the guest portal link of an English-speaking guest carries it).
 * The owner's admin pages are outside the provider and always stay Arabic.
 */
export type Lang = "ar" | "en";

const KEY = "jood-lang";
let current: Lang = "ar";

/** The language API requests ask for (X-Lang), so server messages come back in it. */
export function currentLang(): Lang {
  return current;
}

function readStored(): Lang | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "en" || v === "ar" ? v : null;
  } catch {
    return null;
  }
}

function store(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* private mode: the choice lasts for this visit only */
  }
}

/** ?lang=en / ?lang=ar in a link. */
export function langFromSearch(search: string): Lang | null {
  const v = new URLSearchParams(search).get("lang");
  return v === "en" || v === "ar" ? v : null;
}

function applyDocument(lang: Lang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
}

interface LangState {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

const LangContext = createContext<LangState>({ lang: "ar", setLang: () => {} });

export function LangProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const { search } = useLocation();
  const [lang, setState] = useState<Lang>(() => {
    const url = langFromSearch(search);
    if (url) store(url);
    return url ?? initial ?? readStored() ?? "ar";
  });
  // Set before children render, so their first requests already ask for the right language.
  current = lang;

  useEffect(() => {
    applyDocument(lang);
  }, [lang]);
  useEffect(
    () => () => {
      current = "ar";
      applyDocument("ar");
    },
    [],
  );

  const setLang = useCallback((l: Lang) => {
    store(l);
    current = l;
    setState(l);
  }, []);

  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  // Switching language redraws the pages, so every text and number follows it.
  return (
    <LangContext.Provider value={value}>
      <Fragment key={lang}>{children}</Fragment>
    </LangContext.Provider>
  );
}

export function useLang() {
  const { lang, setLang } = useContext(LangContext);
  const en = lang === "en";
  /** Picks the text for the current language: tr("احجز الآن", "Book now"). */
  const tr = useCallback((ar: string, english: string) => (en ? english : ar), [en]);
  return { lang, en, setLang, tr };
}

/** Language toggle shown in the header and the guest portal. */
export function LangToggle({ className = "" }: { className?: string }) {
  const { en, setLang } = useLang();
  return (
    <button
      type="button"
      onClick={() => setLang(en ? "ar" : "en")}
      lang={en ? "ar" : "en"}
      aria-label={en ? "التحويل إلى العربية" : "Switch to English"}
      className={`rounded-full border border-jood-gold/40 px-3 py-1 text-xs font-medium text-jood-gold transition hover:bg-jood-gold/10 ${className}`}
    >
      {en ? "عربي" : "English"}
    </button>
  );
}
