import express from "express";
import { apiRouter, healthRouter } from "./routes/index.js";
import { errorHandler } from "./middleware/error-handler.js";

export const app = express();

app.use(express.json());
app.use(healthRouter);
app.use("/api", apiRouter);
app.use(errorHandler);
