import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";

import { CONTRACT_TEMPLATE } from "./contract-template.js";
import { CONTRACT_TEMPLATE_EN } from "./contract-template-en.js";
import { DEFAULT_WA_MESSAGES, WA_KINDS, unknownVariables } from "../services/waTemplates.js";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "الوقت بصيغة HH:mm");
const nullableUrl = z.url().max(500).nullable();
const text = (max: number) => z.string().trim().min(1).max(max);
/** Saudi/international phone in digits only, e.g. 9665XXXXXXXX */
export const phoneSchema = z
  .string()
  .transform((v) => asciiDigits(v).replace(/[\s\-+()]/g, ""))
  .transform((v) => (v.startsWith("05") && v.length === 10 ? `966${v.slice(1)}` : v))
  .pipe(z.string().regex(/^\d{9,15}$/, "رقم الجوال غير صحيح"));

/** Converts Arabic-Indic / Persian digits to ASCII, so "١٠٢٣" and "1023" are the same. */
export function asciiDigits(v: string): string {
  return v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Saudi national ID (starts with 1) or Iqama (starts with 2): 10 digits. */
export const nationalIdSchema = z
  .string()
  .transform((v) => asciiDigits(v).replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^[12]\d{9}$/, "رقم الهوية أو الإقامة 10 أرقام ويبدأ بـ 1 أو 2"));

/** Full (three-part) name, e.g. «محمد عبدالله الدوسري». */
export const fullNameSchema = z
  .string()
  .transform((v) => v.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .max(120)
      .refine((v) => v.split(" ").filter((w) => w.length >= 2).length >= 3, "اكتب الاسم الثلاثي (الاسم واسم الأب واسم العائلة)"),
  );

/**
 * Every site setting: its schema, its initial value, and whether it may be sent to the public site.
 * Private settings (bank details, guest portal codes, notification config, contract) are only
 * readable by admins, or by a guest through their own booking/portal endpoints.
 *
 * Initial values are those approved by the owner; anything not yet provided is null.
 */
