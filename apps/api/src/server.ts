import Fastify from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { type User, type DatabaseConnection } from "@prisma/client";
import { createMetadataClient } from "../../../packages/database/client.js";
import { randomBytes } from "node:crypto";
import argon2 from "argon2";
import { z } from "zod";
import { connectionSchema, encrypt, hashToken, canWrite } from "./security.js";
import { targetClient, execute, inspect, running,closeTargetPools } from "./target.js";
import {
  quoteIdentifier as q,
  buildSelect,
} from "../../../packages/shared/sql.js";
import { startMaintenance } from "./jobs.js";
declare module "fastify" {
  interface FastifyRequest {
    user: User;
    csrf: string;
  }
}
const db = createMetadataClient();
export const app = Fastify({
  bodyLimit: 256 * 1024,
  logger: {
    redact: [
      "req.headers.cookie",
      "req.headers.authorization",
      "password",
      "secret",
      "sql",
      "values",
    ],
  },
  trustProxy: false,
});
await app.register(cookie);
await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
await app.register(swagger, {
  openapi: { info: { title: "QueryForge API", version: "1.0.0" } },
});
await app.register(swaggerUi, { routePrefix: "/api/docs" });
const fail = (message: string, statusCode = 400) =>
  Object.assign(new Error(message), { statusCode });
