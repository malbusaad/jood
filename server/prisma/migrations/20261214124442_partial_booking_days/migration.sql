-- AlterTable
ALTER TABLE "booking_resources" ADD COLUMN     "available_weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
