import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { HttpError, parse, uuidParam } from "../../lib/http.js";
import { audit } from "../../lib/audit.js";

// Defaults apply only when creating; an edit changes only the fields it sends.
const partFields = {
  slug: z.string().regex(/^[a-z0-9-]{2,60}$/, "المعرّف بالإنجليزية الصغيرة والأرقام والشرطة فقط"),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).nullable(),
  /** English name and description for the English site (Arabic is shown when empty). */
  nameEn: z.string().trim().max(120).nullable(),
  descriptionEn: z.string().trim().max(2000).nullable(),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(10000),
  /** المرافق التي يشملها الجزء (المرافق التي لا تنفصل تُجمع في جزء واحد) — أو المستثناة في «الكل ما عدا» */
  amenityIds: z.array(z.uuid()).min(1, "اختر مرفقًا واحدًا على الأقل").max(200),
  /** «الاستراحة كاملة ما عدا…»: amenityIds هي المرافق المستثناة */
  allExcept: z.boolean(),
  /** أيام الأسبوع المتاح فيها الحجز الجزئي (0 = الأحد) */
  availableWeekdays: z.array(z.number().int().min(0).max(6)).max(7),
  /** سعر اليوم الثابت للوحدة */
  price: z.number().min(0).max(100_000).multipleOf(0.01),
};
const partInput = z.object({
  ...partFields,
  description: partFields.description.default(null),
  nameEn: partFields.nameEn.default(null),
  descriptionEn: partFields.descriptionEn.default(null),
  active: partFields.active.default(true),
  sortOrder: partFields.sortOrder.default(0),
  allExcept: partFields.allExcept.default(false),
  availableWeekdays: partFields.availableWeekdays.default([0, 1, 2, 3]),
  price: partFields.price.optional(),
});
const partPatch = z.object(partFields).partial();

const conflictInput = z.object({
  resourceAId: z.uuid(),
  resourceBId: z.uuid(),
  reason: z.string().trim().max(200).nullable().default(null),
});

const include = {
  amenities: { include: { amenity: { select: { id: true, name: true, available: true } } } },
  pricingRules: { orderBy: [{ kind: "asc" as const }, { createdAt: "asc" as const }] },
};

