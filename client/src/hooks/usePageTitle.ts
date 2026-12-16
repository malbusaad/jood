import { useEffect } from "react";
import { currentLang } from "../lib/i18n";

export function usePageTitle(title?: string) {
  useEffect(() => {
    const en = currentLang() === "en";
    const site = en ? "Al Jood Rest House" : "استراحة الجود";
    document.title = title ? `${title} | ${site}` : en ? "Al Jood Rest House | Al-Aziziyah, Khobar" : "استراحة الجود | Jood Rest";
  }, [title]);
}
