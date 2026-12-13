import { Router } from "express";
import { authRouter } from "../modules/auth/auth.routes.js";
import { eventsRouter } from "../modules/events/events.routes.js";
import { bookingsRouter } from "../modules/bookings/bookings.routes.js";

export const healthRouter = Router();
healthRouter.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok" });
});

export const apiRouter = Router();
apiRouter.use("/auth", authRouter);
apiRouter.use("/events", eventsRouter);
apiRouter.use("/bookings", bookingsRouter);
