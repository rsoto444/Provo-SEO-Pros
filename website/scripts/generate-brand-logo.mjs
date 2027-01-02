import { readFileSync, writeFileSync } from "node:fs";

// The optimized, transparency-trimmed versions of the approved blue logo are
// stored as encoded assets and written as static images before each build.
for (const width of [480, 720]) {
  const name = `psp-logo-blue-${width}.webp`;
  const encoded = readFileSync(new URL(`./${name}.b64`, import.meta.url), "utf8").trim();
  writeFileSync(new URL(`../public/images/${name}`, import.meta.url), Buffer.from(encoded, "base64"));
}
