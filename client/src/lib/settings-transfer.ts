import {
  ALERT_SOUNDS,
  CLASSROOM_PRESETS,
  DEFAULT_SETTINGS,
  MAX_ROOM_PROFILES,
  THEMES,
  isRecord,
  isStoredRoom,
  sanitizeRoomProfiles,
  sanitizeSettings,
  type RoomProfile,
  type VoiceMeterSettings,
} from "./voice-meter-settings";

export const MAX_SETTINGS_FILE_BYTES = 100_000;
const sizeMessage = "Choose a settings file up to 100 KB.";

function exceedsSizeLimit(text: string) {
  return text.length > MAX_SETTINGS_FILE_BYTES || new TextEncoder().encode(text).byteLength > MAX_SETTINGS_FILE_BYTES;
}

export interface SettingsImportPreview {
  settings?: VoiceMeterSettings;
  roomProfiles?: RoomProfile[];
  warnings: string[];
}

const booleanKeys = ["showThreshold", "enableAlerts", "reducedMotion", "showHistory", "lowStimulation"];
const numberKeys = ["threshold", "alertVolume", "sensitivity"];
const settingsKeys = new Set([...Object.keys(DEFAULT_SETTINGS), "lowStimulation"]);

function parseImportSettings(value: unknown, base: VoiceMeterSettings, warnings: string[]): VoiceMeterSettings {
  if (!isRecord(value) || !Object.keys(value).some((key) => settingsKeys.has(key))) {
    throw new Error("This file does not contain usable meter settings.");
  }
  for (const key of booleanKeys) {
    if (key in value && typeof value[key] !== "boolean") {
      throw new Error(`The ${key} preference must be true or false.`);
    }
  }
  for (const key of numberKeys) {
    if (!(key in value)) continue;
    const item = value[key];
    if ((typeof item !== "number" && (typeof item !== "string" || item.trim() === "")) || !Number.isFinite(Number(item))) {
      throw new Error(`The ${key} preference must be a finite number.`);
    }
  }
  if ("theme" in value && !THEMES.some((item) => item.id === value.theme)) {
    throw new Error("This file uses an unknown visual theme.");
  }
  if ("alertSound" in value && !ALERT_SOUNDS.some((sound) => sound === value.alertSound)) {
    throw new Error("This file uses an unknown alert sound.");
  }
  if ("preset" in value && value.preset !== "custom" && !CLASSROOM_PRESETS.some((item) => item.id === value.preset)) {
    throw new Error("This file uses an unknown classroom preset.");
  }
  const settings = sanitizeSettings({ ...base, ...value });
  if (numberKeys.some((key) => key in value && Number(value[key]) !== settings[key as keyof VoiceMeterSettings])) {
    warnings.push("Values outside the meter's range were adjusted to fit.");
  }
  if (Object.keys(value).some((key) => !settingsKeys.has(key))) {
    warnings.push("Extra fields were excluded. Only meter preferences will be imported.");
  }
  return settings;
}

export function parseSettingsImport(text: string, currentSettings: VoiceMeterSettings = DEFAULT_SETTINGS): SettingsImportPreview {
  if (exceedsSizeLimit(text)) throw new Error(sizeMessage);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON. Choose a Yap-o-Meter settings export.");
  }
  if (!isRecord(parsed)) throw new Error("Choose a Yap-o-Meter settings export.");
  if ("version" in parsed && parsed.version !== 1) {
    throw new Error("This settings version is not supported. Export it from a compatible Yap-o-Meter version.");
  }
  const warnings: string[] = [];
  const preview: SettingsImportPreview = { warnings };
  if ("settings" in parsed) {
    preview.settings = parseImportSettings(parsed.settings, currentSettings, warnings);
  } else if (Object.keys(parsed).some((key) => settingsKeys.has(key))) {
    preview.settings = parseImportSettings(parsed, currentSettings, warnings);
  }
  if ("roomProfiles" in parsed) {
    if (!Array.isArray(parsed.roomProfiles) || parsed.roomProfiles.length > MAX_ROOM_PROFILES) {
      throw new Error(`A settings file can contain up to ${MAX_ROOM_PROFILES} room profiles.`);
    }
    const ids = new Set<string>();
    const names = new Set<string>();
    preview.roomProfiles = parsed.roomProfiles.map((profile, index) => {
      if (!isStoredRoom(profile) || ids.has(profile.id)) {
        throw new Error(`Room profile ${index + 1} is invalid. Your current preferences have not changed.`);
      }
      ids.add(profile.id);
      const name = profile.name.trim();
      if (names.has(name.toLowerCase())) warnings.push("Rooms with the same name will be numbered in the list.");
      names.add(name.toLowerCase());
      return {
        id: profile.id,
        name,
        updatedAt: profile.updatedAt,
        settings: parseImportSettings(profile.settings, DEFAULT_SETTINGS, warnings),
      };
    });
  }
  if (!preview.settings && !preview.roomProfiles) {
    throw new Error("This file does not contain meter settings or room profiles.");
  }
  if (preview.roomProfiles) {
    const backup = createSettingsExport(preview.settings ?? currentSettings, preview.roomProfiles);
    if (exceedsSizeLimit(JSON.stringify(backup))) {
      throw new Error("A full backup would exceed 100 KB. Shorten the longest room names and try again.");
    }
  }
  preview.warnings = [...new Set(warnings)];
  return preview;
}

export async function readSettingsFile(file: File, currentSettings: VoiceMeterSettings) {
  if (file.size > MAX_SETTINGS_FILE_BYTES) throw new Error(sizeMessage);
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error("Could not read this file. Choose a local copy and try again.");
  }
  return parseSettingsImport(text, currentSettings);
}

export function createSettingsExport(settings: VoiceMeterSettings, roomProfiles: RoomProfile[]) {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: sanitizeSettings(settings),
    roomProfiles: sanitizeRoomProfiles(roomProfiles),
  };
}
