import assert from "node:assert/strict";
import { once } from "node:events";
import path from "node:path";
import axe from "axe-core";
import { chromium, firefox, webkit, type Page } from "playwright";
import { createApp, serveStatic } from "../server/app";
import { THEMES } from "../client/src/lib/voice-meter-settings";

interface Input {
  requests: number;
  cues: number;
  level: number;
  deny: boolean;
  pending: boolean;
  grant?: () => void;
  stream?: MediaStream;
}

declare global {
  interface Window {
    meterTest: Input;
    axe: typeof axe;
  }
}

function syntheticMicrophone() {
  const input: Input = { requests: 0, cues: 0, level: 36, deny: false, pending: false };
  window.meterTest = input;
  const createSource = AudioContext.prototype.createBufferSource;
  AudioContext.prototype.createBufferSource = function () {
    input.cues++;
    return createSource.call(this);
  };
  if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: {} });
  navigator.mediaDevices.getUserMedia = async () => {
    input.requests++;
    if (input.deny) throw new DOMException("Denied", "NotAllowedError");
    if (input.pending) await new Promise<void>((resolve) => { input.grant = resolve; });
    const context = new AudioContext();
    const output = context.createMediaStreamDestination();
    const oscillator = context.createOscillator();
    oscillator.connect(output);
    oscillator.start();
    input.stream = output.stream;
    return input.stream;
  };
  AnalyserNode.prototype.getByteFrequencyData = (data) => data.fill(Math.round(input.level * 255 / 300));
}

async function checkAccessibility(page: Page, name: string) {
  const violations = await page.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().filter((a) =>
      a.effect?.getTiming().iterations !== Infinity,
    ).map((a) => a.finished));
    const { violations } = await window.axe.run({
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return violations.map((item) => [item.id, item.nodes.map((node) => [node.target, node.failureSummary])]);
  });
  assert.deepEqual(violations, [], `${name} accessibility: ${JSON.stringify(violations)}`);
}

