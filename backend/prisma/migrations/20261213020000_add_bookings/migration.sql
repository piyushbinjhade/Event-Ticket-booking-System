CREATE TYPE "BookingStatus" AS ENUM ('CONFIRMED', 'CANCELLED');

CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "tickets" INTEGER NOT NULL,
    "ticketPricePaise" INTEGER NOT NULL,
    "totalPricePaise" INTEGER NOT NULL,
    "bookedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "BookingStatus" NOT NULL DEFAULT 'CONFIRMED',

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Booking_tickets_positive" CHECK ("tickets" > 0),
    CONSTRAINT "Booking_ticketPricePaise_nonnegative" CHECK ("ticketPricePaise" >= 0),
    CONSTRAINT "Booking_totalPricePaise_nonnegative" CHECK ("totalPricePaise" >= 0),
    CONSTRAINT "Booking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Booking_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "Booking_userId_bookedAt_idx" ON "Booking"("userId", "bookedAt");
CREATE INDEX "Booking_eventId_status_idx" ON "Booking"("eventId", "status");
