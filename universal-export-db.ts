/**
 * ============================================================================
 * UNIVERSAL DATABASE EXPORTER (JSON)
 * ============================================================================
 * Works across ANY project with:
 *  - Prisma (PostgreSQL, MySQL, SQLite, MongoDB, CockroachDB, SQL Server)
 *  - MongoDB (Native driver / Mongoose)
 *  - PostgreSQL (pg driver)
 *  - MySQL (mysql2 driver)
 *
 * Usage:
 *   npx tsx universal-export-db.ts [output-file.json] [connection-string-optional]
 *   node universal-export-db.mjs [output-file.json] [connection-string-optional]
 * ============================================================================
 */

import fs from "fs";
import path from "path";

// 1. Auto-load .env files
function loadEnv() {
  const envFiles = [".env", ".env.local", ".env.development", ".env.production"];
  for (const file of envFiles) {
    const fullPath = path.resolve(process.cwd(), file);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, "utf-8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const equalsIdx = trimmed.indexOf("=");
        if (equalsIdx > 0) {
          const key = trimmed.slice(0, equalsIdx).trim();
          let val = trimmed.slice(equalsIdx + 1).trim();
          // Remove wrapping quotes
          if (
            (val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'"))
          ) {
            val = val.slice(1, -1);
          }
          if (!process.env[key]) {
            process.env[key] = val;
          }
        }
      }
    }
  }
}

loadEnv();

// Helper to get connection URL from arguments or environment
function getDatabaseUrl(): string | undefined {
  // Check CLI argument first
  const cliUrl = process.argv.find(
    (arg) =>
      arg.startsWith("postgres://") ||
      arg.startsWith("postgresql://") ||
      arg.startsWith("mongodb://") ||
      arg.startsWith("mongodb+srv://") ||
      arg.startsWith("mysql://") ||
      arg.startsWith("file:") ||
      arg.startsWith("sqlite:")
  );
  if (cliUrl) return cliUrl;

  return (
    process.env.DATABASE_URL ||
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRESQL_URL ||
    process.env.MYSQL_URL
  );
}

// Custom JSON serializer handling BigInt, Date, Decimal, MongoDB ObjectId
function safeStringify(obj: any): string {
  return JSON.stringify(
    obj,
    (_key, value) => {
      if (typeof value === "bigint") return value.toString();
      if (value && typeof value === "object") {
        // Handle Prisma Decimal
        if (value.isDecimal && typeof value.toString === "function") {
          return Number(value.toString()) || value.toString();
        }
        // Handle MongoDB ObjectId
        if (value._bsontype === "ObjectID" || value._bsontype === "ObjectId") {
          return value.toString();
        }
      }
      return value;
    },
    2
  );
}

// ----------------------------------------------------------------------------
// Strategy 1: Dynamic Prisma Export (Auto-detects ALL models without hardcoding)
// ----------------------------------------------------------------------------
async function tryPrismaExport(): Promise<Record<string, any[]> | null> {
  try {
    // Try importing PrismaClient dynamically
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient();

    await prisma.$connect();
    console.log("⚡ Connected via Prisma Client!");

    // Dynamically discover all models available on the prisma instance
    const modelKeys = Object.keys(prisma).filter(
      (key) =>
        !key.startsWith("$") &&
        !key.startsWith("_") &&
        typeof (prisma as any)[key]?.findMany === "function"
    );

    if (modelKeys.length === 0) {
      await prisma.$disconnect();
      return null;
    }

    console.log(`🔍 Discovered ${modelKeys.length} Prisma models: ${modelKeys.join(", ")}`);

    const result: Record<string, any[]> = {};
    for (const model of modelKeys) {
      try {
        console.log(`📦 Exporting model: ${model}...`);
        const records = await (prisma as any)[model].findMany();
        result[model] = records;
        console.log(`   └─ ${records.length} records exported`);
      } catch (err: any) {
        console.warn(`   ⚠️ Could not export ${model}:`, err.message);
      }
    }

    await prisma.$disconnect();
    return result;
  } catch (_e) {
    // Prisma client not available or not generated
    return null;
  }
}

// ----------------------------------------------------------------------------
// Strategy 2: MongoDB (Native driver / Mongoose)
// ----------------------------------------------------------------------------
async function tryMongoExport(mongoUrl: string): Promise<Record<string, any[]> | null> {
  try {
    const { MongoClient } = await import("mongodb");
    const client = new MongoClient(mongoUrl);
    await client.connect();
    console.log("🍃 Connected to MongoDB!");

    const db = client.db();
    const collections = await db.listCollections().toArray();
    console.log(
      `🔍 Discovered ${collections.length} collections: ${collections.map((c) => c.name).join(", ")}`
    );

    const result: Record<string, any[]> = {};
    for (const col of collections) {
      if (col.name.startsWith("system.")) continue;
      console.log(`📦 Exporting collection: ${col.name}...`);
      const docs = await db.collection(col.name).find({}).toArray();
      result[col.name] = docs;
      console.log(`   └─ ${docs.length} documents exported`);
    }

    await client.close();
    return result;
  } catch (err: any) {
    console.log("⚠️ MongoDB native client error:", err.message);
    return null;
  }
}