async function checkPage(page: Page, origin: string) {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && (url.origin !== origin || request.method() !== "GET")) {
      failures.push(`${request.method()} ${url.pathname}`);
    }
  });
  await page.addInitScript(syntheticMicrophone);
  await page.goto(origin);
  await page.evaluate(axe.source);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tab = (name: string) => page.getByRole("tab", { name });
  const start = button("Start microphone");
  const settings = button("Open teacher settings");
  const stop = button("Stop mic");
  const done = button("Done");
  const requests = () => page.evaluate(() => window.meterTest.requests);
  const cues = () => page.evaluate(() => window.meterTest.cues);
  const setLevel = (level: number) => page.evaluate((value) => { window.meterTest.level = value; }, level);

  await start.waitFor();
  assert.deepEqual(failures, []);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await requests(), 0);
  await checkAccessibility(page, "Start");
  await button("How it works").focus();
  await button("How it works").click();
  await page.keyboard.press("Escape");
  assert.ok(await button("How it works").evaluate((el) => document.activeElement === el));

  await button("Try demo").click();
  await page.getByRole("slider", { name: "Demo volume" }).press("End");
  await page.getByText("A little softer").waitFor();
  await button("Pause visuals").click();
  await button("Resume visuals").click();
  await button("Themes").click();
  await checkAccessibility(page, "Themes");
  for (const theme of THEMES) {
    const choice = button(theme.name);
    await choice.click();
    assert.equal(await choice.getAttribute("aria-pressed"), "true");
    await page.locator(`main.scene-${theme.id} canvas`).waitFor();
    const background = await page.locator(".scene-area").evaluate((scene) =>
      getComputedStyle(scene, "::before").backgroundImage,
    );
    assert.match(background, /\.webp/, `${theme.name} needs a classroom background`);
  }
  await button("Bouncing Balls").click();
  await done.click();
  await button("Exit demo").click();
  assert.equal(await requests(), 0);
  assert.equal(await cues(), 0);

  await settings.click();
  await checkAccessibility(page, "Classroom settings");
  await tab("Classroom").press("ArrowRight");
  assert.equal(await tab("Themes").getAttribute("aria-selected"), "true");
  await tab("Sound").click();
  await checkAccessibility(page, "Sound");
  for (const sound of ["Three dings", "Gentle chime", "School bell", "Soft shush"]) {
    const before = await cues();
    await button(sound).click();
    await button("Preview sound").click();
    await page.waitForFunction((previous) => window.meterTest.cues > previous, before);
  }
  await page.getByRole("slider", { name: "Alert volume" }).press("Home");
  assert.ok(await button("Preview sound").isDisabled());
  await page.getByRole("slider", { name: "Alert volume" }).press("End");
  await tab("Rooms").click();
  await checkAccessibility(page, "Rooms");
  await page.getByLabel("Room name").fill("Library");
  await button("Save").click();
  const download = page.waitForEvent("download");
  await button("Export").click();
  const file = await download;
  const data = await (await file.createReadStream()).toArray();
  const exported = Buffer.concat(data);
  const payload = JSON.parse(exported.toString());
  assert.deepEqual(Object.keys(payload).sort(), ["exportedAt", "roomProfiles", "settings", "version"]);
  assert.equal(payload.roomProfiles[0].name, "Library");
  const stored = () => page.evaluate(() => JSON.stringify(localStorage));
  const saved = await stored();
  const pick = (buffer: Buffer) => page.locator('input[type="file"]').setInputFiles({
    name: "settings.json", mimeType: "application/json", buffer,
  });
  await pick(Buffer.from("{bad"));
  await page.getByText(/not valid JSON/).waitFor();
  assert.equal(await stored(), saved);
  await pick(exported);
  await button("Cancel").click();
  assert.equal(await stored(), saved);
  await button("Delete Library").click();
  await button("Delete room").click();
  await pick(exported);
  await button("Apply import").click();
  await button("Delete Library").waitFor();
  await done.click();
  assert.equal(await requests(), 0);
  console.log("Passed demo, all themes, sound previews, profiles, keyboard and privacy before start.");

  await page.evaluate(() => { window.meterTest.deny = true; });
  await start.click();
  await page.getByText("Microphone access is blocked").waitFor();
  await page.evaluate(() => { Object.assign(window.meterTest, { deny: false, pending: true }); });
  await button("Try microphone again").click();
  await button("Cancel").click();
  await page.evaluate(() => { window.meterTest.grant?.(); });
  await page.waitForFunction(() => window.meterTest.stream?.getTracks()[0].readyState === "ended");
  await page.evaluate(() => { window.meterTest.pending = false; });
  await start.click();
  await stop.waitFor();
  assert.equal(await requests(), 3);
  await checkAccessibility(page, "Live meter");
  await button("Pause visuals").click();
  await page.getByText("The microphone is still on.").waitFor();
  assert.equal(await page.evaluate(() => window.meterTest.stream?.getTracks()[0].readyState), "live");
  await button("Resume visuals").click();
  await button("Calibrate room").click();
  await button("Apply").click();
  const limit = await page.evaluate(() => JSON.parse(localStorage.getItem("voice-meter-settings")!).threshold);
  assert.ok(limit >= 59 && limit <= 63);
  const previous = await cues();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("canvas").waitFor({ state: "detached" });
  await setLevel(95);
  await page.waitForFunction((before) => window.meterTest.cues === before + 1, previous);
  await page.getByText("A little softer").waitFor();
  await button("Mute alerts").click();
  await setLevel(22);
  await page.getByText("Nice volume!").waitFor();
  await page.getByRole("button", { name: "Enter display mode" }).click();
  assert.ok(await stop.isHidden());
  await button("Exit display mode").click();

  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [844, 390], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await stop.scrollIntoViewIfNeeded();
    const bounds = await stop.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await stop.click();
  await start.waitFor();
  assert.equal(await page.evaluate(() => window.meterTest.stream?.getTracks()[0].readyState), "ended");
  const storage = await page.evaluate(() => Object.keys(localStorage).sort());
  assert.deepEqual(storage, ["voice-meter-room-profiles", "voice-meter-settings"]);
  assert.doesNotMatch(await stored(), /volumeHistory|volumeLevel|samples|averageNoise|rawAudio/);
  assert.equal(await cues(), previous + 1);
  console.log("Passed permission races, live input, pause, calibration, reduced motion, projector and stop.");

  if (page.context().browser()?.browserType().name() === "chromium") {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const assets = await page.evaluate(async () => {
      const keys = await caches.keys();
      const name = keys.find((key) => key.startsWith("yap-o-meter-static-"))!;
      return (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname);
    });
    assert.ok(assets.includes("/") && assets.some((asset) => asset.endsWith(".js")));
    assert.ok(!assets.some((asset) => asset.startsWith("/api")));
    await page.context().setOffline(true);
    await page.reload();
    await start.waitFor();
    await button("Try demo").click();
    await button("Exit demo").click();
    assert.equal(await requests(), 0);
    console.log("Passed offline restart and demo without requesting microphone access.");
  }
  assert.deepEqual(failures, []);
}

const app = createApp();
serveStatic(app, path.resolve("dist/public"));
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address !== "string");
const engine = { chromium, webkit, firefox }[process.env.BROWSER || "chromium"];
assert.ok(engine, "Choose chromium, webkit or firefox.");
const browser = await engine.launch({ timeout: 90000 });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(45000);
  await checkPage(page, `http://127.0.0.1:${address.port}`);
} finally {
  await browser.close();
  server.close();
}
