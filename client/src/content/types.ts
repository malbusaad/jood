/** Shapes returned by GET /api/public/site. All values are editable by the owner. */

export type AmenityIconName = string;

export interface Amenity {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** نص السعة كما اعتمده المالك، مثل «12 إلى 15 شخصًا» */
  capacityText: string | null;
  note: string | null;
  nameEn?: string | null;
  descriptionEn?: string | null;
  capacityTextEn?: string | null;
  noteEn?: string | null;
  icon: AmenityIconName;
  /** مرفق أو خدمة */
  category?: "FACILITY" | "SERVICE";
  available: boolean;
}

export interface Faq {
  q: string;
  a: string;
}

export interface GalleryImage {
  url: string;
  alt: string;
  amenityId: string | null;
}

export interface SiteContent {
  general: {
    name: string;
    tagline: string;
    welcome: string;
    description: string;
    location: { district: string; city: string; country: string };
  };
  stay: { checkIn: string; checkOut: string };
  houseRules: string[];
  faqs: Faq[];
  contact: { phone: string | null; whatsapp: string | null; email: string | null; mapUrl: string | null };
  gathern: { url: string | null; notice: string };
  cancellationPolicy: { text: string | null };
  ticker: {
    enabled: boolean;
    items: { id: string; text: string; active: boolean }[];
    secondsPerItem: number;
    direction: "rtl" | "ltr";
    mobile: "animate" | "static";
  };
  tourismLicense: { enabled: boolean; licenseNumber: string | null; text: string; logoUrl: string | null };
  amenities: Amenity[];
  /** English versions of the owner's texts (settings «المحتوى بالإنجليزية»). */
  contentEn?: ContentEn;
  /** السعر الأساسي للاستراحة كاملة: 0 = الأحد ... 6 = السبت (null = لا يوجد سعر معتمد) */
  weekdayPrices: (number | null)[];
  media: { logoUrl: string | null; iconUrl?: string | null; heroImageUrl: string | null; videoUrl: string | null; video?: { kind: "iframe" | "file"; src: string } | null; gallery: GalleryImage[] };
}

export interface ContentEn {
  general: SiteContent["general"];
  houseRules: string[];
  faqs: Faq[];
  cancellationPolicy: string | null;
  gathernNotice: string;
  tourismLicenseText: string;
  ticker: Record<string, string>;
}

export interface CalendarDay {
  date: string;
  price: number | null;
  available: boolean;
}

export interface BookingOption {
  id: string;
  name: string;
  nameEn?: string | null;
  kind: "FULL" | "PART";
  description: string | null;
  descriptionEn?: string | null;
  amenities: string[];
  amenitiesEn?: string[];
  available: boolean;
  total: number | null;
  reason: string | null;
}

export interface QuoteLine {
  date: string;
  resourceId: string;
  resourceName: string;
  price: string;
  ruleKind?: "WEEKDAY" | "SEASON" | "SPECIAL";
  ruleLabel?: string | null;
}

export interface AppliedDiscount {
  code: string;
  amount: number;
}

export type Quote =
  | {
      available: true;
      lines: QuoteLine[];
      /** مبلغ الحجز قبل الخصم */
      subtotal?: number;
      discount?: AppliedDiscount | null;
      discountError?: string | null;
      /** مبلغ الحجز بعد الخصم */
      total: number;
      deposit: number;
      payable: number;
      endDate: string;
      paymentOptions?: { depositPlan: { percent: number; upfront: number } | null; balanceDueHours: number };
    }
  | { available: false; reason: string };

export interface BookingReceipt {
  reference: string;
  status: string;
  startDate: string;
  endDate: string;
  items: string[];
  lines: QuoteLine[];
  subtotal?: number;
  discount?: AppliedDiscount | null;
  total: number;
  deposit: number;
  payable: number;
  paymentPlan?: PaymentPlan;
  depositTiming?: DepositTiming;
  /** مبلغ الحجز المطلوب مقدمًا */
  upfront?: number;
  /** المطلوب تحويله الآن لتأكيد الحجز */
  dueNow?: number;
  balanceDueHours?: number;
  bank: { bankName: string | null; accountHolder: string | null; iban: string | null; instructions: string | null } | null;
}

export type PaymentPlan = "FULL" | "DEPOSIT";
export type DepositTiming = "WITH_FIRST_PAYMENT" | "BEFORE_CHECKIN";
