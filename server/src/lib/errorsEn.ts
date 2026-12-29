import type { Request } from "express";

/**
 * English versions of the messages a guest can meet on the public site and guest portal.
 * The server keeps writing Arabic; when the visitor uses the English site (X-Lang: en) the
 * message is translated here before it is sent. Anything not listed stays Arabic.
 */
const EXACT: Record<string, string> = {
  "البيانات المدخلة غير صحيحة": "Some of the details entered are not valid",
  "اختر ما تريد حجزه": "Choose what you would like to book",
  "بعض ما اخترته غير متاح للحجز": "Some of what you chose is not available to book",
  "الأجزاء المختارة لا يمكن حجزها معًا": "The selected options cannot be booked together",
  "الاستراحة كاملة تشمل كل الأجزاء؛ لا تحتاج إلى اختيار أجزاء معها": "The entire rest house already includes everything; no other option is needed with it",
  "لا يمكن الحجز في تاريخ سابق": "Dates in the past cannot be booked",
  "عذرًا، حُجز أحد هذه الأيام للتو. اختر يومًا آخر.": "Sorry, one of these days was just booked. Please choose another day.",
  "عذرًا، حُجز هذا الموعد للتو. اختر تاريخًا آخر.": "Sorry, this date was just booked. Please choose another date.",
  "تغيّرت إعدادات الأجزاء منذ الطلب؛ راجع الإتاحة قبل التأكيد": "The booking options have changed; please check availability again",
  "الحجز غير متاح حاليًا": "Booking is not available at the moment",
  "خيار العربون غير متاح حاليًا": "The deposit option is not available at the moment",
  "يجب الموافقة على الشروط والتعليمات": "Please accept the terms and house rules",
  "رقم الجوال مطلوب": "A mobile number is required",
  "رقم الجوال غير صحيح": "The mobile number is not valid",
  "رقم الهوية أو الإقامة 10 أرقام ويبدأ بـ 1 أو 2": "The National ID or Iqama number is 10 digits and starts with 1 or 2",
  "اكتب الاسم الثلاثي (الاسم واسم الأب واسم العائلة)": "Please write your full name (first name, father's name and family name)",
  "كود الخصم غير صحيح أو غير مفعّل": "This discount code is not valid or not active",
  "كود الخصم بأحرف إنجليزية وأرقام (3 إلى 30)": "Discount codes use English letters and numbers (3 to 30)",
  "انتهت صلاحية كود الخصم": "This discount code has expired",
  "كود الخصم لم تبدأ صلاحيته بعد": "This discount code is not active yet",
  "انتهت الاستخدامات المتاحة لكود الخصم": "This discount code has been fully used",
  "استخدمت كود الخصم هذا من قبل": "You have already used this discount code",
  "كود الخصم لا ينطبق على الأيام المختارة": "This discount code does not apply to the selected days",
  "كود الخصم هذا للحجز الكامل للاستراحة فقط": "This discount code is for booking the entire rest house only",
  "محاولات كثيرة لكود الخصم، حاول لاحقًا": "Too many discount code attempts; please try again later",
  "عدد كبير من الطلبات، حاول لاحقًا": "Too many requests; please try again later",
  "عدد كبير من الطلبات، حاول لاحقًا أو تواصل معنا مباشرة": "Too many requests; please try again later or contact us directly",
  "يجب أن يكون تاريخ النهاية بعد البداية": "The end date must be after the start date",
  "النطاق الأقصى 62 يومًا": "The maximum range is 62 days",
  "الرابط غير صحيح": "This link is not valid",
  "انتهت صلاحية هذا الرابط. تواصل معنا إذا احتجت المساعدة.": "This link has expired. Please contact us if you need help.",
  "انتهى موعد هذا الحجز": "This booking has ended",
  "الحجز غير موجود": "Booking not found",
  "غير موجود": "Not found",
  "المسار غير موجود": "Not found",
  "العنصر غير موجود": "Not found",
  "صيغة JSON غير صحيحة": "Invalid request",
  "حجم الطلب كبير": "The request is too large",
  "حدث خطأ غير متوقع": "Something went wrong. Please try again.",
};

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^عدد الأيام من 1 إلى (\d+)$/, (m) => `You can book from 1 to ${m[1]} days`],
  [/^يمكن الحجز حتى (\d+) يومًا مقدمًا$/, (m) => `Bookings can be made up to ${m[1]} days in advance`],
  [/غير متاح حاليًا \(/, () => "One of the selected options is not available at the moment"],
  [/يُحجز أيام .* فقط/, () => "This option can only be booked on certain weekdays; the selected day is for the entire rest house only"],
  [/ضمن موسم — للحجز الكامل فقط$/, () => "The selected day is in a season; only the entire rest house can be booked"],
  [/غير متاح للحجز يوم/, () => "One of the selected options is not available on one of the chosen days"],
  [/(^| )محجوز يوم /, () => "One of the chosen days is already booked"],
  [/^الحد الأدنى لاستخدام كود الخصم (\d+) ريال$/, (m) => `This discount code needs a booking of at least SAR ${m[1]}`],
];

export function errorToEnglish(message: string): string {
  const exact = EXACT[message];
  if (exact) return exact;
  for (const [re, make] of PATTERNS) {
    const m = message.match(re);
    if (m) return make(m);
  }
  return message;
}

/** The English site sends X-Lang: en; everything else stays Arabic. */
export function wantsEnglish(req: Request): boolean {
  return String(req.headers["x-lang"] ?? "").toLowerCase() === "en";
}

export function localizeError(req: Request, message: string): string {
  return wantsEnglish(req) ? errorToEnglish(message) : message;
}
