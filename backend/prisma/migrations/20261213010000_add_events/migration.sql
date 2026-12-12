CREATE TABLE "Event" (
    "id" UUID NOT NULL,
    "eventCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "ticketPricePaise" INTEGER NOT NULL,
    "totalSeats" INTEGER NOT NULL,
    "availableSeats" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Event_ticketPricePaise_nonnegative" CHECK ("ticketPricePaise" >= 0),
    CONSTRAINT "Event_totalSeats_positive" CHECK ("totalSeats" > 0),
    CONSTRAINT "Event_availableSeats_bounds" CHECK ("availableSeats" >= 0 AND "availableSeats" <= "totalSeats")
);

CREATE UNIQUE INDEX "Event_eventCode_key" ON "Event"("eventCode");

CREATE INDEX "Event_startsAt_deletedAt_idx" ON "Event"("startsAt", "deletedAt");
