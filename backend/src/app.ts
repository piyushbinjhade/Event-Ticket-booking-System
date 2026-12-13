import express from "express";
import cors from "cors";
import { apiRouter, healthRouter } from "./routes/index.js";
import { errorHandler } from "./middleware/error-handler.js";

export const app = express();

app.use(cors({
  origin: (requestOrigin, callback) => {
    if (process.env.NODE_ENV !== "production") {
      callback(null, requestOrigin === "http://localhost:5173" ? requestOrigin : false);
      return;
    }

    const configuredOrigin = process.env.FRONTEND_ORIGIN;
    if (!requestOrigin || !configuredOrigin) {
      callback(null, false);
      return;
    }

    let isValidOrigin = false;
    try {
      const parsedOrigin = new URL(configuredOrigin);
      isValidOrigin = (parsedOrigin.protocol === "http:" || parsedOrigin.protocol === "https:")
        && parsedOrigin.origin === configuredOrigin;
    } catch {
      isValidOrigin = false;
    }

    callback(null, isValidOrigin && requestOrigin === configuredOrigin ? requestOrigin : false);
  },
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  optionsSuccessStatus: 204,
}));
app.use(express.json());
app.use(healthRouter);
app.use("/api", apiRouter);
app.use(errorHandler);
