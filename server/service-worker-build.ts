import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export async function writeServiceWorker(directory: string, bundleFiles: string[]): Promise<void> {
  const files = new Set(bundleFiles.filter((file) => file !== "sw.js" && !file.endsWith(".map")));
  const html = await fs.readFile(path.join(directory, "index.html"), "utf-8");
  for (const match of Array.from(html.matchAll(/<link\b[^>]*\bhref=["'](\/[^"']+)["']/g))) {
    const file = match[1].slice(1);
    if (!file.includes("?") && !file.includes("..")) files.add(file);
  }
  const manifestPath = "site.webmanifest";
  files.add(manifestPath);
  files.add("credits.txt");
  const manifest = JSON.parse(await fs.readFile(path.join(directory, manifestPath), "utf-8"));
  for (const icon of manifest.icons || []) {
    if (typeof icon.src === "string" && /^\/[\w./-]+$/.test(icon.src) && !icon.src.includes("..")) {
      files.add(icon.src.slice(1));
    }
  }

  const digest = createHash("sha256");
  const source = await fs.readFile(path.join(directory, "sw.js"), "utf-8");
  const releaseMarker = '"__YAP_RELEASE__"';
  const precacheMarker = '["__YAP_PRECACHE__"]';
  if (!source.includes(releaseMarker) || !source.includes(precacheMarker)) {
    throw new Error("Service worker template is missing the release or precache marker");
  }
  digest.update(source);
  for (const file of Array.from(files).sort()) {
    digest.update(file);
    digest.update(await fs.readFile(path.join(directory, file)));
  }
  const version = digest.digest("hex").slice(0, 20);
  const urls = Array.from(files).map((file) => file === "index.html" ? "/" : `/${file}`).sort();
  await fs.writeFile(
    path.join(directory, "sw.js"),
    source.replace(releaseMarker, JSON.stringify(version))
      .replace(precacheMarker, JSON.stringify(urls)),
  );
}
