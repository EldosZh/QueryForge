import { cp, mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
let root = path.dirname(require.resolve("monaco-editor"));
while (true) {
  try {
    if (
      JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
        .name === "monaco-editor"
    )
      break;
  } catch {}
  const parent = path.dirname(root);
  if (parent === root) throw new Error("Cannot locate Monaco package");
  root = parent;
}
const source = path.join(root, "min", "vs");
const target = new URL("../apps/web/public/monaco/vs", import.meta.url);
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
console.log("Prepared local Monaco assets.");
