import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { bookingsController } from "./bookings.controller.js";

export const bookingsRouter = Router();
bookingsRouter.use(authenticate);
bookingsRouter.get("/me", bookingsController.listMine);
bookingsRouter.post("/:id/cancel", bookingsController.cancel);