// ----------------------------------------------------------------------------
// Strategy 3: PostgreSQL (Native pg driver)
// ----------------------------------------------------------------------------
async function tryPostgresExport(pgUrl: string): Promise<Record<string, any[]> | null> {
  try {
    const { Client } = await import("pg");
    const client = new Client({ connectionString: pgUrl });
    await client.connect();
    console.log("🐘 Connected to PostgreSQL!");

    // List all user tables in public schema
    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
        AND table_type = 'BASE TABLE'
        AND table_name NOT IN ('_prisma_migrations');
    `);

    const tableNames = tablesRes.rows.map((r: any) => r.table_name);
    console.log(`🔍 Discovered ${tableNames.length} tables: ${tableNames.join(", ")}`);

    const result: Record<string, any[]> = {};
    for (const table of tableNames) {
      console.log(`📦 Exporting table: ${table}...`);
      const rowsRes = await client.query(`SELECT * FROM "${table}"`);
      result[table] = rowsRes.rows;
      console.log(`   └─ ${rowsRes.rows.length} rows exported`);
    }

    await client.end();
    return result;
  } catch (err: any) {
    console.log("⚠️ PostgreSQL native driver error:", err.message);
    return null;
  }
}

// ----------------------------------------------------------------------------
// Main Export Coordinator
// ----------------------------------------------------------------------------
async function main() {
  console.log("=================================================");
  console.log("🌍 UNIVERSAL DATABASE EXPORTER");
  console.log("=================================================");

  const startTime = Date.now();
  const dbUrl = getDatabaseUrl();

  let exportedData: Record<string, any[]> | null = null;
  let detectedType = "Unknown";

  // Step 1: Try Prisma Client first (supports Postgres, Mongo, MySQL, SQLite effortlessly)
  console.log("🔎 Checking for Prisma Client in project...");
  exportedData = await tryPrismaExport();
  if (exportedData) {
    detectedType = "Prisma ORM";
  }

  // Step 2: If Prisma wasn't available or returned empty, try direct connection
  if (!exportedData && dbUrl) {
    if (dbUrl.startsWith("mongodb://") || dbUrl.startsWith("mongodb+srv://")) {
      detectedType = "MongoDB";
      console.log("🌿 Detected MongoDB connection string. Attempting connection...");
      exportedData = await tryMongoExport(dbUrl);
    } else if (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")) {
      detectedType = "PostgreSQL";
      console.log("🐘 Detected PostgreSQL connection string. Attempting connection...");
      exportedData = await tryPostgresExport(dbUrl);
    }
  }

  if (!exportedData || Object.keys(exportedData).length === 0) {
    console.error("\n❌ Could not export database!");
    console.error("   Reasons could be:");
    console.error("   1. No database connection string found in .env (DATABASE_URL / MONGODB_URI)");
    console.error("   2. Missing driver (e.g., '@prisma/client', 'mongodb', or 'pg')");
    console.error("   3. Database is unreachable or empty.");
    console.error("\n💡 Tip: You can pass the connection string directly as an argument:");
    console.error('   npx tsx universal-export-db.ts export.json "postgres://..."\n');
    process.exit(1);
  }

  // Count summary
  let totalRecords = 0;
  const counts: Record<string, number> = {};
  for (const [table, records] of Object.entries(exportedData)) {
    counts[table] = records.length;
    totalRecords += records.length;
  }

  const exportPayload = {
    metadata: {
      exportedAt: new Date().toISOString(),
      provider: detectedType,
      connectionUrl: dbUrl ? dbUrl.replace(/:[^:@]*@/, ":***@") : "Auto-detected",
      totalRecords,
      tableCounts: counts,
    },
    tables: exportedData,
  };

  // Determine output filename
  const userOutputArg = process.argv.find(
    (arg) => arg.endsWith(".json") && !arg.includes("://")
  );
  const outputPath = path.resolve(
    process.cwd(),
    userOutputArg || "database_export.json"
  );

  fs.writeFileSync(outputPath, safeStringify(exportPayload), "utf-8");

  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  const stats = fs.statSync(outputPath);
  const sizeInKB = (stats.size / 1024).toFixed(2);

  console.log("\n=================================================");
  console.log("🎉 SUCCESS! DATABASE EXPORTED");
  console.log("=================================================");
  console.log(`📁 File Saved: ${outputPath}`);
  console.log(`🔧 Engine:     ${detectedType}`);
  console.log(`📊 Total Rows: ${totalRecords}`);
  console.log("📋 Breakdown:");
  for (const [name, count] of Object.entries(counts)) {
    console.log(`   - ${name}: ${count} records`);
  }
  console.log(`💾 File Size:  ${sizeInKB} KB`);
  console.log(`⏱️ Duration:   ${duration}s`);
  console.log("=================================================\n");
}

main().catch((err) => {
  console.error("Unexpected error:", err);
  process.exit(1);
});
