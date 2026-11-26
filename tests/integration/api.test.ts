import { beforeAll, afterAll, describe, it, expect } from "vitest";
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { PrismaClient } from "@prisma/client";
import { createMetadataClient } from "../../packages/database/client.js";
import pg from "pg";
import { execFileSync } from "node:child_process";
import type { app as App } from "../../apps/api/src/server.js";
let container: StartedPostgreSqlContainer | undefined;
let targetContainer: StartedPostgreSqlContainer | undefined;
let app: typeof App;
let admin: pg.Client;
let targetAdmin: pg.Client;
let metadata: PrismaClient;
let cookie = "";
let csrf = "";
let connectionId = "";
let readerId = "";
const origin = "http://localhost:3000";
function request(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
  auth = true,
) {
  return app.inject({
    method,
    url,
    headers: { origin, ...(auth ? { cookie, "x-csrf-token": csrf } : {}) },
    ...(payload === undefined
      ? {}
      : { payload: payload as Record<string, unknown> }),
  });
}
describe("real PostgreSQL API integration", () => {
  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.ENCRYPTION_KEY = "ab".repeat(32);
    process.env.APP_ORIGIN = origin;
    process.env.ALLOW_PLAINTEXT_TARGETS = "true";
    process.env.REGISTRATION_ENABLED = "true";
    let base = process.env.TEST_POSTGRES_URL;
    if (!base) {
      container = await new PostgreSqlContainer("postgres:17-alpine")
        .withDatabase("postgres")
        .start();
      base = container.getConnectionUri();
    }
    admin = new pg.Client({ connectionString: base });
    await admin.connect();
    const suffix = Date.now().toString();
    const appDB = "qf_meta_" + suffix;
    const targetDB = "qf_target_" + suffix;
    let targetBase = process.env.TEST_TARGET_POSTGRES_URL;
    if (!targetBase) {
      targetContainer = await new PostgreSqlContainer("postgres:17-alpine")
        .withDatabase("postgres")
        .start();
      targetBase = targetContainer.getConnectionUri();
    }
    targetAdmin = new pg.Client({ connectionString: targetBase });
    await targetAdmin.connect();
    await admin.query('CREATE DATABASE "' + appDB + '"');
    await targetAdmin.query('CREATE DATABASE "' + targetDB + '"');
    const appURL = new URL(base);
    appURL.pathname = "/" + appDB;
    process.env.DATABASE_URL = appURL.toString();
    const targetURL = new URL(targetBase);
    targetURL.pathname = "/" + targetDB;
    process.env.TARGET_ALLOWLIST = `${targetURL.hostname}:${targetURL.port}/${targetDB}`;
    const prismaCLI = new URL(
      "../../node_modules/prisma/build/index.js",
      import.meta.url,
    ).pathname.replace(/^\/([A-Z]:)/, "$1");
    execFileSync(
      process.execPath,
      [decodeURIComponent(prismaCLI), "migrate", "deploy"],
      { env: process.env, stdio: "pipe" },
    );
    const target = new pg.Client({ connectionString: targetURL.toString() });
    await target.connect();
    // Use a uniquely named unprivileged role for read-only enforcement tests.
    const reader = "reader_" + suffix;
    await targetAdmin.query(
      `CREATE ROLE "${reader}" LOGIN PASSWORD 'integration-reader-password'`,
    );
    await target.query(
      "CREATE TABLE customers(id int PRIMARY KEY,name text NOT NULL); CREATE TABLE orders(id int PRIMARY KEY,customer_id int REFERENCES customers(id)); INSERT INTO customers VALUES (1,'Alice'),(2,'Bob'); CREATE INDEX customers_name ON customers(name)",
    );
    await target.query(
      `GRANT CONNECT ON DATABASE "${targetDB}" TO "${reader}"; GRANT USAGE ON SCHEMA public TO "${reader}"; GRANT SELECT ON ALL TABLES IN SCHEMA public TO "${reader}"`,
    );
    await target.end();
    ({ app } = await import("../../apps/api/src/server.js"));
    await app.ready();
    metadata = createMetadataClient();
    const registration = await request(
      "POST",
      "/api/auth/register",
      {
        email: "developer@example.test",
        password: "long-integration-password",
      },
      false,
    );
    expect(registration.statusCode).toBe(200);
    cookie = registration.headers["set-cookie"]!.toString().split(";")[0];
    csrf = registration.json().csrf;
    const c = {
      name: "Integration",
      host: targetURL.hostname,
      port: Number(targetURL.port),
      database: targetDB,
      username: decodeURIComponent(targetURL.username),
      password: decodeURIComponent(targetURL.password),
      ssl: false,
      readOnly: false,
    };
    const create = await request("POST", "/api/connections", c);
    expect(create.statusCode).toBe(200);
    connectionId = create.json().id;
    expect(create.json()).not.toHaveProperty("secret");
    expect(create.json()).not.toHaveProperty("password");
    const read = await request("POST", "/api/connections", {
      ...c,
      name: "Reader",
      username: reader,
      password: "integration-reader-password",
      readOnly: true,
    });
    expect(read.statusCode).toBe(200);
    readerId = read.json().id;
  });
  afterAll(async () => {
    if (app) await app.close();
    if (metadata) await metadata.$disconnect();
    if (admin) await admin.end();
    if (targetAdmin) await targetAdmin.end();
    if (container) await container.stop();
    if (targetContainer) await targetContainer.stop();
  });
  it("tests a real target connection", async () => {
    const r = await request(
      "POST",
      `/api/connections/${connectionId}/test`,
      {},
    );
    expect(r.statusCode).toBe(200);
    expect(r.json().database).toContain("qf_target_");
  });
  it("discovers actual columns, keys, indexes and relationship edges", async () => {
    const r = await request("GET", `/api/connections/${connectionId}/schema`);
    expect(r.statusCode).toBe(200);
    expect(
      r
        .json()
        .columns.some(
          (c: { name: string; pk: boolean }) => c.name === "id" && c.pk,
        ),
    ).toBe(true);
    expect(
      r
        .json()
        .constraints.some(
          (c: { kind: string; foreign_table: string }) =>
            c.kind === "f" && c.foreign_table === "customers",
        ),
    ).toBe(true);
    expect(
      r
        .json()
        .indexes.some((i: { name: string }) => i.name === "customers_name"),
    ).toBe(true);
  });
  it("executes parameterized SELECT and persists metadata history", async () => {
    const r = await request(
      "POST",
      `/api/connections/${connectionId}/execute`,
      { sql: "SELECT name FROM customers WHERE id=$1", values: [1] },
    );
    expect(r.statusCode).toBe(200);
    expect(r.json().rows).toEqual([{ name: "Alice" }]);
    expect(r.json().fields[0].name).toBe("name");
    const history = await request("GET", "/api/history");
    expect(history.json()[0].sql).toBe("[SQL recording disabled]");
  });
  it("bounds returned rows", async () => {
    const r = await request(
      "POST",
      `/api/connections/${connectionId}/execute`,
      { sql: "SELECT generate_series(1,10000) AS n" },
    );
    expect(r.statusCode).toBe(200);
    expect(r.json().rows).toHaveLength(1000);
    expect(r.json().truncated).toBe(true);
  });
  it("enforces read-only in PostgreSQL and rejects multiple protocol commands", async () => {
    const r = await request("POST", `/api/connections/${readerId}/execute`, {
      sql: "INSERT INTO customers VALUES (3,'Mallory')",
    });
    expect(r.statusCode).toBe(422);
    expect(["25006", "42501"]).toContain(r.json().code);
    const multi = await request(
      "POST",
      `/api/connections/${readerId}/execute`,
      { sql: "COMMIT; INSERT INTO customers VALUES (3,'Mallory')" },
    );
    expect(multi.statusCode).toBe(422);
  });
  it("browses, edits and rejects stale row versions", async () => {
    let r = await request("POST", `/api/connections/${connectionId}/browse`, {
      schema: "public",
      table: "customers",
      sort: "id",
    });
    expect(r.statusCode).toBe(200);
    const row = r.json().rows[0];
    const update = {
      schema: "public",
      table: "customers",
      action: "update",
      keys: { id: 1 },
      values: { name: "Updated" },
      version: row.__qf_version,
    };
    r = await request("POST", `/api/connections/${connectionId}/rows`, update);
    expect(r.statusCode).toBe(200);
    expect(r.json().rows[0].name).toBe("Updated");
    r = await request("POST", `/api/connections/${connectionId}/rows`, update);
    expect(r.statusCode).toBe(409);
  });
  it("inserts and deletes with explicit confirmation", async () => {
    let r = await request("POST", `/api/connections/${connectionId}/rows`, {
      schema: "public",
      table: "customers",
      action: "insert",
      values: { id: 99, name: "Temporary" },
    });
    expect(r.statusCode).toBe(200);
    r = await request("POST", `/api/connections/${connectionId}/browse`, {
      schema: "public",
      table: "customers",
      filter: { column: "id", value: "99" },
    });
    const row = r.json().rows[0];
    const deletion = {
      schema: "public",
      table: "customers",
      action: "delete",
      keys: { id: 99 },
      version: row.__qf_version,
    };
    expect(
      (await request("POST", `/api/connections/${connectionId}/rows`, deletion))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await request("POST", `/api/connections/${connectionId}/rows`, {
          ...deletion,
          confirm: true,
        })
      ).statusCode,
    ).toBe(200);
  });
  it("cancels an in-flight query", async () => {
    const id = crypto.randomUUID();
    const query = request("POST", `/api/connections/${connectionId}/execute`, {
      id,
      sql: "SELECT pg_sleep(20)",
    }).then((response) => response);
    const { running } = await import("../../apps/api/src/target.js");
    const deadline = Date.now() + 5000;
    while (!running.has(id) && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 30));
    const cancel = await request(
      "POST",
      `/api/connections/${connectionId}/cancel`,
      { id },
    );
    expect(cancel.statusCode).toBe(200);
    const response = await query;
    expect(response.statusCode).toBe(422);
    expect(response.json().code).toBe("57014");
  });
  it("blocks missing CSRF and unrelated user access", async () => {
    const csrfResponse = await app.inject({
      method: "POST",
      url: `/api/connections/${connectionId}/test`,
      headers: { cookie, origin },
      payload: {},
    });
    expect(csrfResponse.statusCode).toBe(403);
    const other = await request(
      "POST",
      "/api/auth/register",
      { email: "other@example.test", password: "long-integration-password" },
      false,
    );
    const otherCookie = other.headers["set-cookie"]!.toString().split(";")[0];
    const r = await app.inject({
      method: "GET",
      url: `/api/connections/${connectionId}/schema`,
      headers: { cookie: otherCookie },
    });
    expect(r.statusCode).toBe(404);
  });
  it("saves, favorites, organizes and deletes a query", async () => {
    const r = await request("POST", "/api/saved", {
      name: "Customers",
      sql: "SELECT * FROM customers",
      connectionId,
      favorite: true,
      folder: "Reports",
    });
    expect(r.statusCode).toBe(200);
    const list = await request("GET", "/api/saved");
    expect(list.json()[0].folder.name).toBe("Reports");
    expect(
      (await request("DELETE", "/api/saved/" + r.json().id)).statusCode,
    ).toBe(200);
  });
  it("returns live database statistics", async () => {
    const r = await request(
      "GET",
      `/api/connections/${connectionId}/analytics`,
    );
    expect(r.statusCode).toBe(200);
    expect(Number(r.json().summary.bytes)).toBeGreaterThan(0);
  });
  it("never stores plaintext connection passwords", async () => {
    const c = await metadata.databaseConnection.findUniqueOrThrow({
      where: { id: readerId },
    });
    expect(c.secret).not.toContain("integration-reader-password");
  });
});
