import { Router } from "express";
import { authenticate, requireAdmin } from "../../middleware/authenticate.js";
import { eventsController } from "./events.controller.js";
import { bookingsController } from "../bookings/bookings.controller.js";

export const eventsRouter = Router();
eventsRouter.use(authenticate);

// Keep search ahead of any event-id route so "search" is never treated as an ID.
eventsRouter.get("/search", eventsController.search);
eventsRouter.get("/", eventsController.list);
eventsRouter.post("/", requireAdmin, eventsController.create);
eventsRouter.post("/:id/book", bookingsController.create);
eventsRouter.put("/:id", requireAdmin, eventsController.update);
eventsRouter.delete("/:id", requireAdmin, eventsController.softDelete);
eventsRouter.post("/:id/add-seats", requireAdmin, eventsController.addSeats);
