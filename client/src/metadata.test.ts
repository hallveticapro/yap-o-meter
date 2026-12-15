import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve("client");
const production = "https://yap.mrhallsclass.com/";
const read = (file: string) => readFileSync(path.join(root, "public", file));
const document = new DOMParser().parseFromString(readFileSync(path.join(root, "index.html"), "utf8"), "text/html");
const manifest = JSON.parse(read("site.webmanifest").toString());
const meta = (name: string) => document.querySelector<HTMLMetaElement>(
  `meta[property="${name}"], meta[name="${name}"]`,
)?.content;

function pngSize(file: string) {
  const data = read(file);
  expect(data.toString("ascii", 1, 4)).toBe("PNG");
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

describe("public app identity", () => {
  it("directs search engines, shared links and installed apps to the classroom site", () => {
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(production);
    expect(meta("og:url")).toBe(production);
    expect(meta("twitter:url")).toBe(production);
    expect(new URL(manifest.start_url, production).href).toBe(production);
    expect(read("robots.txt").toString()).toContain(`Sitemap: ${production}sitemap.xml`);
    const xml = new DOMParser().parseFromString(read("sitemap.xml").toString(), "application/xml");
    expect(xml.querySelector("loc")?.textContent).toBe(production);
  });

  it("shares a correctly sized image with a text alternative", () => {
    const image = meta("og:image");
    expect(image).toBe(`${production}og-image.png`);
    expect(meta("twitter:image")).toBe(image);
    expect(meta("og:image:alt")).toMatch(/Yap-o-Meter/);
    expect(meta("twitter:image:alt")).toBe(meta("og:image:alt"));
    const size = pngSize("og-image.png");
    expect(size).toEqual([1200, 630]);
    expect(size).toEqual([Number(meta("og:image:width")), Number(meta("og:image:height"))]);
    expect(pngSize("logo.png")[0]).toBeGreaterThanOrEqual(512);
  });

  it("uses real app icons at their advertised sizes and matches the browser theme", () => {
    expect(meta("theme-color")).toBe(manifest.theme_color);
    expect(manifest.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192" }),
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    ]));
    for (const icon of manifest.icons) {
      expect(pngSize(icon.src).join("x")).toBe(icon.sizes);
    }
    for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]')) {
      expect(read(link.getAttribute("href")!).length).toBeGreaterThan(0);
    }
  });
});