export function resourcesRouter(db: PrismaClient) {
  const router = Router();

  router.get("/", async (_req, res) => {
    const [resources, conflicts] = await Promise.all([
      db.bookingResource.findMany({ include, orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] }),
      db.resourceConflict.findMany({ orderBy: { createdAt: "asc" } }),
    ]);
    res.json({ resources, conflicts });
  });

  // Only parts are created by the owner; the single FULL resource is seeded and cannot be removed.
  router.post("/", async (req, res) => {
    const { amenityIds: chosen, price, ...data } = parse(partInput, req.body);
    const amenityIds = await includedAmenities(db, chosen, data.allExcept);
    const resource = await db.bookingResource.create({
      data: {
        ...data,
        availableWeekdays: [...new Set(data.availableWeekdays)].sort(),
        kind: "PART",
        amenities: { create: amenityIds.map((amenityId) => ({ amenityId })) },
        // The unit's fixed daily price (its availability is set by its days, not by the price).
        ...(price !== undefined ? { pricingRules: { create: { kind: "WEEKDAY", daysOfWeek: [], price } } } : {}),
      },
      include,
    });
    await audit(db, req, { action: "resource.create", entityType: "resource", entityId: resource.id, details: { ...data, amenityIds: chosen } });
    res.status(201).json(resource);
  });

  router.patch("/:id", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { amenityIds: chosen, price, ...data } = parse(partPatch, req.body);
    if (data.availableWeekdays) data.availableWeekdays = [...new Set(data.availableWeekdays)].sort();
    const existing = await db.bookingResource.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, "الجزء غير موجود");
    if (existing.kind === "FULL" && (chosen || data.allExcept !== undefined)) {
      throw new HttpError(400, "الاستراحة كاملة تشمل كل المرافق دائمًا");
    }
    const amenityIds = chosen ? await includedAmenities(db, chosen, data.allExcept ?? existing.allExcept) : undefined;

    const resource = await db.$transaction(async (tx) => {
      if (price !== undefined) {
        if (existing.kind === "FULL") throw new HttpError(400, "أسعار الاستراحة كاملة من صفحة الأسعار");
        await tx.pricingRule.deleteMany({ where: { resourceId: id, kind: "WEEKDAY" } });
        await tx.pricingRule.create({ data: { resourceId: id, kind: "WEEKDAY", daysOfWeek: [], price } });
      }
      if (amenityIds) {
        await tx.resourceAmenity.deleteMany({ where: { resourceId: id } });
        await tx.resourceAmenity.createMany({ data: amenityIds.map((amenityId) => ({ resourceId: id, amenityId })) });
      }
      return tx.bookingResource.update({ where: { id }, data, include });
    });
    await audit(db, req, { action: "resource.update", entityType: "resource", entityId: id, details: { ...data, amenityIds: chosen } });
    res.json(resource);
  });

  router.delete("/:id", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const existing = await db.bookingResource.findUnique({ where: { id }, include: { _count: { select: { bookingItems: true } } } });
    if (!existing) throw new HttpError(404, "الجزء غير موجود");
    if (existing.kind === "FULL") throw new HttpError(400, "لا يمكن حذف الاستراحة كاملة");
    if (existing._count.bookingItems > 0) {
      throw new HttpError(409, "يوجد حجوزات على هذا الجزء. أوقف إتاحته بدل حذفه للحفاظ على السجل.");
    }
    await db.bookingResource.delete({ where: { id } });
    await audit(db, req, { action: "resource.delete", entityType: "resource", entityId: id });
    res.status(204).end();
  });

  // ─── التعارضات الصريحة ───
  router.post("/conflicts", async (req, res) => {
    const { resourceAId, resourceBId, reason } = parse(conflictInput, req.body);
    if (resourceAId === resourceBId) throw new HttpError(400, "اختر جزأين مختلفين");
    const [a, b] = [resourceAId, resourceBId].sort() as [string, string];
    const count = await db.bookingResource.count({ where: { id: { in: [a, b] } } });
    if (count !== 2) throw new HttpError(404, "الجزء غير موجود");
    const existing = await db.resourceConflict.findUnique({ where: { resourceAId_resourceBId: { resourceAId: a, resourceBId: b } } });
    if (existing) throw new HttpError(409, "هذا التعارض مسجل مسبقًا");
    const conflict = await db.resourceConflict.create({ data: { resourceAId: a, resourceBId: b, reason } });
    await audit(db, req, { action: "conflict.create", entityType: "conflict", entityId: conflict.id, details: { a, b, reason } });
    res.status(201).json(conflict);
  });

  router.delete("/conflicts/:id", async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { count } = await db.resourceConflict.deleteMany({ where: { id } });
    if (count === 0) throw new HttpError(404, "التعارض غير موجود");
    await audit(db, req, { action: "conflict.delete", entityType: "conflict", entityId: id });
    res.status(204).end();
  });

  return router;
}

async function assertAmenitiesExist(db: PrismaClient, ids: string[]) {
  const unique = [...new Set(ids)];
  const found = await db.amenity.count({ where: { id: { in: unique } } });
  if (found !== unique.length) throw new HttpError(400, "بعض المرافق المختارة غير موجودة");
}

/** The amenities a part includes: the chosen ones, or — for «الكل ما عدا» — every amenity but the chosen ones. */
async function includedAmenities(db: PrismaClient, chosen: string[], allExcept: boolean) {
  await assertAmenitiesExist(db, chosen);
  if (!allExcept) return [...new Set(chosen)];
  const all = await db.amenity.findMany({ select: { id: true } });
  const included = all.map((a) => a.id).filter((id) => !chosen.includes(id));
  if (included.length === 0) throw new HttpError(400, "لم يبقَ أي مرفق بعد الاستثناء");
  return included;
}
