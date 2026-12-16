import PageHeader from "../components/PageHeader";
import PendingNotice from "../components/PendingNotice";
import { useLang } from "../lib/i18n";

const sections: { title: string; body: string[] }[] = [
  {
    title: "البيانات التي نجمعها",
    body: [
      "عند طلب الحجز نجمع البيانات اللازمة له فقط: الاسم الثلاثي، ورقم الهوية أو الإقامة (يُحفظ مشفّرًا ويُستخدم في عقد الإيجار فقط)، ورقم الجوال، والبريد الإلكتروني إن قدمته، وتاريخ الحجز والمرافق المطلوبة، وإثبات التحويل إن رفعته.",
    ],
  },
  {
    title: "كيف نستخدم بياناتك",
    body: [
      "نستخدم بياناتك لمعالجة طلب الحجز، والتحقق من الدفع، والتواصل معك بشأن حجزك، وإرسال رابطك الخاص بعد تأكيد الحجز.",
    ],
  },
  {
    title: "حماية البيانات",
    body: [
      "لا تُعرض بيانات الضيوف في أي صفحة عامة.",
      "رابط الضيف الخاص رمز عشوائي لا يمكن تخمينه، ويمكن إلغاؤه، وينتهي الوصول من خلاله بعد انتهاء الحجز.",
      "بيانات الحساب البنكي للاستراحة لا تُنشر في الصفحات العامة، وتظهر فقط لمن أرسل طلب حجز.",
    ],
  },
  {
    title: "مشاركة البيانات",
    body: [
      "لا نبيع بياناتك ولا نشاركها مع جهات تسويقية.",
      "إذا حجزت عبر منصة جاذر إن، فإن بياناتك لدى المنصة تخضع لسياسة الخصوصية الخاصة بها.",
    ],
  },
  {
    title: "التخزين في المتصفح",
    body: [
      "قد يحفظ الموقع تفضيلات بسيطة للواجهة في متصفحك. لا تُحفظ بيانات الحجز أو الدفع في متصفحك.",
    ],
  },
  {
    title: "حقوقك",
    body: ["يمكنك التواصل معنا لطلب الاطلاع على بياناتك أو تصحيحها أو حذفها، ما لم يلزم الاحتفاظ بها لحجز قائم أو لالتزام نظامي."],
  },
];

const sectionsEn: { title: string; body: string[] }[] = [
  {
    title: "The data we collect",
    body: [
      "When you request a booking we collect only what it needs: your full name, your National ID or Iqama number (stored encrypted and used only for the rental contract), your mobile number, your email if you give it, the booking date and the spaces requested, and the transfer receipt if you upload one.",
    ],
  },
  {
    title: "How we use your data",
    body: [
      "We use your data to process your booking request, check your payment, contact you about your booking, and send you your private link once the booking is confirmed.",
    ],
  },
  {
    title: "Protecting your data",
    body: [
      "Guest data is never shown on any public page.",
      "Your private guest link is a random code that cannot be guessed; it can be cancelled, and access through it ends when the booking is over.",
      "The rest house's bank account details are not published on public pages; they are shown only to someone who has sent a booking request.",
    ],
  },
  {
    title: "Sharing data",
    body: [
      "We do not sell your data or share it with marketing companies.",
      "If you book through the Gathern platform, your data there is covered by the platform's own privacy policy.",
    ],
  },
  {
    title: "Browser storage",
    body: [
      "The site may keep simple display preferences (such as your language) in your browser. No booking or payment data is stored in your browser.",
    ],
  },
  {
    title: "Your rights",
    body: ["You can contact us to see, correct or delete your data, unless it must be kept for an existing booking or a legal obligation."],
  },
];

export default function PrivacyPage() {
  const { tr, en } = useLang();
  return (
    <>
      <PageHeader title={tr("سياسة الخصوصية", "Privacy policy")}>{tr("نلتزم بحماية بياناتك واستخدامها فقط لإتمام حجزك.", "We protect your data and use it only to complete your booking.")}</PageHeader>
      <section className="mx-auto max-w-3xl space-y-10 px-4 py-16">
        <PendingNotice>{tr("هذا نص مبدئي يوضح طريقة تعامل الموقع مع البيانات، ويراجعه المالك قبل الإطلاق.", "This is an initial text explaining how the site handles data; the owner reviews it before launch.")}</PendingNotice>
        {(en ? sectionsEn : sections).map((s) => (
          <div key={s.title}>
            <h2 className="font-display text-2xl font-semibold text-jood-green">{s.title}</h2>
            {s.body.map((p) => (
              <p key={p} className="mt-3 leading-8 text-jood-ink/80">
                {p}
              </p>
            ))}
          </div>
        ))}
      </section>
    </>
  );
}
