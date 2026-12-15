import assert from "node:assert/strict";
import { once } from "node:events";
import path from "node:path";
import axe from "axe-core";
import { chromium, firefox, webkit, type Locator, type Page } from "playwright";
import { createApp, serveStatic } from "../server/app";
import { THEMES } from "../client/src/lib/voice-meter-settings";

interface Input {
  requests: number;
  cues: number;
  failCue?: boolean;
  unsupported?: boolean;
  level: number;
  deny: boolean;
  pending: boolean;
  grant?: () => void;
  stream?: MediaStream;
  listening?: AudioContext;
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
    if (input.failCue) throw new DOMException("Audio output unavailable", "NotSupportedError");
    input.cues++;
    return createSource.call(this);
  };
  Object.defineProperty(navigator, "mediaDevices", {
    value: {
      async getUserMedia() {
        input.requests++;
        if (input.deny) throw new DOMException("Denied", "NotAllowedError");
        if (input.unsupported) throw new DOMException("Capture unavailable", "NotSupportedError");
        if (input.pending) await new Promise<void>((resolve) => { input.grant = resolve; });
        const context = new AudioContext();
        const output = context.createMediaStreamDestination();
        const oscillator = context.createOscillator();
        oscillator.connect(output);
        oscillator.start();
        input.stream = output.stream;
        return input.stream;
      },
    },
  });
  AnalyserNode.prototype.getByteFrequencyData = function (data) {
    if (this.context instanceof AudioContext) input.listening = this.context;
    data.fill(Math.round(input.level * 255 / 300));
  };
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

async function checkPanelMessage(page: Page, text: RegExp) {
  const message = page.getByRole("tabpanel").getByText(text);
  await message.waitFor();
  assert.ok(await message.evaluate((el) => {
    const notice = el.getBoundingClientRect();
    const panel = el.closest('[role="tabpanel"]')!.getBoundingClientRect();
    const footer = document.querySelector(".drawer-footer")!.getBoundingClientRect();
    return notice.top >= Math.max(0, panel.top) - 1 && notice.bottom <= Math.min(innerHeight, footer.top, panel.bottom) + 1;
  }), `${text} should be visible above the drawer footer`);
}

async function checkSharedRooms(page: Page, origin: string) {
  const other = await page.context().newPage();
  try {
    await other.addInitScript(syntheticMicrophone);
    await other.goto(origin);
    await other.getByRole("button", { name: "Open teacher settings" }).click();
    await other.getByRole("tab", { name: "Rooms" }).click();
    await page.getByRole("button", { name: "Delete Library" }).click();
    await page.getByRole("heading", { name: /Delete.*Library/ }).waitFor();
    await other.getByLabel("Room name").fill("Studio");
    await other.getByRole("button", { name: "Save" }).click();
    await page.getByText(/changed in another tab/i).waitFor();
    assert.ok(await page.getByRole("button", { name: "Delete room" }).isHidden());
    await page.getByRole("button", { name: "Delete Studio" }).click();
    await page.getByRole("button", { name: "Delete room" }).click();
    await other.getByRole("button", { name: "Delete Studio" }).waitFor({ state: "detached" });
    assert.ok(await other.getByRole("button", { name: "Delete Library" }).isVisible());
    assert.equal(await other.evaluate(() => window.meterTest.requests), 0);
  } finally {
    await other.close();
  }
}

async function checkEnlargedDialog(page: Page) {
  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 280, height: 653 });
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const fits = await dialog.evaluate(async (element) => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = "200%";
    await document.fonts.ready;
    const body = element.querySelector(".dialog-body")!;
    const close = element.querySelector("button")!.getBoundingClientRect();
    const visible = body.scrollWidth <= body.clientWidth + 1 && close.left >= 0 && close.right <= innerWidth;
    root.style.fontSize = previous;
    return visible;
  });
  await page.setViewportSize(original);
  assert.ok(fits, "The dialog and its close control must fit a narrow phone at 200% text size");
}

