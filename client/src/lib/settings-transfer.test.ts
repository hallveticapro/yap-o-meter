import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type RoomProfile } from "./voice-meter-settings";
import { MAX_SETTINGS_FILE_BYTES, createSettingsExport, parseSettingsImport } from "./settings-transfer";

const profile: RoomProfile = {
  id: "room-1", name: "Room 1", updatedAt: "2026-06-01T12:00:00Z",
  settings: { ...DEFAULT_SETTINGS, threshold: 48, theme: "reading" },
};

describe("settings transfer", () => {
  it("round-trips a v1 export without audio or unknown fields", () => {
    const settings = { ...DEFAULT_SETTINGS, theme: "stars" as const, audioData: [1], volumeHistory: [2] };
    const payload = createSettingsExport(settings, [{ ...profile, rawAudio: [3] } as RoomProfile]);
    expect(Object.keys(payload).sort()).toEqual(["exportedAt", "roomProfiles", "settings", "version"]);
    expect(payload.settings).not.toHaveProperty("audioData");
    expect(payload.settings).not.toHaveProperty("volumeHistory");
    expect(payload.roomProfiles[0]).not.toHaveProperty("rawAudio");
    expect(parseSettingsImport(JSON.stringify(payload))).toEqual({
      settings: { ...DEFAULT_SETTINGS, theme: "stars" }, roomProfiles: [profile], warnings: [],
    });
  });

  it("preserves omitted preferences and migrates legacy partial exports", () => {
    const current = { ...DEFAULT_SETTINGS, threshold: 62, theme: "winter" as const, enableAlerts: false };
    expect(parseSettingsImport(JSON.stringify({ settings: { lowStimulation: true, alertVolume: "35" } }), current)).toEqual({
      settings: { ...current, reducedMotion: true, alertVolume: 35 }, warnings: [],
    });
    expect(parseSettingsImport('{"threshold":55}', current).settings).toEqual({ ...current, threshold: 55 });
  });

  it("preserves names from historical exports that exceed the new profile input limit", () => {
    const legacy = { ...profile, name: "Room ".repeat(30).trim() };
    const payload = createSettingsExport(DEFAULT_SETTINGS, [legacy]);
    expect(payload.roomProfiles[0].name).toBe(legacy.name);
    expect(parseSettingsImport(JSON.stringify(payload)).roomProfiles).toEqual([legacy]);
  });

  it("distinguishes omitted profiles from explicit empty profiles", () => {
    expect(parseSettingsImport('{"settings":{"threshold":50}}')).not.toHaveProperty("roomProfiles");
    expect(parseSettingsImport('{"version":1,"roomProfiles":[]}')).toEqual({ roomProfiles: [], warnings: [] });
  });

  it("accepts the byte limit exactly, including non-ASCII names", () => {
    const room = { ...profile, name: "図書室 🌷" };
    const source = JSON.stringify(createSettingsExport(DEFAULT_SETTINGS, [room]));
    const text = source + " ".repeat(MAX_SETTINGS_FILE_BYTES - new TextEncoder().encode(source).length);
    expect(parseSettingsImport(text).roomProfiles).toEqual([room]);
    expect(() => parseSettingsImport(text + " ")).toThrow(/100 KB/);
  });

  it("rejects a partial import if filling defaults would make its next backup unreadable", () => {
    const room = { ...profile, name: "本".repeat(33_225), settings: { threshold: 55 } };
    const text = JSON.stringify({ roomProfiles: [room] });
    expect(new TextEncoder().encode(text).length).toBeLessThan(MAX_SETTINGS_FILE_BYTES);
    expect(() => parseSettingsImport(text)).toThrow(/shorten.*room/i);
  });

  it("keeps distinct rooms with matching names and warns before import", () => {
    const rooms = [profile, { ...profile, id: "room-2", name: "ROOM 1" }];
    const preview = parseSettingsImport(JSON.stringify({ roomProfiles: rooms }));
    expect(preview.roomProfiles).toEqual(rooms);
    expect(preview.warnings).toEqual([expect.stringMatching(/same name/)]);
  });

  it.each([
    "null", "[]", "{}", "not json", '{"version":2,"settings":{"threshold":40}}',
    '{"settings":null}', '{"settings":{"threshold":"NaN"}}', '{"settings":{"threshold":true}}',
    '{"settings":{"enableAlerts":"false"}}', '{"settings":{"theme":"missing"}}',
    '{"settings":{"alertSound":"missing"}}', '{"roomProfiles":{}}',
  ])("rejects invalid imports before they can replace preferences %s", (text) => {
    expect(() => parseSettingsImport(text)).toThrow(Error);
  });

  it("rejects an entire import when any nested profile is invalid", () => {
    for (const badProfile of [
      { ...profile, settings: null }, { ...profile, name: "" }, { ...profile, updatedAt: "yesterday" },
      { ...profile, settings: { ...profile.settings, showHistory: "false" } },
    ]) {
      expect(() => parseSettingsImport(JSON.stringify({ settings: DEFAULT_SETTINGS, roomProfiles: [profile, badProfile] }))).toThrow();
    }
    expect(() => parseSettingsImport(JSON.stringify({ roomProfiles: [profile, profile] }))).toThrow();
    expect(() => parseSettingsImport(JSON.stringify({ roomProfiles: Array.from({ length: 13 }, (_, index) => ({ ...profile, id: String(index) })) }))).toThrow(/12/);
  });

  it("bounds file size by UTF-8 bytes and reports normalization in the preview", () => {
    expect(() => parseSettingsImport(" ".repeat(MAX_SETTINGS_FILE_BYTES + 1))).toThrow(/100 KB/);
    const multibyte = JSON.stringify({ settings: DEFAULT_SETTINGS, extra: "🌸".repeat(30_000) });
    expect(multibyte.length).toBeLessThan(MAX_SETTINGS_FILE_BYTES);
    expect(() => parseSettingsImport(multibyte)).toThrow(/100 KB/);
    const result = parseSettingsImport('{"settings":{"threshold":200,"audioData":[1]}}');
    expect(result.settings?.threshold).toBe(100);
    expect(result.settings).not.toHaveProperty("audioData");
    expect(result.warnings).toHaveLength(2);
  });
});
