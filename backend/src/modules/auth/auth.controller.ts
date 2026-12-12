import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { AppError } from "../../errors/app-error.js";
import { authService } from "./auth.service.js";
import { loginSchema, registerSchema } from "./auth.schema.js";

function parseRequest<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, "VALIDATION_ERROR", "The request body is invalid.");
  }
  return parsed.data;
}

export const authController = {
  async register(request: Request, response: Response): Promise<void> {
    const input = parseRequest(registerSchema, request.body);
    const result = await authService.register(input);
    response.status(201).json(result);
  },

  async login(request: Request, response: Response): Promise<void> {
    const input = parseRequest(loginSchema, request.body);
    const result = await authService.login(input);
    response.status(200).json(result);
  },
};
