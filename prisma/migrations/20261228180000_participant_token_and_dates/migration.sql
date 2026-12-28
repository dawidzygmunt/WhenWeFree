-- Calendar dates have no time or time zone. Existing values are midnight UTC,
-- so the cast keeps the original day.
ALTER TABLE "Event" ALTER COLUMN "startDate" SET DATA TYPE DATE,
ALTER COLUMN "endDate" SET DATA TYPE DATE;

ALTER TABLE "Availability" ALTER COLUMN "date" SET DATA TYPE DATE;

-- NULL marks participants created before edit tokens existed.
ALTER TABLE "Participant" ADD COLUMN "editTokenHash" TEXT;
