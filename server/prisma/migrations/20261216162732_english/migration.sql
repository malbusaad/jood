-- CreateEnum
CREATE TYPE "GuestLanguage" AS ENUM ('AR', 'EN');

-- AlterTable
ALTER TABLE "amenities" ADD COLUMN     "capacity_text_en" VARCHAR(80),
ADD COLUMN     "description_en" TEXT,
ADD COLUMN     "name_en" VARCHAR(120),
ADD COLUMN     "note_en" VARCHAR(120);

-- AlterTable
ALTER TABLE "booking_resources" ADD COLUMN     "description_en" TEXT,
ADD COLUMN     "name_en" VARCHAR(120);

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "guest_language" "GuestLanguage" NOT NULL DEFAULT 'AR';

-- English names for the amenities and the full rest house created by the initial setup, only where
-- the Arabic name is still the original one (never translating something the owner renamed).
UPDATE "amenities" a SET "name_en" = v.name_en, "capacity_text_en" = v.cap_en, "note_en" = v.note_en
FROM (VALUES
  ('tent', 'الخيمة الأرضية', 'Floor tent', '14 people', NULL),
  ('majlis', 'المجلس', 'Majlis (sitting room)', '12 to 15 people', NULL),
  ('dining', 'طاولة الطعام', 'Dining table', '8 people', NULL),
  ('outdoor-1', 'الجلسة الخارجية الأولى', 'First outdoor seating area', '12 to 18 people', NULL),
  ('outdoor-2', 'الجلسة الخارجية الثانية', 'Second outdoor seating area', '8 people', NULL),
  ('kitchen', 'المطبخ', 'Kitchen', NULL, 'Fully equipped'),
  ('restrooms', 'دورات المياه', 'Restrooms', NULL, 'Two'),
  ('volleyball', 'ملعب كرة الطائرة', 'Volleyball court', NULL, 'Available'),
  ('coffee', 'ركن القهوة', 'Coffee corner', NULL, 'Available'),
  ('kids', 'الألعاب الخارجية للأطفال', 'Outdoor play area for children', NULL, 'Available'),
  ('wifi', 'الإنترنت', 'Internet', NULL, 'High speed')
) AS v(slug, name_ar, name_en, cap_en, note_en)
WHERE a."slug" = v.slug AND a."name" = v.name_ar AND a."name_en" IS NULL;

UPDATE "booking_resources" SET "name_en" = 'Entire rest house' WHERE "kind" = 'FULL' AND "name_en" IS NULL;
