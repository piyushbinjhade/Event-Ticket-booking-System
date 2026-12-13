import type { ErrorRequestHandler } from "express";
import { AppError } from "../errors/app-error.js";

const safeErrorNames = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "EnvironmentConfigurationError",
  "PrismaClientInitializationError",
  "PrismaClientKnownRequestError",
  "PrismaClientUnknownRequestError",
]);

const safeErrorCodes = new Set([
  "JWT_SECRET_INVALID",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

function getSafeErrorMetadata(error: unknown): { name: string; code?: string } {
  const name = error instanceof Error && safeErrorNames.has(error.name)
    ? error.name
    : "UnknownError";
  const metadata: { name: string; code?: string } = { name };
  if (typeof error !== "object" || error === null) {
    return metadata;
  }

  const code: unknown = Reflect.get(error, "code");
  if (
    typeof code === "string" &&
    (safeErrorCodes.has(code) || /^P\d{4}$/.test(code) || /^[0-9A-Z]{5}$/.test(code))
  ) {
    metadata.code = code;
  }

  return metadata;
}

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof AppError) {
    response.status(error.statusCode).json({
      error: { code: error.code, message: error.message },
    });
    return;
  }

  console.error("Unhandled API error", getSafeErrorMetadata(error));
  response.status(500).json({
    error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." },
  });
};