export const settingDefinitions = {
  general: {
    public: true,
    schema: z.object({
      name: text(120),
      tagline: text(120),
      welcome: text(200),
      description: text(1000),
      location: z.object({ district: text(80), city: text(80), country: text(80) }),
    }),
    initial: {
      name: "استراحة الجود",
      tagline: "العزيزية · الخبر",
      welcome: "أهلًا بكم في استراحة الجود",
      description:
        "مساحة هادئة تجمع العائلة والأصدقاء، بجلسات داخلية وخارجية ومطبخ متكامل وملعب وألعاب للأطفال، في أجواء راقية ومريحة.",
      location: { district: "العزيزية", city: "الخبر", country: "المملكة العربية السعودية" },
    },
  },
  stay: {
    public: true,
    schema: z.object({ checkIn: hhmm, checkOut: hhmm }),
    initial: { checkIn: "14:00", checkOut: "04:00" },
  },
  houseRules: {
    public: true,
    schema: z.array(text(300)).max(50),
    initial: [
      "المحافظة على نظافة الاستراحة.",
      "تسليم الاستراحة بحالة جيدة.",
      "يتحمل المستأجر قيمة الأضرار الناتجة عن الاستخدام.",
      "عدم استخدام الاستراحة في أنشطة مخالفة للأنظمة أو الآداب العامة.",
      "عدم إزعاج الجيران.",
      "عدم استخدام مكبرات الصوت في المناطق الخارجية.",
      "عدم اصطحاب الحيوانات.",
      "منع التدخين داخل الغرف والملاحق.",
      "إبقاء الأبواب مغلقة لحماية الغرف وأجهزة التكييف من الحشرات.",
      "إطفاء الأنوار وإغلاق الأبواب عند المغادرة.",
      "المحافظة على الأجهزة والمرافق.",
      "الالتزام بتعليمات السلامة.",
    ],
  },
  faqs: {
    public: true,
    schema: z.array(z.object({ q: text(300), a: text(2000) })).max(50),
    initial: [
      { q: "ما أوقات الدخول والخروج؟", a: "الدخول الساعة 2:00 ظهرًا، والخروج الساعة 4:00 فجر اليوم التالي." },
      {
        q: "كم سعر حجز الاستراحة كاملة؟",
        a: "950 ريالًا لليوم من الأحد إلى الأربعاء، و1,200 ريال لليوم من الخميس إلى السبت. قد تختلف الأسعار في المواسم والتواريخ الخاصة، ويظهر لك السعر النهائي قبل إرسال طلب الحجز.",
      },
      {
        q: "هل يمكن حجز جزء من الاستراحة فقط؟",
        a: "نعم، يمكن حجز بعض الأجزاء بصورة مستقلة حسب الإتاحة. يحدد المالك الأجزاء القابلة للحجز المستقل وأسعارها، ويظهر المتاح منها وسعره عند الحجز.",
      },
      {
        q: "ما طرق الدفع المتاحة؟",
        a: "التحويل البنكي، أو الحجز عبر منصة جاذر إن. تظهر بيانات التحويل البنكي بعد إرسال طلب الحجز.",
      },
      {
        q: "متى يتأكد الحجز؟",
        a: "بعد إرسال الطلب يتواصل معك المالك عبر واتساب لتأكيد التفاصيل وإرسال العقد. ويتأكد الحجز بعد أن يتحقق المالك من وصول مبلغ التحويل فعليًا.",
      },
      {
        q: "هل توجد رسوم إضافية عند الحجز عبر جاذر إن؟",
        a: "قد تطبق منصة جاذر إن رسومًا إضافية على السعر الأساسي وفقًا لشروطها، وتُعرض لك على المنصة نفسها.",
      },
      { q: "هل يُسمح باصطحاب الحيوانات؟", a: "لا، لا يُسمح باصطحاب الحيوانات." },
      { q: "هل يُسمح بالتدخين؟", a: "يُمنع التدخين داخل الغرف والملاحق." },
      {
        q: "هل يمكن استخدام مكبرات الصوت؟",
        a: "لا يُسمح باستخدام مكبرات الصوت في المناطق الخارجية، حرصًا على راحة الجيران.",
      },
      {
        q: "هل يتوفر إنترنت؟",
        a: "نعم، يتوفر إنترنت عالي السرعة، وتصلك بيانات الشبكة في رابطك الخاص بعد تأكيد الحجز.",
      },
    ],
  },
  contact: {
    public: true,
    schema: z.object({
      phone: phoneSchema.nullable(),
      whatsapp: phoneSchema.nullable(),
      email: z.email().max(254).nullable(),
      mapUrl: nullableUrl,
    }),
    initial: { phone: null, whatsapp: null, email: null, mapUrl: null },
  },
  gathern: {
    public: true,
    schema: z.object({
      url: nullableUrl.refine((u) => u === null || u.startsWith("https://"), "يجب أن يبدأ الرابط بـ https://"),
      notice: text(500),
    }),
    initial: {
      url: null,
      notice:
        "يمكنك إتمام الحجز عبر منصة جاذر إن، مع العلم بأن رسوم المنصة الإضافية قد تُطبق على السعر الأساسي وفقًا لشروط المنصة.",
    },
  },
  cancellationPolicy: {
    public: true,
    schema: z.object({ text: z.string().trim().max(5000).nullable() }),
    // اعتمدها المالك: استرداد كامل قبل 72 ساعة، تعديل الموعد مرة واحدة، لا استرداد عند عدم الحضور.
    initial: {
      text: [
        "يُسترد مبلغ الحجز كاملًا إذا أُلغي الحجز قبل موعد الدخول بـ 72 ساعة على الأقل.",
        "إذا أُلغي الحجز قبل الموعد بأقل من 72 ساعة، فلا يُسترد مبلغ الحجز.",
        "يُعاد مبلغ التأمين كاملًا في جميع حالات الإلغاء.",
        "يُسمح بتعديل موعد الحجز مرة واحدة فقط، حسب الإتاحة، ويُطبق سعر الموعد الجديد.",
        "إذا لم يحضر المستأجر في موعد الحجز دون إلغاء مسبق، فلا يحق له استرداد مبلغ الحجز.",
      ].join("\n"),
    },
  },
  /** شريط الأخبار المتحرك أعلى الموقع. ترتيب العبارات = ترتيب ظهورها. */
  ticker: {
    public: true,
    schema: z.object({
      enabled: z.boolean(),
      items: z
        .array(z.object({ id: z.string().trim().min(1).max(40), text: text(200), active: z.boolean() }))
        .max(30)
        .refine((items) => new Set(items.map((i) => i.id)).size === items.length, "معرّف العبارة مكرر"),
      /** ثوانٍ لكل عبارة تقريبًا: كلما قلّ الرقم زادت السرعة */
      secondsPerItem: z.number().int().min(3).max(30),
      /** rtl: تتحرك العبارات من اليسار إلى اليمين (مناسب للعربية)، ltr: العكس */
      direction: z.enum(["rtl", "ltr"]),
      /** على الشاشات الصغيرة: animate = متحرك، static = عبارة ثابتة تتبدل */
      mobile: z.enum(["animate", "static"]),
    }),
    // العبارات التي اقترحها المالك.
    initial: {
      enabled: true,
      items: [
        { id: "welcome", text: "أهلًا وسهلًا بكم في استراحة الجود.", active: true },
        { id: "privacy", text: "استمتعوا بأوقاتكم في أجواء من الخصوصية والراحة.", active: true },
        { id: "discover", text: "اكتشفوا مرافقنا وخيارات الحجز.", active: true },
        { id: "offers", text: "عروض ومميزات خاصة لضيوف استراحة الجود.", active: true },
        { id: "book", text: "احجزوا موعدكم الآن.", active: true },
      ],
      secondsPerItem: 8,
      direction: "rtl",
      mobile: "animate",
    },
  },
  /** الفيديو التعريفي: رابط YouTube أو Vimeo (أو رابط ملف ‎.mp4 مباشر) */
  introVideo: {
    public: true,
    schema: z.object({
      url: z
        .url()
        .max(500)
        .refine((u) => u.startsWith("https://"), "يجب أن يبدأ الرابط بـ https://")
        .refine((u) => videoEmbed(u) !== null, "ضع رابط فيديو من YouTube أو Vimeo أو رابط ملف ‎.mp4")
        .nullable(),
    }),
    initial: { url: null },
  },
  /** ترخيص وزارة السياحة: لا يظهر إلا بعد إدخال رقم الترخيص الحقيقي وتفعيله. الشعار يُرفع من لوحة الإدارة. */
  tourismLicense: {
    public: true,
    schema: z
      .object({
        enabled: z.boolean(),
        licenseNumber: z.string().trim().min(1).max(50).nullable(),
        text: text(120),
      })
      .refine((v) => !v.enabled || v.licenseNumber !== null, { message: "أدخل رقم الترخيص قبل إظهار القسم", path: ["licenseNumber"] }),
    initial: { enabled: false, licenseNumber: null, text: "مرخصة من وزارة السياحة" },
  },
  /**
   * المحتوى بالإنجليزية للموقع الإنجليزي وبوابة الضيف والعقد. كل نص فارغ يظهر مكانه النص العربي.
   * ترجمة النصوص المعتمدة بالعربية؛ يعدّلها المالك من الإعدادات.
   */
  contentEn: {
    public: true,
    schema: z.object({
      general: z.object({ name: text(120), tagline: text(120), welcome: text(200), description: text(1000), location: z.object({ district: text(80), city: text(80), country: text(80) }) }),
      houseRules: z.array(text(300)).max(50),
      faqs: z.array(z.object({ q: text(300), a: text(2000) })).max(50),
      cancellationPolicy: z.string().trim().max(5000).nullable(),
      gathernNotice: text(500),
      tourismLicenseText: text(120),
      /** نص كل عبارة في الشريط المتحرك بالإنجليزية، بمعرّف العبارة */
      ticker: z.record(z.string().max(40), z.string().trim().max(200)).default({}),
    }),
    initial: {
      general: {
        name: "Al Jood Rest House",
        tagline: "Al Aziziyah · Al Khobar",
        welcome: "Welcome to Al Jood Rest House",
        description:
          "A quiet place for family and friends, with indoor and outdoor seating, a fully equipped kitchen, a court and play areas for children, in a refined and relaxing setting.",
        location: { district: "Al Aziziyah", city: "Al Khobar", country: "Saudi Arabia" },
      },
      houseRules: [
        "Keep the rest house clean.",
        "Hand the rest house back in good condition.",
        "The tenant bears the cost of any damage caused during the stay.",
        "Do not use the rest house for any activity that breaks the law or public decency.",
        "Do not disturb the neighbours.",
        "Do not use loudspeakers in the outdoor areas.",
        "No pets.",
        "No smoking inside the rooms and annexes.",
        "Keep the doors closed to protect the rooms and air conditioners from insects.",
        "Switch off the lights and close the doors when leaving.",
        "Take care of the appliances and facilities.",
        "Follow the safety instructions.",
      ],
      faqs: [
        { q: "What are the check-in and check-out times?", a: "Check-in is at 2:00 PM and check-out is at 4:00 AM the following day." },
        {
          q: "How much does it cost to book the entire rest house?",
          a: "SAR 950 per day from Sunday to Wednesday, and SAR 1,200 per day from Thursday to Saturday. Prices may differ in seasons and on special dates; you see the final price before sending your booking request.",
        },
        {
          q: "Can I book only part of the rest house?",
          a: "Some facilities can be booked on their own on certain days, outside seasons. What is available and its price appear when you book.",
        },
        {
          q: "How can I pay?",
          a: "By bank transfer, or by booking through the Gathern platform. The bank transfer details appear after you send your booking request.",
        },
        {
          q: "When is my booking confirmed?",
          a: "After you send your request, we contact you on WhatsApp to agree the details and ask for the deposit. The booking is confirmed once the deposit has arrived, and the contract is sent to you.",
        },
        {
          q: "Are there extra fees when booking through Gathern?",
          a: "Gathern may add its own fees to the base price under its terms; they are shown to you on the platform.",
        },
        { q: "Are pets allowed?", a: "No, pets are not allowed." },
        { q: "Is smoking allowed?", a: "Smoking is not allowed inside the rooms and annexes." },
        { q: "Can I use loudspeakers?", a: "Loudspeakers are not allowed in the outdoor areas, out of respect for the neighbours." },
        { q: "Is there internet?", a: "Yes, there is high-speed internet. The Wi-Fi details are in your private link after the booking is confirmed." },
      ],
      cancellationPolicy: [
        "The booking amount is refunded in full if the booking is cancelled at least 72 hours before check-in.",
        "If the booking is cancelled less than 72 hours before check-in, the booking amount is not refunded.",
        "The security deposit is refunded in full in all cancellations.",
        "The booking date may be changed once only, subject to availability, at the price of the new date.",
        "If the tenant does not arrive on the booked date without cancelling in advance, the booking amount is not refunded.",
      ].join("\n"),
      gathernNotice:
        "You can also book through the Gathern platform; note that the platform's own fees may be added to the base price under its terms.",
      tourismLicenseText: "Licensed by the Ministry of Tourism",
      ticker: {
        welcome: "Welcome to Al Jood Rest House.",
        privacy: "Enjoy your time in privacy and comfort.",
        discover: "Discover our facilities and booking options.",
        offers: "Special offers and perks for Al Jood guests.",
        book: "Book your date now.",
      },
    },
  },
  // ─── خاصة ───
  bank: {
    public: false,
    schema: z.object({
      bankName: z.string().trim().max(120).nullable(),
      accountHolder: z.string().trim().max(120).nullable(),
      iban: z
        .string()
        .transform((v) => v.replace(/\s/g, "").toUpperCase())
        .pipe(z.string().regex(/^SA\d{22}$/, "رقم الآيبان السعودي يتكون من SA و22 رقمًا"))
        .nullable(),
      instructions: z.string().trim().max(1000).nullable(),
    }),
    initial: { bankName: null, accountHolder: null, iban: null, instructions: null },
  },
  bookingPolicy: {
    public: false,
    schema: z.object({
      /**
       * ساعات مهلة الدفع بعد أن يحوّل المالك الطلب إلى «بانتظار الدفع» (أي بعد تواصله مع الضيف).
       * الطلبات الجديدة لا تنتهي تلقائيًا قبل تواصل المالك. null = لا ينتهي تلقائيًا.
       */
      unpaidExpiryHours: z.number().int().min(1).max(24 * 30).nullable(),
      /** مبلغ التأمين المسترد ضد الأضرار، بالريال (0 = بلا تأمين) */
      securityDeposit: z.number().min(0).max(100_000),
      /** أقصى عدد أيام مقدمًا يمكن الحجز فيه */
      maxAdvanceDays: z.number().int().min(1).max(730),
      maxNights: z.number().int().min(1).max(30),
      // ─── خيارات الدفع (لها قيم افتراضية حتى لا تضيع إعدادات محفوظة قبل إضافتها) ───
      /** إتاحة خيار العربون للضيف */
      allowDepositPlan: z.boolean().default(true),
      /** نسبة العربون من مبلغ الحجز بعد الخصم */
      depositPercent: z.number().int().min(10).max(90).default(50),
      /** آخر موعد لسداد المتبقي والتأمين: عدد الساعات قبل وقت الدخول. بعده يصل المالكَ تنبيه */
      balanceDueHours: z.number().int().min(1).max(24 * 14).default(24),
      /** أيام الأسبوع (0 = الأحد) التي لا تُحجز فيها إلا الاستراحة كاملة — لا تجزئة */
      fullOnlyWeekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    }),
    initial: {
      unpaidExpiryHours: 15,
      securityDeposit: 500,
      maxAdvanceDays: 365,
      maxNights: 7,
      allowDepositPlan: true,
      depositPercent: 50,
      balanceDueHours: 24,
      fullOnlyWeekdays: [],
    },
  },
  guestPortal: {
    public: false,
    schema: z.object({
      entryCode: z.string().trim().max(50).nullable(),
      wifiName: z.string().trim().max(100).nullable(),
      wifiPassword: z.string().max(100).nullable(),
      departureInstructions: z.array(text(300)).max(30),
      /** تعليمات الوصول (تُرسل مع رمز الدخول) */
      arrivalInstructions: z.string().trim().max(500).nullable().default(null),
      /** بالإنجليزية للضيوف الذين يتحدثون الإنجليزية */
      departureInstructionsEn: z.array(text(300)).max(30).default(["Switch off the lights and close the doors when leaving.", "Hand the rest house back in good condition."]),
      /** ساعات بقاء رابط الضيف صالحًا بعد وقت الخروج */
      linkGraceHours: z.number().int().min(0).max(24 * 14),
      /** متى يظهر رمز الدخول وبيانات الواي فاي في البوابة: يوم الدخول فقط، أو فور فتح الرابط */
      showCodesFrom: z.enum(["CHECKIN_DAY", "IMMEDIATELY"]),
    }),
    initial: {
      entryCode: null,
      // اسم الشبكة كما حدده المالك؛ كلمة المرور لم تُزوَّد بعد.
      wifiName: "ALJOOD",
      wifiPassword: null,
      departureInstructions: [
        "إطفاء الأنوار وإغلاق الأبواب عند المغادرة.",
        "تسليم الاستراحة بحالة جيدة.",
      ],
      linkGraceHours: 12,
      showCodesFrom: "CHECKIN_DAY",
      arrivalInstructions: null,
      departureInstructionsEn: ["Switch off the lights and close the doors when leaving.", "Hand the rest house back in good condition."],
    },
  },
  /** أتمتة رسائل واتساب للضيوف. متوقفة افتراضيًا: لا تُرسل رسالة قبل ربط الحساب واعتماد القوالب وتشغيلها من المالك. */
  whatsappAutomation: {
    public: false,
    schema: z.object({
      /** OFF: لا تُرسل. TEST: تُجهز وتظهر في السجل دون إرسال. LIVE: تُرسل للضيوف */
      mode: z.enum(["OFF", "TEST", "LIVE"]),
      reminderHoursBefore: z.number().int().min(1).max(24 * 7),
      accessHoursBefore: z.number().int().min(1).max(48),
      thankYouHoursAfter: z.number().int().min(0).max(24 * 7),
      messages: z.object(
        Object.fromEntries(
          WA_KINDS.map((k) => [
            k,
            z.object({
              enabled: z.boolean(),
              /** اسم القالب المعتمد في Meta (بأحرف إنجليزية صغيرة وأرقام و _) */
              templateName: z.string().trim().regex(/^[a-z0-9_]{1,512}$/, "اسم القالب بأحرف إنجليزية صغيرة وأرقام و _").nullable(),
              language: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, "رمز اللغة مثل ar أو en_US"),
              text: z
                .string()
                .trim()
                .min(1)
                .max(1024)
                .superRefine((t, ctx) => {
                  const bad = unknownVariables(t);
                  if (bad.length) ctx.addIssue({ code: "custom", message: `متغير غير معروف: ${bad.join("، ")}` });
                }),
            }),
          ]),
        ) as Record<(typeof WA_KINDS)[number], z.ZodObject<{ enabled: z.ZodBoolean; templateName: z.ZodNullable<z.ZodString>; language: z.ZodString; text: z.ZodString }>>,
      ),
    }),
    initial: {
      mode: "OFF",
      reminderHoursBefore: 24,
      accessHoursBefore: 2,
      thankYouHoursAfter: 3,
      messages: Object.fromEntries(
        WA_KINDS.map((k) => [k, { enabled: true, templateName: null, language: "ar", text: DEFAULT_WA_MESSAGES[k].text }]),
      ) as Record<(typeof WA_KINDS)[number], { enabled: boolean; templateName: string | null; language: string; text: string }>,
    },
  },
  doorLock: {
    public: false,
    schema: z.object({
      /** إنشاء رقم باب مؤقت لكل حجز عند تأكيده (TTLock) */
      enabled: z.boolean(),
    }),
    initial: { enabled: false },
  },
  notifications: {
    public: false,
    schema: z.object({
      ownerWhatsapp: phoneSchema.nullable(),
      whatsappEnabled: z.boolean(),
    }),
    initial: { ownerWhatsapp: null, whatsappEnabled: false },
  },
  contract: {
    public: false,
    schema: z.object({
      template: z.string().trim().min(1).max(20000),
      /** النص الإنجليزي للعقد ثنائي اللغة (نفس البنود بنفس الترتيب) */
      templateEn: z.string().trim().min(1).max(20000).default(CONTRACT_TEMPLATE_EN),
    }),
    initial: { template: CONTRACT_TEMPLATE, templateEn: CONTRACT_TEMPLATE_EN },
  },
} as const;

