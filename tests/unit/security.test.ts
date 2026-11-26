import { describe, it, expect } from "vitest";
import { quoteIdentifier, buildSelect } from "../../packages/shared/sql.js";
import {
  encrypt,
  decrypt,
  destinationAllowed,
  connectionSchema,
  canWrite,
  hashToken,
} from "../../apps/api/src/security.js";
describe("SQL generation", () => {
  it("quotes embedded quotes and rejects NUL and oversized names", () => {
    expect(quoteIdentifier('some"table')).toBe('"some""table"');
    expect(() => quoteIdentifier("a\0b")).toThrow();
    expect(() => quoteIdentifier("a".repeat(64))).toThrow();
  });
  it("keeps filter values outside SQL", () => {
    const r = buildSelect({
      schema: "public",
      table: "customers",
      columns: ["email"],
      filters: [
        { column: "name", operator: "=", value: "'; DROP TABLE users;--" },
      ],
      limit: 50,
    });
    expect(r.sql).toBe(
      'SELECT "customers"."email" FROM "public"."customers" WHERE "customers"."name" = $1 LIMIT 50',
    );
    expect(r.values).toEqual(["'; DROP TABLE users;--"]);
  });
  it("qualifies joins and enforces bounded limits", () => {
    expect(
      buildSelect({
        schema: "public",
        table: "orders",
        columns: [],
        join: { table: "customers", left: "customer_id", right: "id" },
        sort: "id",
        limit: 10,
      }).sql,
    ).toContain(
      'JOIN "public"."customers" ON "orders"."customer_id" = "customers"."id"',
    );
    expect(() =>
      buildSelect({ schema: "x", table: "y", columns: [], limit: 1001 }),
    ).toThrow();
  });
});
describe("security boundaries", () => {
  it("uses exact host, port, and database allowlist matching", () => {
    const c = { host: "db.example.test", port: 5432, database: "sales" };
    expect(destinationAllowed(c, "db.example.test:5432/sales")).toBe(true);
    expect(
      destinationAllowed(
        { ...c, host: "db.example.test.evil" },
        "db.example.test:5432/sales",
      ),
    ).toBe(false);
    expect(destinationAllowed(c, "")).toBe(false);
    expect(
      destinationAllowed(
        { ...c, database: "queryforge" },
        "db.example.test:5432/sales",
      ),
    ).toBe(false);
  });
  it("rejects malformed connection input", () => {
    expect(
      connectionSchema.safeParse({
        name: "a",
        host: "http://localhost/",
        port: 0,
        database: "x",
        username: "x",
        password: "",
      }).success,
    ).toBe(false);
  });
  it("requires write access and denies all viewer writes", () => {
    expect(canWrite("Viewer", true, "write")).toBe(false);
    expect(canWrite("Developer", false, "read")).toBe(false);
    expect(canWrite("Developer", false, "write")).toBe(true);
    expect(canWrite("Admin", false)).toBe(false);
  });
  it("encrypts with authenticated random nonces and rejects tampering", () => {
    process.env.ENCRYPTION_KEY = "ab".repeat(32);
    const a = encrypt("secret");
    expect(a).not.toContain("secret");
    expect(encrypt("secret")).not.toBe(a);
    expect(decrypt(a)).toBe("secret");
    const parts = a.split(".");
    parts[1] = Buffer.alloc(16).toString("base64");
    expect(() => decrypt(parts.join("."))).toThrow();
  });
  it("stores only hashes of random session tokens", () => {
    expect(hashToken("token")).toHaveLength(64);
    expect(hashToken("token")).not.toContain("token");
  });
});
