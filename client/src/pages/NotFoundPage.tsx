import { Link } from "react-router";
import { usePageTitle } from "../hooks/usePageTitle";
import { useLang } from "../lib/i18n";

export default function NotFoundPage() {
  const { tr } = useLang();
  usePageTitle(tr("الصفحة غير موجودة", "Page not found"));
  return (
    <section className="mx-auto max-w-3xl px-4 py-32 text-center">
      <p className="font-display text-6xl text-jood-gold">404</p>
      <h1 className="mt-4 text-3xl font-semibold text-jood-green">{tr("الصفحة غير موجودة", "Page not found")}</h1>
      <Link to="/" className="mt-8 inline-block text-jood-green underline decoration-jood-gold underline-offset-8">
        {tr("العودة إلى الرئيسية", "Back to home")}
      </Link>
    </section>
  );
}
