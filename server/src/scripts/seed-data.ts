import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/** المرافق المعتمدة من المالك (لا مسبح). */
export const initialAmenities = [
  { slug: "tent", nameEn: "Floor tent", capacityTextEn: "14 people", noteEn: null, name: "الخيمة الأرضية", capacityText: "14 شخصًا", capacityMax: 14, note: null, icon: "tent" },
  { slug: "majlis", nameEn: "Majlis (sitting room)", capacityTextEn: "12 to 15 people", noteEn: null, name: "المجلس", capacityText: "12 إلى 15 شخصًا", capacityMax: 15, note: null, icon: "majlis" },
  { slug: "dining", nameEn: "Dining table", capacityTextEn: "8 people", noteEn: null, name: "طاولة الطعام", capacityText: "8 أشخاص", capacityMax: 8, note: null, icon: "dining" },
  { slug: "outdoor-1", nameEn: "First outdoor seating area", capacityTextEn: "12 to 18 people", noteEn: null, name: "الجلسة الخارجية الأولى", capacityText: "12 إلى 18 شخصًا", capacityMax: 18, note: null, icon: "outdoor" },
  { slug: "outdoor-2", nameEn: "Second outdoor seating area", capacityTextEn: "8 people", noteEn: null, name: "الجلسة الخارجية الثانية", capacityText: "8 أشخاص", capacityMax: 8, note: null, icon: "outdoor" },
  { slug: "kitchen", nameEn: "Kitchen", capacityTextEn: null, noteEn: "Fully equipped", name: "المطبخ", capacityText: null, capacityMax: null, note: "متكامل", icon: "kitchen" },
  { slug: "restrooms", nameEn: "Restrooms", capacityTextEn: null, noteEn: "Two", name: "دورات المياه", capacityText: null, capacityMax: null, note: "العدد: 2", icon: "restroom" },
  { slug: "volleyball", nameEn: "Volleyball court", capacityTextEn: null, noteEn: "Available", name: "ملعب كرة الطائرة", capacityText: null, capacityMax: null, note: "متوفر", icon: "volleyball" },
  { slug: "coffee", nameEn: "Coffee corner", capacityTextEn: null, noteEn: "Available", name: "ركن القهوة", capacityText: null, capacityMax: null, note: "متوفر", icon: "coffee" },
  { slug: "kids", nameEn: "Outdoor play area for children", capacityTextEn: null, noteEn: "Available", name: "الألعاب الخارجية للأطفال", capacityText: null, capacityMax: null, note: "متوفرة", icon: "kids" },
  { slug: "wifi", nameEn: "Internet", capacityTextEn: null, noteEn: "High speed", name: "الإنترنت", capacityText: null, capacityMax: null, note: "عالي السرعة", icon: "wifi", category: "SERVICE" as const },
];

/**
 * Inserts the approved initial data. Idempotent and non-destructive: it only creates what is
 * missing, so it never overwrites changes the owner made from the admin panel.
 * No partial-booking parts or part prices are created — the owner defines those.
 */
export async function seedInitialData(db: Db) {
  await db.amenity.createMany({
    data: initialAmenities.map((a, i) => ({ ...a, sortOrder: (i + 1) * 10 })),
    skipDuplicates: true,
  });

  let full = await db.bookingResource.findFirst({ where: { kind: "FULL" } });
  if (!full) {
    full = await db.bookingResource.create({
      data: { slug: "full", name: "الاستراحة كاملة", nameEn: "Entire rest house", kind: "FULL", sortOrder: 0 },
    });
    const amenities = await db.amenity.findMany({ select: { id: true } });
    await db.resourceAmenity.createMany({
      data: amenities.map((a) => ({ resourceId: full!.id, amenityId: a.id })),
      skipDuplicates: true,
    });
    await db.pricingRule.createMany({
      data: [
        { resourceId: full.id, kind: "WEEKDAY", label: "الأحد إلى الأربعاء", daysOfWeek: [0, 1, 2, 3], price: 950 },
        { resourceId: full.id, kind: "WEEKDAY", label: "الخميس إلى السبت", daysOfWeek: [4, 5, 6], price: 1200 },
      ],
    });
  }
  return full;
}
