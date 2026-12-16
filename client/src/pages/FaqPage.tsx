import PageHeader from "../components/PageHeader";
import FaqList from "../components/FaqList";
import { useSiteContent } from "../hooks/useSiteContent";
import { useLang } from "../lib/i18n";

export default function FaqPage() {
  const { tr } = useLang();
  const { faqs } = useSiteContent();
  return (
    <>
      <PageHeader title={tr("الأسئلة الشائعة", "Frequently asked questions")}>{tr("إجابات عن أكثر الأسئلة تكرارًا حول الحجز والاستراحة.", "Answers to the most common questions about booking and the rest house.")}</PageHeader>
      <section className="mx-auto max-w-3xl px-4 py-16">
        <FaqList faqs={faqs} />
      </section>
    </>
  );
}