export type SettingKey = keyof typeof settingDefinitions;
export type SettingValue<K extends SettingKey> = z.infer<(typeof settingDefinitions)[K]["schema"]>;

export const settingKeys = Object.keys(settingDefinitions) as SettingKey[];
export const publicSettingKeys = settingKeys.filter((k) => settingDefinitions[k].public);

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(settingDefinitions, key);
}

type Db = PrismaClient | Prisma.TransactionClient;

/** Reads a setting, falling back to its initial value when not stored yet. */
export async function getSetting<K extends SettingKey>(db: Db, key: K): Promise<SettingValue<K>> {
  const row = await db.siteSetting.findUnique({ where: { key } });
  const def = settingDefinitions[key];
  if (!row) return def.initial as SettingValue<K>;
  const parsed = def.schema.safeParse(row.value);
  return (parsed.success ? parsed.data : def.initial) as SettingValue<K>;
}

export async function getSettings<K extends SettingKey>(db: Db, keys: readonly K[]) {
  const rows = await db.siteSetting.findMany({ where: { key: { in: [...keys] } } });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(
    keys.map((k) => {
      const def = settingDefinitions[k];
      const parsed = byKey.has(k) ? def.schema.safeParse(byKey.get(k)) : null;
      return [k, parsed?.success ? parsed.data : def.initial];
    }),
  ) as { [P in K]: SettingValue<P> };
}

/** Turns a YouTube / Vimeo / .mp4 link into what the page shows. null = not a supported video link. */
export function videoEmbed(url: string): { kind: "iframe" | "file"; src: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const id =
    host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" ? (u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] ?? null) : null;
  if (id && /^[\w-]{6,20}$/.test(id)) return { kind: "iframe", src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
  const vimeo = host === "vimeo.com" ? u.pathname.match(/^\/(\d{5,12})/)?.[1] : null;
  if (vimeo) return { kind: "iframe", src: `https://player.vimeo.com/video/${vimeo}` };
  if (/\.mp4$/i.test(u.pathname)) return { kind: "file", src: u.href };
  return null;
}
