import { getPrismaClient } from "../../db/prisma.js";
import type { UserRole } from "../../generated/prisma/client.js";

const safeUserSelection = {
  id: true,
  email: true,
  role: true,
} as const;

export const authRepository = {
  findByEmail(email: string) {
    return getPrismaClient().user.findUnique({ where: { email } });
  },

  createUser(email: string, passwordHash: string, role: UserRole = "USER") {
    return getPrismaClient().user.create({
      data: { email, passwordHash, role },
      select: safeUserSelection,
    });
  },
};
