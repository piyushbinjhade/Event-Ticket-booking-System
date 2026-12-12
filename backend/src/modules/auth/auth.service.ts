import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { Prisma } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { authRepository } from "./auth.repository.js";
import type { LoginInput, RegisterInput } from "./auth.schema.js";

const bcryptWorkFactor = 12;
const genericCredentialsError = "Invalid email or password";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function publicUser(user: { id: string; email: string; role: string }) {
  return { id: user.id, email: user.email, role: user.role };
}

function issueToken(
  user: { id: string; email: string; role: string },
  secret: string,
): string {
  return jwt.sign(
    { email: user.email, role: user.role },
    secret,
    { subject: user.id, algorithm: "HS256", expiresIn: "1h" },
  );
}

export const authService = {
  async register(input: RegisterInput) {
    const signingSecret = env.jwtSecret;
    const email = normalizeEmail(input.email);
    const passwordHash = await bcrypt.hash(input.password, bcryptWorkFactor);

    try {
      const user = await authRepository.createUser(email, passwordHash, "USER");
      return { user: publicUser(user), token: issueToken(user, signingSecret) };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(409, "EMAIL_ALREADY_EXISTS", "An account with this email already exists.");
      }
      throw error;
    }
  },

  async login(input: LoginInput) {
    const signingSecret = env.jwtSecret;
    const user = await authRepository.findByEmail(normalizeEmail(input.email));
    const validPassword = user
      ? await bcrypt.compare(input.password, user.passwordHash)
      : false;

    if (!user || !validPassword) {
      throw new AppError(401, "INVALID_CREDENTIALS", genericCredentialsError);
    }

    return {
      user: publicUser(user),
      token: issueToken(user, signingSecret),
    };
  },
};
