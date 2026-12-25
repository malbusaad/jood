-- Check-in moves to 3:00 PM (15:00). Only the check-in time changes; check-out stays as stored.
UPDATE "site_settings"
SET "value" = jsonb_set("value"::jsonb, '{checkIn}', '"15:00"'), "updated_at" = NOW()
WHERE "key" = 'stay' AND "value"::jsonb ? 'checkIn';

-- The check-in FAQ answer, Arabic and English, where it still says the old time.
UPDATE "site_settings"
SET "value" = replace("value"::text, 'الدخول الساعة 2:00 ظهرًا', 'الدخول الساعة 3:00 عصرًا')::jsonb, "updated_at" = NOW()
WHERE "key" = 'faqs' AND "value"::text LIKE '%الدخول الساعة 2:00 ظهرًا%';

UPDATE "site_settings"
SET "value" = replace("value"::text, 'Check-in is at 2:00 PM', 'Check-in is at 3:00 PM')::jsonb, "updated_at" = NOW()
WHERE "key" = 'contentEn' AND "value"::text LIKE '%Check-in is at 2:00 PM%';
