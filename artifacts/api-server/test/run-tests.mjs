import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rm } from "node:fs/promises";

const artifactDir = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(artifactDir, "../.test-dist");

if (!process.env.API_TEST_DATABASE_URL) {
  console.error(
    "Set API_TEST_DATABASE_URL to a dedicated, empty PostgreSQL test database with the app schema before running these integration tests.",
  );
  process.exit(2);
}

async function verifyPostgresMajor() {
  const expectedMajor = process.env.API_TEST_POSTGRES_MAJOR;
  if (!expectedMajor) return;
  if (!/^\d+$/.test(expectedMajor)) {
    throw new Error("API_TEST_POSTGRES_MAJOR must be a PostgreSQL major version number.");
  }

  const requireFromDbPackage = createRequire(
    path.resolve(artifactDir, "../../../lib/db/package.json"),
  );
  const { Client } = requireFromDbPackage("pg");
  const client = new Client({
    connectionString: process.env.API_TEST_DATABASE_URL,
  });

  try {
    await client.connect();
    const { rows } = await client.query("SHOW server_version_num");
    const actualMajor = String(Math.floor(Number(rows[0]?.server_version_num) / 10_000));
    if (actualMajor !== expectedMajor) {
      throw new Error(
        `Expected PostgreSQL ${expectedMajor}, but API_TEST_DATABASE_URL connected to PostgreSQL ${actualMajor}.`,
      );
    }
    console.log(`Verified PostgreSQL ${actualMajor} integration-test database.`);
  } finally {
    await client.end();
  }
}

try {
  await verifyPostgresMajor();
  await rm(outputDir, { recursive: true, force: true });
  await build({
    entryPoints: {
      "storeroom-isolation.test": path.resolve(
        artifactDir,
        "storeroom-isolation.test.ts",
      ),
      "po-issue-server": path.resolve(artifactDir, "po-issue-server.ts"),
    },
    outdir: outputDir,
    entryNames: "[name]",
    outExtension: { ".js": ".mjs" },
    bundle: true,
    platform: "node",
    format: "esm",
    sourcemap: "inline",
    logLevel: "info",
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
globalThis.require = __bannerCrReq(import.meta.url);`,
    },
    external: [
      "@clerk/express",
      "@clerk/shared",
      "cors",
      "cookie-parser",
      "drizzle-orm",
      "express",
      "http-proxy-middleware",
      "pino",
      "pino-http",
      "pino-pretty",
    ],
  });

  const testEnv = { ...process.env, NODE_ENV: "test" };
  delete testEnv.DATABASE_URL;

  const result = spawnSync(
    process.execPath,
    ["--test", path.join(outputDir, "storeroom-isolation.test.mjs")],
    {
      stdio: "inherit",
      env: testEnv,
    },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(outputDir, { recursive: true, force: true });
}
