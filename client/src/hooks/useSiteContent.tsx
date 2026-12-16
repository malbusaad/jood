import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { SiteContent } from "../content/types";
import { useLang } from "../lib/i18n";

type State = { status: "loading" } | { status: "error"; retry: () => void } | { status: "ready"; site: SiteContent };

const SiteContext = createContext<State>({ status: "loading" });

/** Loads the site content (managed from the admin panel) once for the whole app. */
export function SiteContentProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });

  const load = useCallback(() => {
    setState({ status: "loading" });
    api<SiteContent>("/api/public/site")
      .then((site) => {
        setState({ status: "ready", site });
        applySiteIcon(site.media.iconUrl ?? null);
      })
      .catch(() => setState({ status: "error", retry: load }));
  }, []);

  useEffect(load, [load]);

  return <SiteContext.Provider value={state}>{children}</SiteContext.Provider>;
}

export function useSiteState(): State {
  return useContext(SiteContext);
}

/** Site content for components rendered inside <SiteGate> (content is guaranteed loaded there). */
export function useSiteContent(): SiteContent {
  const state = useContext(SiteContext);
  const { en } = useLang();
  if (state.status !== "ready") throw new Error("useSiteContent used before content loaded");
  return en ? englishSite(state.site) : state.site;
}

const cache = new WeakMap<SiteContent, SiteContent>();

/**
 * The site content with the owner's English texts in place of the Arabic ones.
 * Anything without an English version keeps its Arabic text rather than showing nothing.
 */
export function englishSite(site: SiteContent): SiteContent {
  const hit = cache.get(site);
  if (hit) return hit;
  const e = site.contentEn;
  const out: SiteContent = {
    ...site,
    general: e?.general ?? site.general,
    houseRules: e?.houseRules.length ? e.houseRules : site.houseRules,
    faqs: e?.faqs.length ? e.faqs : site.faqs,
    cancellationPolicy: { text: e?.cancellationPolicy ?? site.cancellationPolicy.text },
    gathern: { ...site.gathern, notice: e?.gathernNotice || site.gathern.notice },
    tourismLicense: { ...site.tourismLicense, text: e?.tourismLicenseText || site.tourismLicense.text },
    ticker: {
      ...site.ticker,
      direction: "ltr",
      items: site.ticker.items.map((i) => ({ ...i, text: e?.ticker[i.id] || i.text })),
    },
    amenities: site.amenities.map((a) => ({
      ...a,
      name: a.nameEn || a.name,
      description: a.descriptionEn ?? a.description,
      capacityText: a.capacityTextEn ?? a.capacityText,
      note: a.noteEn ?? a.note,
    })),
  };
  cache.set(site, out);
  return out;
}

/** Uses the owner's uploaded icon for the browser tab and the phone home screen (default icon otherwise). */
function applySiteIcon(url: string | null) {
  if (!url || typeof document === "undefined") return;
  for (const rel of ["icon", "apple-touch-icon"]) {
    let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement("link");
      link.rel = rel;
      document.head.appendChild(link);
    }
    link.href = url;
    link.removeAttribute("type");
  }
}
