import { Router } from "express";
import { authRouter } from "../modules/auth/auth.routes.js";

export const healthRouter = Router();
healthRouter.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok" });
});

export const apiRouter = Router();
apiRouter.use("/auth", authRouter);