async function checkEnlargedControls(page: Page) {
  await page.setViewportSize({ width: 280, height: 653 });
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = "200%";
    await document.fonts.ready;
    await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
  });
  const bounds = async (scope: "dialog" | "main", name: string) => {
    const { width, height } = page.viewportSize()!;
    const rect = await page.getByRole(scope).getByRole("button", { name, exact: true }).boundingBox();
    assert.ok(rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height,
      `${name} should remain visible with enlarged text`);
  };
  await bounds("dialog", "Done");
  await bounds("dialog", "Stop mic");
  const section = page.getByRole("heading", { name: "Volume", exact: true });
  await section.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await bounds("dialog", "Close settings");
  await page.setViewportSize({ width: 568, height: 320 });
  const limit = page.getByRole("slider", { name: "Volume limit" });
  await limit.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await bounds("dialog", "Stop mic");
  const control = await limit.boundingBox();
  assert.ok(control && control.y >= 0 && control.y + control.height < 245, "The volume control must fit above the footer");
  await page.setViewportSize({ width: 280, height: 653 });
  await bounds("dialog", "Done");
  await bounds("dialog", "Close settings");
  const classroom = page.getByRole("tab", { name: "Classroom" });
  const rooms = page.getByRole("tab", { name: "Rooms" });
  await classroom.press("End");
  assert.ok(await rooms.evaluate((el) => el === document.activeElement && el.getBoundingClientRect().right <= innerWidth));
  await rooms.press("Home");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await bounds("main", "Stop mic");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await page.setViewportSize({ width: 1366, height: 768 });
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
  await page.goto(new URL("/index.html?from=bookmark#meter", origin).href);
  await page.getByRole("heading").first().waitFor();
  assert.ok(await page.getByRole("button", { name: "Start microphone" }).isVisible(), "A bookmarked index should open the classroom");
  assert.equal(await page.evaluate(() => window.meterTest.requests), 0);
  await page.goto(new URL("/lost-link", origin).href);
  await page.getByRole("heading", { name: "Page not found" }).waitFor();
  await page.evaluate(axe.source);
  await checkAccessibility(page, "Lost classroom link");
  assert.equal(await page.evaluate(() => window.meterTest.requests), 0);
  await page.getByRole("link", { name: "Back to the meter" }).click();
  await page.waitForURL(new URL("/", origin).href);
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
  const focused = (target: Locator) => target.and(page.locator(":focus")).waitFor({ timeout: 3000 });

  await start.waitFor();
  assert.deepEqual(failures, []);
  assert.ok(await page.evaluate(() => Object.hasOwn(navigator, "mediaDevices")));
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await requests(), 0);
  await checkAccessibility(page, "Start");
  await button("How it works").focus();
  await button("How it works").click();
  await checkAccessibility(page, "How it works");
  await checkEnlargedDialog(page);
  await page.keyboard.press("Escape");
  assert.ok(await button("How it works").evaluate((el) => document.activeElement === el));

  await button("Try demo").press("Enter");
  const demoLevel = page.getByRole("slider", { name: "Demo volume" });
  await focused(demoLevel);
  const heading = page.getByRole("heading", { name: "Nice volume!" });
  const position = await heading.boundingBox();
  await page.keyboard.press("Home");
  assert.equal(await demoLevel.inputValue(), "0");
  assert.deepEqual(await heading.boundingBox(), position, "Changing digits should not move the class message");
  await page.keyboard.press("End");
  assert.equal(await demoLevel.inputValue(), "100");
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
  await focused(button("Try demo"));
  assert.equal(await requests(), 0);
  assert.equal(await cues(), 0);

  await settings.click();
  await checkAccessibility(page, "Classroom settings");
  assert.ok(await page.getByRole("meter", { name: "Current room volume" }).isHidden());
  const sensitivity = page.getByRole("slider", { name: "Microphone sensitivity" });
  await sensitivity.press("Home");
  await page.getByText(/only reaches 27%/).waitFor();
  for (let i = 0; i < 4; i++) await sensitivity.press("ArrowRight");
  await page.getByText(/only reaches 27%/).waitFor({ state: "detached" });
  const credits = page.getByRole("contentinfo");
  assert.ok((await credits.innerText()).includes("Andrew Hall"));
  assert.ok((await credits.innerText()).includes(String(new Date().getFullYear())));
  const coffee = credits.getByRole("link", { name: "Buy Me a Coffee" });
  assert.equal(await coffee.getAttribute("href"), "https://buymeacoffee.com/hallveticapro");
  await tab("Classroom").press("ArrowRight");
  assert.equal(await tab("Themes").getAttribute("aria-selected"), "true");
  await tab("Sound").click();
  await checkAccessibility(page, "Sound");
  await page.evaluate(() => { window.meterTest.failCue = true; });
  await button("Preview sound").click();
  const error = page.getByRole("alert").filter({ hasText: /sound couldn’t play/i });
  await checkPanelMessage(page, /sound couldn’t play/i);
  await page.evaluate(() => { window.meterTest.failCue = false; });
  for (const sound of ["Three dings", "Gentle chime", "School bell", "Soft shush"]) {
    const before = await cues();
    await button(sound).click();
    await button("Preview sound").click();
    await page.waitForFunction((previous) => window.meterTest.cues > previous, before);
    assert.ok(await error.isHidden());
    if (sound === "School bell") {
      await button("Stop preview").click();
      await button("Preview sound").waitFor();
    }
  }
  await page.getByRole("slider", { name: "Alert volume" }).press("Home");
  assert.ok(await button("Preview sound").isDisabled());
  await page.getByRole("slider", { name: "Alert volume" }).press("End");
  await tab("Rooms").click();
  await checkAccessibility(page, "Rooms");
  await page.getByLabel("Room name").fill("Library");
  await button("Save").click();
  await checkSharedRooms(page, origin);
  const download = page.waitForEvent("download");
  await button("Export").click();
  const file = await download;
  await checkPanelMessage(page, /check your downloads/i);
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
  await checkPanelMessage(page, /not valid JSON/);
  assert.ok(await button("Import").evaluate((el) => el === document.activeElement));
  assert.equal(await stored(), saved);
  await pick(exported);
  await checkAccessibility(page, "Review import");
  await button("Cancel").click();
  assert.ok(await button("Import").evaluate((el) => document.activeElement === el));
  assert.equal(await stored(), saved);
  await button("Delete Library").click();
  await button("Delete room").click();
  await pick(exported);
  await button("Apply import").click();
  await checkPanelMessage(page, /Import complete/);
  await button("Delete Library").waitFor();
  await done.click();
  assert.equal(await requests(), 0);
  console.log("Passed demo, all themes, sound previews, profiles, keyboard and privacy before start.");

  await page.evaluate(() => { window.meterTest.deny = true; });
  await start.click();
  await page.getByText("Microphone access is blocked").waitFor();
  await focused(button("Try microphone again"));
  const originalSize = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 480 });
  await checkAccessibility(page, "Blocked microphone on a small phone");
  for (const target of [button("Try demo"), page.getByText(/audio stays on this device/i)]) {
    const bounds = await target.boundingBox();
    assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 480, `Hidden after denial: ${target}`);
  }
  await page.setViewportSize(originalSize);
  await page.evaluate(() => { Object.assign(window.meterTest, { deny: false, pending: true }); });
  await button("Try microphone again").click();
  await focused(button("Cancel"));
  await button("Cancel").click();
  await focused(start);
  await page.evaluate(() => { window.meterTest.grant?.(); });
  await page.waitForFunction(() => window.meterTest.stream?.getTracks()[0].readyState === "ended");
  await page.evaluate(() => { window.meterTest.pending = false; });
  await start.click();
  await stop.waitFor();
  await focused(page.getByText("Mic on", { exact: true }));
  assert.equal(await requests(), 3);
  const beforeBurst = await cues();
  const particles = button("Bounce the classroom particles");
  await particles.click();
  await particles.press("Enter");
  await checkAccessibility(page, "Live meter");
  await page.waitForTimeout(900);
  assert.equal(await cues(), beforeBurst, "A visual burst alone must never cause an audio alert");
  await settings.click();
  await checkEnlargedControls(page);
  await button("Pause visuals").click();
  await page.getByText("The microphone is still on.").waitFor();
  assert.ok(await particles.isHidden());
  await checkAccessibility(page, "Paused visuals with microphone on");
  assert.equal(await page.evaluate(() => window.meterTest.stream?.getTracks()[0].readyState), "live");
  await button("Resume visuals").click();
  const storedSettings = () => page.evaluate(() => JSON.parse(localStorage.getItem("voice-meter-settings")!));
  const beforeCalibration = await storedSettings();
  await setLevel(300);
  await button("Calibrate room").click();
  await page.getByText("Check microphone level").waitFor();
  assert.ok(await button("Apply").isHidden());
  assert.deepEqual(await storedSettings(), beforeCalibration);
  await setLevel(36);
  await button("Try again").click();
  await page.getByText(/Keep the room quiet/).waitFor();
  const comparison = page.getByRole("table", { name: "Calibration suggestion" });
  await comparison.waitFor();
  const thresholds = await comparison.getByRole("row", { name: /Volume limit/ }).getByRole("cell").allTextContents();
  const gains = await comparison.getByRole("row", { name: /Sensitivity/ }).getByRole("cell").allTextContents();
  assert.equal(thresholds[0], `${beforeCalibration.threshold}%`);
  assert.equal(gains[0], `${beforeCalibration.sensitivity} / 10`);
  assert.deepEqual(await storedSettings(), beforeCalibration);
  await checkAccessibility(page, "Calibration");
  await checkEnlargedDialog(page);
  await button("Apply").click();
  await focused(page.getByText("Mic on", { exact: true }));
  const nextSettings = await storedSettings();
  assert.ok(nextSettings.threshold >= 59 && nextSettings.threshold <= 63);
  assert.equal(thresholds[1], `${nextSettings.threshold}%`);
  assert.equal(gains[1], `${nextSettings.sensitivity} / 10`);
  const previous = await cues();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("canvas").waitFor({ state: "detached" });
  await settings.click();
  await setLevel(95);
  const roomLevel = page.getByRole("dialog").getByRole("meter", { name: "Current room volume" });
  await roomLevel.waitFor({ timeout: 10000 });
  await page.waitForFunction(() =>
    document.querySelector('dialog [role="meter"]')?.getAttribute("aria-valuenow") === "95",
  );
  assert.match(await roomLevel.getAttribute("aria-valuetext") ?? "", /over the limit/i);
  const limitSlider = page.getByRole("slider", { name: "Volume limit" });
  await limitSlider.press("End");
  assert.match(await roomLevel.getAttribute("aria-valuetext") ?? "", /within the limit/i);
  await limitSlider.fill(String(nextSettings.threshold));
  await checkAccessibility(page, "Live volume settings");
  await page.waitForTimeout(1000);
  assert.equal(await cues(), previous);
  await done.click();
  await page.waitForFunction((before) => window.meterTest.cues === before + 1, previous);
  await page.getByText("A little softer").waitFor();
  await checkAccessibility(page, "Over the limit with reduced motion");
  await button("Mute alerts").click();
  await setLevel(22);
  await page.getByText("Nice volume!").waitFor();
  await page.getByRole("button", { name: "Enter display mode" }).click();
  assert.ok(await stop.isHidden());
  await checkAccessibility(page, "Display mode");
  await button("Exit display mode").click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await particles.waitFor();
  assert.equal((await storedSettings()).reducedMotion, nextSettings.reducedMotion);

  for (const [width, height] of [[280, 653], [320, 568], [390, 844], [768, 1024], [568, 320], [844, 390], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await stop.scrollIntoViewIfNeeded();
    const bounds = await stop.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const clearance = await page.locator(".feedback-detail button").evaluate((el) => {
      const chevron = el.querySelector("svg")!.getBoundingClientRect();
      return { inset: el.getBoundingClientRect().right - chevron.right, gap: chevron.left - el.firstElementChild!.getBoundingClientRect().right };
    });
    assert.ok(clearance.inset >= 12 && clearance.gap >= 4,
      `Activity selector at ${width}×${height} has ${clearance.inset}px inset and ${clearance.gap}px text clearance`);
  }
  await stop.click();
  await focused(start);
  assert.ok(await start.and(page.getByRole("button", { description: "Microphone off" })).isVisible());
  assert.equal(await page.evaluate(() => window.meterTest.stream?.getTracks()[0].readyState), "ended");
  const storage = await page.evaluate(() => Object.keys(localStorage).sort());
  assert.deepEqual(storage, ["voice-meter-room-profiles", "voice-meter-settings"]);
  assert.doesNotMatch(await stored(), /volumeHistory|volumeLevel|samples|averageNoise|rawAudio/);
  assert.equal(await cues(), previous + 1);
  await start.press("Enter");
  await stop.waitFor();
  await settings.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Stop mic" }).press("Enter");
  await focused(start);
  assert.equal(await page.evaluate(() => window.meterTest.stream?.getTracks()[0].readyState), "ended");
  await page.setViewportSize({ width: 568, height: 320 });
  await start.press("Enter");
  await stop.waitFor();
  await settings.press("Enter");
  await page.getByRole("tab", { name: "Rooms" }).click();
  const draft = page.getByLabel("Room name");
  await draft.fill("Choir");
  await page.waitForFunction(() => window.meterTest.listening?.state === "running");
  await page.evaluate(() => window.meterTest.listening!.suspend());
  await page.getByRole("dialog").getByRole("alert").filter({ hasText: "Mic off" }).waitFor();
  await checkAccessibility(page, "Interrupted microphone with a room draft");
  assert.equal(await draft.inputValue(), "Choir");
  await focused(draft);
  assert.ok(await draft.evaluate((el) => {
    const footer = document.querySelector(".drawer-footer")!.getBoundingClientRect();
    return el.getBoundingClientRect().bottom + 6 <= footer.top;
  }), "The drawer footer must leave room for the focused field");
  await page.keyboard.press("Escape");
  await focused(button("Try microphone again"));
  await page.setViewportSize(originalSize);
  assert.equal(await page.evaluate(() => window.meterTest.stream?.getTracks()[0].readyState), "ended");
  await page.evaluate(() => { window.meterTest.unsupported = true; });
  await button("Try microphone again").click();
  await page.getByText("Microphone not supported").waitFor();
  await focused(button("Try demo"));
  const attempts = await requests();
  await button("Try demo").click();
  await button("Exit demo").click();
  assert.equal(await requests(), attempts);
  console.log("Passed permission races, live input, pause, calibration, reduced motion, projector and stop.");

  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const assets = await page.evaluate(async () => {
    const keys = await caches.keys();
    const name = keys.find((key) => key.startsWith("yap-o-meter-static-"))!;
    return (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname);
  });
  assert.ok(assets.includes("/") && assets.some((asset) => asset.endsWith(".js")) && assets.some((asset) => asset.endsWith(".css")));
  assert.ok(!assets.some((asset) => asset.startsWith("/api")));

  const disconnected = once(server, "close");
  server.close();
  server.closeAllConnections();
  await disconnected;
  await page.goto(new URL("/index.html?from=offline", origin).href);
  await start.waitFor();
  const reachable = await page.evaluate(() => fetch("/api/health").then(() => true, () => false));
  assert.equal(reachable, false, "A stopped server cannot serve health from cache");
  await button("Try demo").click();
  await button("Exit demo").click();
  await settings.click();
  await tab("Rooms").click();
  await button("Delete Library").waitFor();
  await done.click();
  assert.equal(await requests(), 0);
  const offlineTab = await page.context().newPage();
  try {
    await offlineTab.goto(new URL("/credits.txt", origin).href);
    assert.match(await offlineTab.locator("body").innerText(), /Twemoji/);
  } finally {
    await offlineTab.close();
  }
  console.log("Passed offline bookmark, demo, rooms and credits with the server stopped and no microphone request.");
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
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  await checkPage(page, `http://127.0.0.1:${address.port}`);
  await context.close();
} finally {
  await browser.close();
  if (server.listening) server.close();
}
