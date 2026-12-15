// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeServiceWorker } from "./service-worker-build";

describe("release service worker build", () => {
  let directory: string;
  const template = 'const version = "__YAP_RELEASE__"; const files = ["__YAP_PRECACHE__"];';

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "yap-worker-"));
    await fs.mkdir(path.join(directory, "assets"));
    await Promise.all([
      fs.writeFile(path.join(directory, "sw.js"), template),
      fs.writeFile(path.join(directory, "index.html"), '<link rel="icon" href="/favicon.png"><script src="/assets/meter-1234abcd.js"></script>'),
      fs.writeFile(path.join(directory, "assets/meter-1234abcd.js"), "meter=true"),
      fs.writeFile(path.join(directory, "favicon.png"), "icon"),
      fs.writeFile(path.join(directory, "icon-192.png"), "pwa"),
      fs.writeFile(path.join(directory, "credits.txt"), "classroom art"),
      fs.writeFile(path.join(directory, "og-image.png"), "not used by app"),
      fs.writeFile(path.join(directory, "site.webmanifest"), JSON.stringify({ icons: [{ src: "/icon-192.png" }] })),
    ]);
  });
  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("precaches the built shell, bundles and needed public icons", async () => {
    await writeServiceWorker(directory, ["index.html", "assets/meter-1234abcd.js"]);
    const source = await fs.readFile(path.join(directory, "sw.js"), "utf-8");
    expect(source).not.toContain("__YAP_");
    expect(source).toContain('["/","/assets/meter-1234abcd.js","/credits.txt","/favicon.png","/icon-192.png","/site.webmanifest"]');
    expect(source).not.toContain("og-image.png");
  });

  it("changes the release for changed application bytes and stays deterministic for identical bytes", async () => {
    await writeServiceWorker(directory, ["index.html", "assets/meter-1234abcd.js"]);
    const first = await fs.readFile(path.join(directory, "sw.js"), "utf-8");
    await fs.writeFile(path.join(directory, "sw.js"), template);
    await writeServiceWorker(directory, ["assets/meter-1234abcd.js", "index.html"]);
    expect(await fs.readFile(path.join(directory, "sw.js"), "utf-8")).toBe(first);
    await fs.writeFile(path.join(directory, "sw.js"), template);
    await fs.writeFile(path.join(directory, "assets/meter-1234abcd.js"), "meter=2");
    await writeServiceWorker(directory, ["index.html", "assets/meter-1234abcd.js"]);
    expect(await fs.readFile(path.join(directory, "sw.js"), "utf-8")).not.toBe(first);
  });

  it.each(["const files = [\"__YAP_PRECACHE__\"];", 'const version = "__YAP_RELEASE__";'])(
    "stops a release if a build marker is missing from %s", async (source) => {
      await fs.writeFile(path.join(directory, "sw.js"), source);
      await expect(writeServiceWorker(directory, ["index.html"])).rejects.toThrow(/worker template/);
    },
  );

  it("fails the build when an offline dependency is absent", async () => {
    await expect(writeServiceWorker(directory, ["index.html", "assets/missing.js"])).rejects.toThrow();
  });
});
