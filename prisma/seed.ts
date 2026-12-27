import "dotenv/config";
import { Department, PrismaClient, Role } from "@prisma/client";
import { hashPassword } from "../src/auth";

const prisma = new PrismaClient();

/**
 * Clean environment-driven bootstrap script (zero hardcoded dummy accounts or test fixtures).
 * Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD, and optional BOOTSTRAP_ADMIN_NAME in .env
 * if you want to seed the initial SUPER_ADMIN via `pnpm db:seed`, or register interactively in the CLI.
 */
async function main() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() || null;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || null;
  const name = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || null;

  if (!email || !password || !name) {
    console.log(
      "Skipping seed: BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD, and BOOTSTRAP_ADMIN_NAME are not set. Register your initial user interactively via `pnpm cli` or /api/auth/register."
    );
    return;
  }

  const admin = await prisma.user.upsert({
    where: { email },
    update: {
      name,
      passwordHash: hashPassword(password),
      role: Role.SUPER_ADMIN,
      department: Department.MANAGEMENT,
    },
    create: {
      email,
      name,
      passwordHash: hashPassword(password),
      role: Role.SUPER_ADMIN,
      department: Department.MANAGEMENT,
      phone: null,
    },
    select: { id: true, name: true, email: true, role: true },
  });

  console.log(`Seeded SUPER_ADMIN account: ${admin.name} <${admin.email}>`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
