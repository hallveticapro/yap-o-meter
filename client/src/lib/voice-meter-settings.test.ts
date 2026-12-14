import { describe, expect, it, vi } from "vitest";
import {
  CLASSROOM_PRESETS,
  DEFAULT_SETTINGS,
  MAX_ROOM_PROFILES,
  THEMES,
  applyPreset,
  createRoomProfile,
  recommendCalibrationSettings,
  sanitizeRoomProfiles,
  sanitizeSettings,
} from "./voice-meter-settings";

describe("voice meter settings", () => {
  it("sanitizes persisted settings with defaults and clamps numeric values", () => {
    const settings = sanitizeSettings({
      threshold: 200,
      alertVolume: -1,
      sensitivity: 99,
    });

    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(settings.threshold).toBe(100);
    expect(settings.alertVolume).toBe(0);
    expect(settings.sensitivity).toBe(10);
  });

  it("migrates older low-stimulation settings into reduced motion", () => {
    const settings = sanitizeSettings({
      reducedMotion: false,
      lowStimulation: true,
    });

    expect(settings.reducedMotion).toBe(true);
    expect(settings).not.toHaveProperty("lowStimulation");
  });

  it("applies classroom presets without changing unrelated display settings", () => {
    const preset = CLASSROOM_PRESETS.find((item) => item.id === "silent");
    expect(preset).toBeDefined();

    const settings = applyPreset(
      { ...DEFAULT_SETTINGS, reducedMotion: true },
      preset!,
    );

    expect(settings.threshold).toBe(preset!.threshold);
    expect(settings.sensitivity).toBe(preset!.sensitivity);
    expect(settings.reducedMotion).toBe(true);
  });

  it("recommends a safer threshold from room baseline samples", () => {
    expect(
      recommendCalibrationSettings(20, DEFAULT_SETTINGS).recommendedThreshold,
    ).toBe(45);
    expect(
      recommendCalibrationSettings(100, DEFAULT_SETTINGS).recommendedThreshold,
    ).toBe(88);
  });

  it("creates local room profiles without exposing audio data", () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("profile-id");

    const profile = createRoomProfile("Room 12", DEFAULT_SETTINGS);

    expect(profile.id).toBe("profile-id");
    expect(profile.name).toBe("Room 12");
    expect(profile.settings).toEqual(DEFAULT_SETTINGS);
    expect(profile).not.toHaveProperty("volumeHistory");
  });

  it.each([null, undefined, 4, "settings", [], true])("uses safe defaults for non-object input %s", (value) => {
    expect(sanitizeSettings(value)).toEqual(DEFAULT_SETTINGS);
  });

  it("rejects invalid values without preserving unknown data", () => {
    expect(sanitizeSettings({
      theme: "missing", threshold: Number.NaN, sensitivity: Infinity, alertVolume: "no",
      showThreshold: "false", enableAlerts: 0, alertSound: { toString: () => "bell" },
      showHistory: null, reducedMotion: "true", preset: "loud", audioData: [1, 2, 3],
    })).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings({ threshold: "48", sensitivity: "4", alertVolume: "0" })).toMatchObject({ threshold: 48, sensitivity: 4, alertVolume: 0 });
  });

  it("keeps every sanitized value finite, bounded and idempotent across malformed inputs", () => {
    const values: unknown[] = [undefined, null, false, true, "", " ", "bad", "Infinity", NaN, Infinity, -Infinity, {}, [], -100, 0, 1, 5, 70, 100, 101, "50"];
    for (const value of values) {
      const settings = sanitizeSettings(Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((key) => [key, value])));
      expect(Object.keys(settings).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
      expect(settings.threshold).toBeGreaterThanOrEqual(0);
      expect(settings.threshold).toBeLessThanOrEqual(100);
      expect(settings.alertVolume).toBeGreaterThanOrEqual(0);
      expect(settings.alertVolume).toBeLessThanOrEqual(100);
      expect(settings.sensitivity).toBeGreaterThanOrEqual(1);
      expect(settings.sensitivity).toBeLessThanOrEqual(10);
      expect(THEMES.some((theme) => theme.id === settings.theme)).toBe(true);
      expect(sanitizeSettings(settings)).toEqual(settings);
    }
  });

  it("recovers valid legacy profiles while filtering malformed and duplicate records", () => {
    const profile = { id: "room-1", name: " Room 1 ", updatedAt: "2026-06-01T12:00:00Z", settings: { threshold: 51, lowStimulation: true }, audioData: [1] };
    const profiles = sanitizeRoomProfiles([null, { ...profile, settings: null }, profile, { ...profile, name: "Duplicate" }]);
    expect(profiles).toEqual([{
      id: "room-1", name: "Room 1", updatedAt: profile.updatedAt,
      settings: { ...DEFAULT_SETTINGS, threshold: 51, reducedMotion: true },
    }]);
    expect(sanitizeRoomProfiles({ profiles: [profile] })).toEqual([]);
    expect(sanitizeRoomProfiles(Array.from({ length: 20 }, (_, index) => ({ ...profile, id: `room-${index}` })))).toHaveLength(MAX_ROOM_PROFILES);
  });
});