const publicConnection = (c: DatabaseConnection) => {
  const { secret: _secret, ...safe } = c;
  return safe;
};
app.setErrorHandler((error, request, reply) => {
  const e = error as Error & {
    statusCode?: number;
    code?: string;
    position?: string;
    detail?: string;
  };
  const status =
    e.statusCode ||
    (e instanceof z.ZodError
      ? 400
      : e.code?.startsWith("P")
        ? 400
        : e.code
          ? 422
          : 500);
  if (status >= 500) request.log.error({ code: e.code }, "Request failed");
  reply
    .code(status)
    .send({
      error: status >= 500 ? "Internal server error" : e.message,
      code: e.code,
      position: e.position,
    });
});
app.addHook("onRequest", async (req, reply) => {
  reply
    .header("X-Content-Type-Options", "nosniff")
    .header("Cache-Control", "no-store")
    .header("Referrer-Policy", "same-origin");
  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
    req.headers.origin !== process.env.APP_ORIGIN
  )
    throw fail("Invalid request origin", 403);
  if (
    req.url === "/api/health" ||
    req.url.startsWith("/api/docs") ||
    ["/api/auth/login", "/api/auth/register"].includes(req.url)
  )
    return;
  const token = req.cookies.session;
  if (!token) throw fail("Authentication required", 401);
  const session = await db.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date())
    throw fail("Session expired", 401);
  req.user = session.user;
  req.csrf = session.csrf;
  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
    req.headers["x-csrf-token"] !== session.csrf
  )
    throw fail("Invalid CSRF token", 403);
});
async function audit(userId: string, action: string, resource?: string) {
  await db.auditLog.create({ data: { userId, action, resource } });
}
async function connection(user: User, id: string, write = false) {
  const c = await db.databaseConnection.findUnique({
    where: { id },
    include: { permissions: { where: { userId: user.id } } },
  });
  if (!c || (c.ownerId !== user.id && !c.permissions.length))
    throw fail("Connection not found", 404);
  const writable = canWrite(
    user.role,
    c.ownerId === user.id,
    c.permissions[0]?.access,
  );
  if (write && (!writable || c.readOnly))
    throw fail("Connection is read only", 403);
  return { c, readOnly: c.readOnly || !writable };
}
app.get("/api/health", async () => ({ status: "ok" }));
const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  password: z.string().min(12).max(256),
});
for (const action of ["register", "login"] as const)
  app.post(
    "/api/auth/" + action,
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const input = credentials.parse(req.body);
      let user = await db.user.findUnique({ where: { email: input.email } });
      if (action === "register") {
        if (process.env.REGISTRATION_ENABLED !== "true")
          throw fail("Registration is disabled", 403);
        if (user) throw fail("Unable to register account", 409);
        user = await db.user.create({
          data: {
            email: input.email,
            passwordHash: await argon2.hash(input.password, {
              type: argon2.argon2id,
            }),
          },
        });
      } else if (
        !user ||
        !(await argon2.verify(user.passwordHash, input.password))
      )
        throw fail("Invalid credentials", 401);
      const token = randomBytes(32).toString("hex");
      const csrf = randomBytes(32).toString("hex");
      await db.session.create({
        data: {
          id: hashToken(token),
          userId: user!.id,
          csrf,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      reply.setCookie("session", token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: 86400,
      });
      await audit(user!.id, action);
      return {
        user: { id: user!.id, email: user!.email, role: user!.role },
        csrf,
      };
    },
  );
app.get("/api/auth/me", async (req) => ({
  user: { id: req.user.id, email: req.user.email, role: req.user.role },
  csrf: req.csrf,
  preference: await db.userPreference.findUnique({
    where: { userId: req.user.id },
  }),
}));
app.post("/api/auth/logout", async (req, reply) => {
  await db.session.deleteMany({
    where: { id: hashToken(req.cookies.session!) },
  });
  reply.clearCookie("session", { path: "/" });
  return { ok: true };
});
app.patch("/api/account", async (req) => {
  const input = z
    .object({ theme: z.enum(["dark", "light"]), recordSql: z.boolean() })
    .parse(req.body);
  return db.userPreference.upsert({
    where: { userId: req.user.id },
    create: { userId: req.user.id, ...input },
    update: input,
  });
});
app.get("/api/connections", async (req) =>
  (
    await db.databaseConnection.findMany({
      where: {
        OR: [
          { ownerId: req.user.id },
          { permissions: { some: { userId: req.user.id } } },
        ],
      },
      orderBy: { createdAt: "desc" },
    })
  ).map(publicConnection),
);
app.post("/api/connections", async (req) => {
  if (req.user.role === "Viewer")
    throw fail("Viewer cannot create connections", 403);
  const { password, ...data } = connectionSchema.parse(req.body);
  const { resolveTarget } = await import("./security.js");
  await resolveTarget(data);
  const c = await db.databaseConnection.create({
    data: { ...data, secret: encrypt(password), ownerId: req.user.id },
  });
  await audit(req.user.id, "connection.create", c.id);
  return publicConnection(c);
});
app.put("/api/connections/:id", async (req) => {
  const { id } = req.params as { id: string };
  const { c } = await connection(req.user, id);
  if (c.ownerId !== req.user.id) throw fail("Owner required", 403);
  const { password, ...data } = connectionSchema.parse(req.body);
  const { resolveTarget } = await import("./security.js");
  await resolveTarget(data);
  return publicConnection(
    await db.databaseConnection.update({
      where: { id },
      data: { ...data, ...(password ? { secret: encrypt(password) } : {}) },
    }),
  );
});
app.delete("/api/connections/:id", async (req) => {
  const { id } = req.params as { id: string };
  const { c } = await connection(req.user, id);
  if (c.ownerId !== req.user.id) throw fail("Owner required", 403);
  await db.databaseConnection.delete({ where: { id } });
  await audit(req.user.id, "connection.delete", id);
  return { ok: true };
});
app.put("/api/connections/:id/permissions", async (req) => {
  const { id } = req.params as { id: string };
  const { c } = await connection(req.user, id);
  if (c.ownerId !== req.user.id) throw fail("Owner required", 403);
  const data = z
    .object({ email: z.email(), access: z.enum(["read", "write"]) })
    .parse(req.body);
  const user = await db.user.findUnique({ where: { email: data.email } });
  if (!user) throw fail("User not found", 404);
  await db.connectionPermission.upsert({
    where: { userId_connectionId: { userId: user.id, connectionId: id } },
    create: { userId: user.id, connectionId: id, access: data.access },
    update: { access: data.access },
  });
  await audit(req.user.id, "permission.grant", id);
  return { ok: true };
});
app.post("/api/connections/:id/test", async (req) => {
  const { c } = await connection(req.user, (req.params as { id: string }).id);
  const client = await targetClient(c);
  try {
    return (
      await client.query(
        "SELECT current_database() AS database,version() AS version,current_user AS username",
      )
    ).rows[0];
  } finally {
    await client.end();
  }
});
app.get("/api/connections/:id/schema", async (req) =>
  inspect((await connection(req.user, (req.params as { id: string }).id)).c),
);
app.post("/api/connections/:id/execute", async (req) => {
  const { c, readOnly } = await connection(
    req.user,
    (req.params as { id: string }).id,
  );
  const input = z
    .object({
      sql: z.string().min(1).max(100000),
      values: z.array(z.unknown()).max(1000).default([]),
      id: z.uuid().optional(),
      recordSql: z.boolean().default(false),
    })
    .parse(req.body);
  const start = performance.now();
  const preference = await db.userPreference.findUnique({
    where: { userId: req.user.id },
  });
  try {
    await audit(req.user.id, "query.execute", c.id);
    const result = await execute(
      c,
      req.user.id,
      input.sql,
      input.values,
      readOnly,
      input.id,
    );
    await db.queryHistory.create({
      data: {
        userId: req.user.id,
        connectionId: c.id,
        sql:
          preference?.recordSql && input.recordSql
            ? input.sql
            : "[SQL recording disabled]",
        duration: result.duration,
        status: "success",
        rowCount: result.rowCount,
      },
    });
    return result;
  } catch (error) {
    await db.queryHistory.create({
      data: {
        userId: req.user.id,
        connectionId: c.id,
        sql: "[SQL omitted]",
        duration: Math.round(performance.now() - start),
        status: "error",
        error: (error as { code?: string }).code || "execution_error",
      },
    });
    throw error;
  }
});
app.post("/api/connections/:id/cancel", async (req) => {
  const { c } = await connection(req.user, (req.params as { id: string }).id);
  const { id } = z.object({ id: z.uuid() }).parse(req.body);
  const job = running.get(id);
  if (!job || job.userId !== req.user.id || job.connectionId !== c.id)
    throw fail("Running query not found", 404);
  const client = await targetClient(c);
  try {
    return (
      await client.query("SELECT pg_cancel_backend(pid) AS cancelled FROM pg_stat_activity WHERE pid=$1 AND application_name=$2", [job.pid,'QueryForge:'+id])
    ).rows[0];
  } finally {
    await client.end();
  }
});
app.post("/api/connections/:id/browse", async (req) => {
  const { c } = await connection(req.user, (req.params as { id: string }).id);
  const input = z
    .object({
      schema: z.string(),
      table: z.string(),
      page: z.number().int().min(0).max(10000).default(0),
      sort: z.string().optional(),
      filter: z.object({ column: z.string(), value: z.string() }).optional(),
    })
    .parse(req.body);
  const sql = `SELECT *, xmin::text AS "__qf_version" FROM ${q(input.schema)}.${q(input.table)}${input.filter ? ` WHERE ${q(input.filter.column)}::text ILIKE $1` : ""}${input.sort ? ` ORDER BY ${q(input.sort)}` : ""} LIMIT 100 OFFSET ${input.page * 100}`;
  return execute(
    c,
    req.user.id,
    sql,
    input.filter ? ["%" + input.filter.value + "%"] : [],
    true,
  );
});
app.post("/api/connections/:id/rows", async (req) => {
  const { c } = await connection(
    req.user,
    (req.params as { id: string }).id,
    true,
  );
  const input = z
    .object({
      schema: z.string(),
      table: z.string(),
      action: z.enum(["insert", "update", "delete"]),
      values: z.record(z.string(), z.unknown()).default({}),
      keys: z.record(z.string(), z.unknown()).default({}),
      version: z.string().optional(),
      confirm: z.boolean().default(false),
    })
    .parse(req.body);
  if (input.action === "delete" && !input.confirm)
    throw fail("Deletion must be confirmed");
  const metadata = await inspect(c);
  const cols = metadata.columns.filter(
    (a) => a.schema === input.schema && a.table === input.table,
  );
  const primary = cols.filter((a) => a.pk).map((a) => a.name as string);
  if (!cols.length) throw fail("Table not found");
  if (
    input.action !== "insert" &&
    (!primary.length ||
      primary.some((k) => !Object.hasOwn(input.keys, k)) ||
      !input.version)
  )
    throw fail("Primary key and row version are required");
  const values: unknown[] = [];
  const param = (v: unknown) => {
    values.push(v);
    return "$" + values.length;
  };
  const entries = Object.entries(input.values);
  if (entries.some(([k]) => !cols.some((a) => a.name === k)))
    throw fail("Unknown column");
  const table = q(input.schema) + "." + q(input.table);
  let sql = "";
  if (input.action === "insert") {
    sql = entries.length
      ? `INSERT INTO ${table} (${entries.map(([k]) => q(k)).join(",")}) VALUES (${entries.map(([, v]) => param(v)).join(",")})`
      : `INSERT INTO ${table} DEFAULT VALUES`;
  } else {
    if (input.action === "update" && !entries.length)
      throw fail("No changed values");
    sql =
      input.action === "delete"
        ? `DELETE FROM ${table}`
        : `UPDATE ${table} SET ${entries.map(([k, v]) => q(k) + "=" + param(v)).join(",")}`;
    sql +=
      " WHERE " +
      primary
        .map((k) => q(k) + " IS NOT DISTINCT FROM " + param(input.keys[k]))
        .join(" AND ") +
      " AND xmin::text=" +
      param(input.version);
  }
  const result = await execute(
    c,
    req.user.id,
    sql + " RETURNING *",
    values,
    false,
  );
  if (input.action !== "insert" && result.rowCount !== 1)
    throw fail("Record changed or was deleted; refresh before retrying", 409);
  await audit(req.user.id, "row." + input.action, c.id);
  return result;
});
app.get("/api/connections/:id/analytics", async (req) => {
  const { c } = await connection(req.user, (req.params as { id: string }).id);
  const client = await targetClient(c);
  try {
    const summary = (
      await client.query(
        `SELECT pg_database_size(current_database())::text AS bytes,numbackends AS connections,xact_commit::text,xact_rollback::text,CASE WHEN blks_hit+blks_read=0 THEN NULL ELSE round(100.0*blks_hit/(blks_hit+blks_read),2) END AS cache_hit FROM pg_stat_database WHERE datname=current_database()`,
      )
    ).rows[0];
    const tables = (
      await client.query(
        `SELECT schemaname,relname,n_live_tup::text,seq_scan::text,idx_scan::text,pg_table_size(relid)::text AS bytes,pg_indexes_size(relid)::text AS index_bytes FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 30`,
      )
    ).rows;
    return { summary, tables };
  } finally {
    await client.end();
  }
});
app.post("/api/builder", async (req) => {
  const input = z
    .object({
      schema: z.string(),
      table: z.string(),
      columns: z.array(z.string()),
      filters: z
        .array(
          z.object({
            column: z.string(),
            operator: z.enum(["=", "<", ">", "ILIKE"]),
            value: z.string(),
          }),
        )
        .optional(),
      sort: z.string().optional(),
      limit: z.number().int(),
      join: z
        .object({ table: z.string(), left: z.string(), right: z.string() })
        .optional(),
    })
    .parse(req.body);
  return buildSelect(input);
});
app.get("/api/history", async (req) =>
  db.queryHistory.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
    take: 200,
  }),
);
app.delete("/api/history", async (req) => {
  await db.queryHistory.deleteMany({ where: { userId: req.user.id } });
  return { ok: true };
});
app.get("/api/saved", async (req) =>
  db.savedQuery.findMany({
    where: { userId: req.user.id },
    include: { folder: true },
    orderBy: { updatedAt: "desc" },
  }),
);
const savedInput = z.object({
  name: z.string().min(1).max(100),
  sql: z.string().max(100000),
  connectionId: z.uuid().nullable().optional(),
  favorite: z.boolean().default(false),
  folder: z.string().max(100).optional(),
});
async function savedData(user: User, body: unknown) {
  const { folder, ...data } = savedInput.parse(body);
  if (data.connectionId) await connection(user, data.connectionId);
  const f = folder
    ? await db.queryFolder.upsert({
        where: { userId_name: { userId: user.id, name: folder } },
        create: { userId: user.id, name: folder },
        update: {},
      })
    : null;
  return { ...data, folderId: f?.id ?? null };
}
app.post("/api/saved", async (req) =>
  db.savedQuery.create({
    data: { ...(await savedData(req.user, req.body)), userId: req.user.id },
  }),
);
app.put("/api/saved/:id", async (req) => {
  const { id } = req.params as { id: string };
  const item = await db.savedQuery.findFirst({
    where: { id, userId: req.user.id },
  });
  if (!item) throw fail("Query not found", 404);
  return db.savedQuery.update({
    where: { id },
    data: await savedData(req.user, req.body),
  });
});
app.delete("/api/saved/:id", async (req) => {
  await db.savedQuery.deleteMany({
    where: { id: (req.params as { id: string }).id, userId: req.user.id },
  });
  return { ok: true };
});
app.get("/api/activity", async (req) =>
  db.auditLog.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  }),
);
const stopMaintenance = process.env.REDIS_URL
  ? await startMaintenance(db, app.log)
  : undefined;
app.addHook("onClose", async () => {
  await stopMaintenance?.();
  await closeTargetPools();
  await db.$disconnect();
});
if (process.env.NODE_ENV !== "test") {
  await app.listen({ port: Number(process.env.PORT || 4000), host: "0.0.0.0" });
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => void app.close());
}
