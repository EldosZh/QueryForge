// Optional local QA setup. Only use with the isolated test clusters described in TESTING.md.
import { Client } from "pg";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const metadata = new Client({
  connectionString: "postgresql://queryforge_test@127.0.0.1:55432/postgres",
});
const target = new Client({
  connectionString: "postgresql://queryforge_test@127.0.0.1:55433/postgres",
});
await metadata.connect();
await target.connect();
for (const [client, name] of [
  [metadata, "queryforge_dev"],
  [target, "sample"],
]) {
  const exists = await client.query(
    "SELECT 1 FROM pg_database WHERE datname=$1",
    [name],
  );
  if (!exists.rowCount) await client.query('CREATE DATABASE "' + name + '"');
}
await metadata.end();
await target.end();
const sample = new Client({
  connectionString: "postgresql://queryforge_test@127.0.0.1:55433/sample",
});
await sample.connect();
if (
  !(await sample.query("SELECT to_regclass('public.customers') AS table"))
    .rows[0].table
)
  await sample.query(
    await readFile(new URL("../docker/sample.sql", import.meta.url), "utf8"),
  );
await sample.end();
const env = {
  DATABASE_URL: "postgresql://queryforge_test@127.0.0.1:55432/queryforge_dev",
  ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  APP_ORIGIN: "http://localhost:3000",
  PORT: "4000",
  NODE_ENV: "development",
  TARGET_ALLOWLIST: "127.0.0.1:55433/sample",
  ALLOW_PLAINTEXT_TARGETS: "true",
  REGISTRATION_ENABLED: "true",
};
// Never overwrite an existing .env or rotate an existing encryption key implicitly.
await writeFile(
  new URL("../.env", import.meta.url),
  Object.entries(env)
    .map(([k, v]) => k + "=" + v)
    .join("\n") + "\n",
  { flag: "wx" },
);
execFileSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  { env: { ...process.env, ...env }, stdio: "inherit" },
);
console.log("Local QA database setup complete; .env created. Run npm run dev.");
