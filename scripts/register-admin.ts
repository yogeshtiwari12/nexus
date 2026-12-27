import "dotenv/config";
import { Department, Role } from "@prisma/client";
import { prisma } from "../src/db";
import { hashPassword, verifyPassword } from "../src/auth";

async function main() {
  const email = (process.argv[2] || "admin@gmail.com").trim().toLowerCase();
  const password = process.argv[3] || "Yogesh@12345";
  const name = (process.argv[4] || "Yogesh").trim();

  // Clean up typo account if present (best-effort)
  if (email === "admin@gmail.com") {
    await prisma.user.deleteMany({ where: { email: "admin@gmial.com" } }).catch(() => {});
  }

  const passwordHash = hashPassword(password);

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name,
      passwordHash,
      role: Role.SUPER_ADMIN,
      department: Department.MANAGEMENT,
    },
    create: {
      email,
      name,
      passwordHash,
      role: Role.SUPER_ADMIN,
      department: Department.MANAGEMENT,
      phone: null,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      department: true,
      passwordHash: true,
      createdAt: true,
    },
  });

  const passwordVerified = verifyPassword(password, user.passwordHash);
  console.log("REGISTERED_ADMIN:", {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    passwordVerified,
  });

  if (!passwordVerified) {
    throw new Error("Password verification failed after upsert.");
  }
}

main()
  .catch((err) => {
    console.error("REGISTER_ADMIN_FAILED:", err?.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
