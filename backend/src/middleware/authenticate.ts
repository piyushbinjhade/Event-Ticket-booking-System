import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export type AuthenticatedIdentity = {
  userId: string;
  email: string;
  role: "USER" | "ADMIN";
};

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedIdentity;
    }
  }
}

function rejectAuthentication(response: Response): void {
  response.status(401).json({
    error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
  });
}

export function authenticate(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const authorization = request.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    rejectAuthentication(response);
    return;
  }

  try {
    const payload = jwt.verify(match[1], env.jwtSecret, { algorithms: ["HS256"] });
    if (
      typeof payload === "string" ||
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      (payload.role !== "USER" && payload.role !== "ADMIN")
    ) {
      rejectAuthentication(response);
      return;
    }

    request.auth = {
      userId: payload.sub,
      email: payload.email,
      role: payload.role,
    };
    next();
  } catch {
    rejectAuthentication(response);
  }
}

export function requireAdmin(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (!request.auth) {
    rejectAuthentication(response);
    return;
  }

  if (request.auth.role !== "ADMIN") {
    response.status(403).json({
      error: { code: "FORBIDDEN", message: "Administrator access is required." },
    });
    return;
  }

  next();
}
