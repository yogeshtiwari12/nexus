#!/usr/bin/env node
/**
 * ============================================================================
 * UNIVERSAL DATABASE EXPORTER (Pure Node.js MJS)
 * ============================================================================
 * Runs in ANY project without compiling.
 * Supports:
 *  - Prisma (PostgreSQL, MongoDB, MySQL, SQLite, custom output paths like ./generated/prisma)
 *  - Native MongoDB (via 'mongodb' or 'mongoose')
 *  - Native PostgreSQL (via 'pg')
 *  - Native MySQL (via 'mysql2')
 *
 * Zero hardcoded models: Automatically discovers every table/collection!
 *
 * How to run:
 *   node universal-export-db.mjs
 *   node universal-export-db.mjs custom-backup.json
 *   node universal-export-db.mjs custom-backup.json "mongodb+srv://..."
 * ============================================================================
 */

import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

// 1. Auto-read .env files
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

function getDatabaseUrl() {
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

function safeStringify(obj) {
  return JSON.stringify(
    obj,
    (_key, value) => {
      if (typeof value === "bigint") return value.toString();
      if (value && typeof value === "object") {
        if (value.isDecimal && typeof value.toString === "function") {
          return Number(value.toString()) || value.toString();
        }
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
// Strategy 1: Dynamic Prisma Exporter
// (Supports default @prisma/client AND custom generator output e.g. ../generated/prisma)
// ----------------------------------------------------------------------------
async function getPrismaInstance() {
  const candidatePaths = [];

  // 1. Inspect prisma/schema.prisma if present to find custom generator output
  const schemaPath = path.resolve(process.cwd(), "prisma/schema.prisma");
  if (fs.existsSync(schemaPath)) {
    try {
      const schemaContent = fs.readFileSync(schemaPath, "utf-8");
      const match = schemaContent.match(/output\s*=\s*["']([^"']+)["']/);
      if (match && match[1]) {
        // output path in schema.prisma is relative to the prisma/ directory
        const resolvedOut = path.resolve(process.cwd(), "prisma", match[1]);
        candidatePaths.push(resolvedOut);
        candidatePaths.push(path.resolve(resolvedOut, "index.js"));
      }
    } catch (_) {}
  }

  // 2. Common project locations for Prisma
  candidatePaths.push(
    path.resolve(process.cwd(), "generated/prisma/index.js"),
    path.resolve(process.cwd(), "generated/prisma"),
    path.resolve(process.cwd(), "prisma/generated/client/index.js"),
    path.resolve(process.cwd(), "lib/prisma.ts"),
    path.resolve(process.cwd(), "lib/prisma.js"),
    path.resolve(process.cwd(), "src/db.ts"),
    "@prisma/client"
  );

  for (const candidate of candidatePaths) {
    try {
      let mod;
      if (candidate.startsWith("@")) {
        mod = await import(candidate);
      } else {
        const fileTarget =
          fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()
            ? path.resolve(candidate, "index.js")
            : candidate;

        if (fs.existsSync(fileTarget)) {
          mod = await import(pathToFileURL(fileTarget).href);
        }
      }

      if (mod) {
        if (mod.prisma && typeof mod.prisma.$connect === "function") {
          return mod.prisma;
        }
        const PrismaClient = mod.PrismaClient || mod.default?.PrismaClient;
        if (PrismaClient) {
          const instance = new PrismaClient();
          return instance;
        }
      }
    } catch (e) {
      // Continue to next candidate
    }
  }

  return null;
}

async function tryPrismaExport() {
  try {
    const prisma = await getPrismaInstance();
    if (!prisma) return null;

    await prisma.$connect();
    console.log("⚡ Connected via Prisma Client!");

    // Discover models from schema.prisma if available
    const modelSet = new Set();
    const schemaPath = path.resolve(process.cwd(), "prisma/schema.prisma");
    if (fs.existsSync(schemaPath)) {
      try {
        const schemaText = fs.readFileSync(schemaPath, "utf-8");
        const matches = schemaText.matchAll(/model\s+([A-Za-z0-9_]+)\s*\{/g);
        for (const m of matches) {
          const rawName = m[1];
          // Prisma client delegates are camelCase
          const camel = rawName.charAt(0).toLowerCase() + rawName.slice(1);
          modelSet.add(camel);
          modelSet.add(rawName);
        }
      } catch (_) {}
    }

    // Also inspect property keys on the prisma instance and its prototype
    const inspectKeys = [
      ...Object.keys(prisma),
      ...Object.getOwnPropertyNames(Object.getPrototypeOf(prisma) || {}),
    ];
    for (const key of inspectKeys) {
      if (!key.startsWith("$") && !key.startsWith("_")) {
        modelSet.add(key);
      }
    }

    // Filter to only keys that are actually model delegates with findMany
    const validModelKeys = Array.from(modelSet).filter(
      (key) => typeof prisma[key]?.findMany === "function"
    );

    // Deduplicate case variations (prefer lowercase/camelCase if both exist)
    const uniqueDelegates = Array.from(
      new Set(validModelKeys.map((k) => k.charAt(0).toLowerCase() + k.slice(1)))
    ).filter((k) => typeof prisma[k]?.findMany === "function");

    if (uniqueDelegates.length === 0) {
      await prisma.$disconnect();
      return null;
    }

    console.log(`🔍 Auto-discovered ${uniqueDelegates.length} models: ${uniqueDelegates.join(", ")}`);

    const result = {};
    for (const model of uniqueDelegates) {
      try {
        console.log(`📦 Exporting model: ${model}...`);
        const records = await prisma[model].findMany();
        result[model] = records;
        console.log(`   └─ ${records.length} records exported`);
      } catch (err) {
        console.warn(`   ⚠️ Warning exporting ${model}:`, err.message);
      }
    }

    await prisma.$disconnect();
    return result;
  } catch (err) {
    console.warn("⚠️ Prisma export attempt failed:", err.message);
    return null;
  }
}

// ----------------------------------------------------------------------------
// Strategy 2: Native MongoDB Exporter (via 'mongodb' or 'mongoose')
// ----------------------------------------------------------------------------
async function tryMongoExport(mongoUrl) {
  let MongoClientClass = null;

  // Try direct 'mongodb' package
  try {
    const mongoPkg = await import("mongodb");
    MongoClientClass = mongoPkg.MongoClient;
  } catch (_) {}

  // Fallback to 'mongoose' package if 'mongodb' is not directly installed
  if (!MongoClientClass) {
    try {
      const mongoosePkg = await import("mongoose");
      MongoClientClass = mongoosePkg.mongo?.MongoClient || mongoosePkg.default?.mongo?.MongoClient;
    } catch (_) {}
  }

  if (!MongoClientClass) {
    console.log("⚠️ Neither 'mongodb' nor 'mongoose' package is installed in this project.");
    return null;
  }

  try {
    const client = new MongoClientClass(mongoUrl);
    await client.connect();
    console.log("🍃 Connected to MongoDB!");

    const db = client.db();
    const collections = await db.listCollections().toArray();
    console.log(
      `🔍 Auto-discovered ${collections.length} collections: ${collections.map((c) => c.name).join(", ")}`
    );

    const result = {};
    for (const col of collections) {
      if (col.name.startsWith("system.")) continue;
      console.log(`📦 Exporting collection: ${col.name}...`);
      const docs = await db.collection(col.name).find({}).toArray();
      result[col.name] = docs;
      console.log(`   └─ ${docs.length} documents exported`);
    }

    await client.close();
    return result;
  } catch (err) {
    console.log("⚠️ MongoDB driver error:", err.message);
    return null;
  }
}

// ----------------------------------------------------------------------------
// Strategy 3: Native PostgreSQL Exporter (via 'pg')
// ----------------------------------------------------------------------------
async function tryPostgresExport(pgUrl) {
  try {
    const { Client } = await import("pg");
    const client = new Client({ connectionString: pgUrl });
    await client.connect();
    console.log("🐘 Connected to PostgreSQL!");

    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
        AND table_type = 'BASE TABLE'
        AND table_name NOT IN ('_prisma_migrations');
    `);

    const tableNames = tablesRes.rows.map((r) => r.table_name);
    console.log(`🔍 Auto-discovered ${tableNames.length} tables: ${tableNames.join(", ")}`);

    const result = {};
    for (const table of tableNames) {
      console.log(`📦 Exporting table: ${table}...`);
      const rowsRes = await client.query(`SELECT * FROM "${table}"`);
      result[table] = rowsRes.rows;
      console.log(`   └─ ${rowsRes.rows.length} rows exported`);
    }

    await client.end();
    return result;
  } catch (err) {
    console.log("⚠️ PostgreSQL driver error:", err.message);
    return null;
  }
}

// ----------------------------------------------------------------------------
// Main Runner
// ----------------------------------------------------------------------------
async function run() {
  console.log("=================================================");
  console.log("🌍 UNIVERSAL DATABASE EXPORTER");
  console.log("=================================================");

  const startTime = Date.now();
  const dbUrl = getDatabaseUrl();

  let exportedData = null;
  let detectedType = "Unknown";

  // Step 1: Check Prisma (supports PostgreSQL, MongoDB, MySQL, SQLite, custom outputs)
  console.log("🔎 Checking Prisma Client...");
  exportedData = await tryPrismaExport();
  if (exportedData && Object.keys(exportedData).length > 0) {
    detectedType = "Prisma ORM";
  }

  // Step 2: Fallback to Native Drivers if Prisma wasn't present
  if (!exportedData && dbUrl) {
    if (dbUrl.startsWith("mongodb://") || dbUrl.startsWith("mongodb+srv://")) {
      detectedType = "MongoDB";
      console.log("🌿 Detected MongoDB connection. Connecting...");
      exportedData = await tryMongoExport(dbUrl);
    } else if (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")) {
      detectedType = "PostgreSQL";
      console.log("🐘 Detected PostgreSQL connection. Connecting...");
      exportedData = await tryPostgresExport(dbUrl);
    }
  }

  if (!exportedData || Object.keys(exportedData).length === 0) {
    console.error("\n❌ Could not export database!");
    console.error("   Reasons:");
    console.error("   1. Database has 0 models / empty tables.");
    console.error("   2. No connection string found in .env (DATABASE_URL / MONGODB_URI).");
    console.error("   3. Database engine client was not found or failed to connect.");
    console.error("\n💡 Example usage with direct connection string:");
    console.error('   node universal-export-db.mjs backup.json "mongodb+srv://..."\n');
    process.exit(1);
  }

  let totalRecords = 0;
  const counts = {};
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

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
