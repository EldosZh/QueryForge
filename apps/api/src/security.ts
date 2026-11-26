import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
} from "node:crypto";
import { lookup } from "node:dns/promises";
import { z } from "zod";
export const connectionSchema = z.object({
  name: z.string().min(1).max(100),
  host: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/)
    .max(253),
  port: z.number().int().min(1).max(65535),
  database: z.string().min(1).max(63),
  username: z.string().min(1).max(63),
  password: z.string().max(4096),
  ssl: z.boolean().default(true),
  readOnly: z.boolean().default(true),
});
function key() {
  const value = process.env.ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(value))
    throw new Error("ENCRYPTION_KEY must contain 64 hexadecimal characters");
  return Buffer.from(value, "hex");
}
export function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((b) => b.toString("base64"))
    .join(".");
}
export function decrypt(value: string) {
  const [iv, tag, data] = value.split(".").map((v) => Buffer.from(v, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString();
}
export function hashToken(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
export function destinationAllowed(
  c: { host: string; port: number; database: string },
  allowlist = process.env.TARGET_ALLOWLIST || "",
) {
  return allowlist
    .split(",")
    .map((s) => s.trim())
    .includes(`${c.host}:${c.port}/${c.database}`);
}
export async function resolveTarget(c: {
  host: string;
  port: number;
  database: string;
}) {
  if (!destinationAllowed(c))
    throw Object.assign(
      new Error("Destination is not in the administrator allowlist"),
      { statusCode: 403 },
    );
  const app = new URL(process.env.DATABASE_URL!);
  if (c.database === decodeURIComponent(app.pathname.slice(1)))
    throw Object.assign(
      new Error("Application metadata database is forbidden"),
      { statusCode: 403 },
    );
  const addresses = await lookup(c.host, { all: true });
  if (!addresses.length) throw new Error("Host has no addresses");
  const appAddresses = await lookup(app.hostname, { all: true });
  if (
    c.port === Number(app.port || 5432) &&
    addresses.some((a) => appAddresses.some((b) => a.address === b.address))
  )
    throw Object.assign(
      new Error("Application database endpoint is forbidden"),
      { statusCode: 403 },
    );
  return addresses[0].address;
}
export function canWrite(role: string, owner: boolean, access?: string) {
  return role !== "Viewer" && (owner || access === "write");
}
