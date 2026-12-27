import "dotenv/config";
import fs from "fs";
import path from "path";
import { prisma } from "./src/db";

async function exportDatabase() {
  console.log("🚀 Starting database export...");
  const startTime = Date.now();

  try {
    // Fetch records from all models defined in schema.prisma
    console.log("📦 Fetching Users...");
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "asc" },
    });

    console.log("📦 Fetching Rooms...");
    const rooms = await prisma.room.findMany({
      orderBy: { roomNumber: "asc" },
    });

    console.log("📦 Fetching Bookings...");
    const bookings = await prisma.booking.findMany({
      orderBy: { createdAt: "asc" },
    });

    console.log("📦 Fetching Operation Tasks...");
    const operationTasks = await prisma.operationTask.findMany({
      orderBy: { date: "asc" },
    });

    const exportData = {
      metadata: {
        exportedAt: new Date().toISOString(),
        database: "PostgreSQL (Prisma)",
        totalRecords:
          users.length + rooms.length + bookings.length + operationTasks.length,
        counts: {
          users: users.length,
          rooms: rooms.length,
          bookings: bookings.length,
          operationTasks: operationTasks.length,
        },
      },
      tables: {
        users,
        rooms,
        bookings,
        operationTasks,
      },
    };

    // Allow custom filename via CLI argument, e.g. `npx tsx export-db.ts my-backup.json`
    const outputArg = process.argv[2];
    const outputPath = path.resolve(
      process.cwd(),
      outputArg || "database_export.json"
    );

    // Format Decimal, BigInt, and nested fields safely
    fs.writeFileSync(
      outputPath,
      JSON.stringify(
        exportData,
        (_key, value) => {
          if (typeof value === "bigint") {
            return value.toString();
          }
          return value;
        },
        2
      ),
      "utf-8"
    );

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    const stats = fs.statSync(outputPath);
    const sizeInKB = (stats.size / 1024).toFixed(2);

    console.log("\n=========================================");
    console.log("✅ Database export completed successfully!");
    console.log(`📁 File saved to: ${outputPath}`);
    console.log(`📊 Total records: ${exportData.metadata.totalRecords}`);
    console.log(`   - Users: ${users.length}`);
    console.log(`   - Rooms: ${rooms.length}`);
    console.log(`   - Bookings: ${bookings.length}`);
    console.log(`   - Operation Tasks: ${operationTasks.length}`);
    console.log(`💾 File size: ${sizeInKB} KB`);
    console.log(`⏱️  Duration: ${duration}s`);
    console.log("=========================================\n");
  } catch (error) {
    console.error("❌ Failed to export database:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

exportDatabase();
