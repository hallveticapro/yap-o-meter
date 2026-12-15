import { magnitudeGain, maximumLevel } from "./audio-level";

export type AlertSound = "shush" | "ding" | "chime" | "bell";

export const THEMES = [
  { id: "balls", name: "Bouncing Balls", group: "General" },
  { id: "faces", name: "Emojis", group: "General" },
  { id: "stars", name: "Stars", group: "General" },
  { id: "hearts", name: "Hearts", group: "General" },
  { id: "geometric", name: "Geometric Shapes", group: "General" },
  { id: "science", name: "Science Lab", group: "School" },
  { id: "math", name: "Math Class", group: "School" },
  { id: "reading", name: "Reading Time", group: "School" },
  { id: "spring", name: "Spring Garden", group: "Seasons" },
  { id: "summer", name: "Summer Beach", group: "Seasons" },
  { id: "fall", name: "Fall Leaves", group: "Seasons" },
  { id: "winter", name: "Winter Wonderland", group: "Seasons" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const MAX_ROOM_PROFILES = 12;
export const MAX_PROFILE_NAME_LENGTH = 80;
export const ALERT_RESET_MARGIN = 4;
const MAX_CALIBRATED_LIMIT = 88;

export type ClassroomPresetId =
  | "custom"
  | "silent"
  | "partner"
  | "group"
  | "transition"
  | "indoor-recess";

export interface VoiceMeterSettings {
  theme: ThemeId;
  threshold: number;
  showThreshold: boolean;
  enableAlerts: boolean;
  alertSound: AlertSound;
  alertVolume: number;
  sensitivity: number;
  reducedMotion: boolean;
  showHistory: boolean;
  preset: ClassroomPresetId;
}

export interface ClassroomPreset {
  id: ClassroomPresetId;
  name: string;
  description: string;
  threshold: number;
  sensitivity: number;
  enableAlerts: boolean;
}

export interface CalibrationSuggestion {
  averageNoise: number;
  expectedNoise: number;
  recommendedThreshold: number;
  recommendedSensitivity: number;
}

export interface RoomProfile {
  id: string;
  name: string;
  settings: VoiceMeterSettings;
  updatedAt: string;
}

export const DEFAULT_SETTINGS: VoiceMeterSettings = {
  theme: "balls",
  threshold: 70,
  showThreshold: true,
  enableAlerts: true,
  alertSound: "shush",
  alertVolume: 50,
  sensitivity: 5,
  reducedMotion: false,
  showHistory: true,
  preset: "custom",
};

export const CLASSROOM_PRESETS: ClassroomPreset[] = [
  {
    id: "silent",
    name: "Silent Work",
    description: "Independent reading, writing, or testing",
    threshold: 42,
    sensitivity: 6,
    enableAlerts: true,
  },
  {
    id: "partner",
    name: "Partner Talk",
    description: "Quiet two-person collaboration",
    threshold: 58,
    sensitivity: 5,
    enableAlerts: true,
  },
  {
    id: "group",
    name: "Group Work",
    description: "Small group discussion",
    threshold: 70,
    sensitivity: 5,
    enableAlerts: true,
  },
  {
    id: "transition",
    name: "Transitions",
    description: "Moving between activities",
    threshold: 82,
    sensitivity: 4,
    enableAlerts: false,
  },
  {
    id: "indoor-recess",
    name: "Indoor Recess",
    description: "Higher energy classroom time",
    threshold: 92,
    sensitivity: 3,
    enableAlerts: false,
  },
];

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteSetting(value: unknown, fallback: number, min: number, max: number) {
  const numeric = typeof value === "string" && value.trim() !== ""
    ? Number(value)
    : value;
  return typeof numeric === "number" && Number.isFinite(numeric)
    ? clamp(numeric, min, max)
    : fallback;
}

function booleanSetting(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

export function sanitizeSettings(value: unknown): VoiceMeterSettings {
  const settings = isRecord(value) ? value : {};
  const theme = THEMES.find((item) => item.id === settings.theme)?.id;
  const alertSound = typeof settings.alertSound === "string" && ["shush", "ding", "chime", "bell"].includes(settings.alertSound)
    ? settings.alertSound as AlertSound
    : DEFAULT_SETTINGS.alertSound;
  const preset = settings.preset === "custom" || CLASSROOM_PRESETS.some((item) => item.id === settings.preset)
    ? settings.preset as ClassroomPresetId
    : DEFAULT_SETTINGS.preset;
  return {
    theme: theme ?? DEFAULT_SETTINGS.theme,
    threshold: finiteSetting(settings.threshold, DEFAULT_SETTINGS.threshold, 0, 100),
    showThreshold: booleanSetting(settings.showThreshold, DEFAULT_SETTINGS.showThreshold),
    enableAlerts: booleanSetting(settings.enableAlerts, DEFAULT_SETTINGS.enableAlerts),
    alertSound,
    alertVolume: finiteSetting(settings.alertVolume, DEFAULT_SETTINGS.alertVolume, 0, 100),
    sensitivity: finiteSetting(settings.sensitivity, DEFAULT_SETTINGS.sensitivity, 1, 10),
    reducedMotion: booleanSetting(settings.reducedMotion, DEFAULT_SETTINGS.reducedMotion) || settings.lowStimulation === true,
    showHistory: booleanSetting(settings.showHistory, DEFAULT_SETTINGS.showHistory),
    preset,
  };
}

export function applyPreset(
  settings: VoiceMeterSettings,
  preset: ClassroomPreset,
): VoiceMeterSettings {
  return {
    ...settings,
    threshold: preset.threshold,
    sensitivity: preset.sensitivity,
    enableAlerts: preset.enableAlerts,
    preset: preset.id,
  };
}

export function recommendCalibrationSettings(
  averageNoise: number,
  currentSettings: Pick<VoiceMeterSettings, "threshold" | "sensitivity">,
  meanMagnitude?: number,
): CalibrationSuggestion {
  const average = finiteSetting(averageNoise, 0, 0, 100);
  const current = finiteSetting(currentSettings.sensitivity, DEFAULT_SETTINGS.sensitivity, 1, 10);
  const signal = finiteSetting(meanMagnitude, Math.min(255, average / magnitudeGain(current)), 0, 255);
  const adjustment = average > 45 ? -1 : average < 12 ? 1 : 0;
  let sensitivity = clamp(Math.round(current + adjustment), 2, 10);
  while (sensitivity > 2 && signal * magnitudeGain(sensitivity) > MAX_CALIBRATED_LIMIT - ALERT_RESET_MARGIN) {
    sensitivity--;
  }
  const expectedNoise = signal * magnitudeGain(sensitivity);
  const ceiling = Math.min(MAX_CALIBRATED_LIMIT, maximumLevel(sensitivity) - 1);

  return {
    averageNoise: Math.round(average),
    expectedNoise: Math.round(expectedNoise),
    recommendedThreshold: Math.round(clamp(expectedNoise + 25, 35, ceiling)),
    recommendedSensitivity: sensitivity,
  };
}

export function createRoomProfile(
  name: string,
  settings: VoiceMeterSettings,
): RoomProfile {
  return {
    id: crypto.randomUUID(),
    name: name.trim().slice(0, MAX_PROFILE_NAME_LENGTH),
    settings: sanitizeSettings(settings),
    updatedAt: new Date().toISOString(),
  };
}

export function isRoomProfile(value: unknown): value is RoomProfile {
  if (!isRecord(value) || !isRecord(value.settings)) return false;
  const persisted = value.settings;
  const settings = sanitizeSettings(persisted);
  return (
    typeof value.id === "string" && value.id.trim().length > 0 && value.id.length <= 128 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt)) &&
    Object.entries(settings).every(([key, item]) => persisted[key] === item)
  );
}

export function sanitizeRoomProfiles(value: unknown): RoomProfile[] {
  if (!Array.isArray(value)) return [];
  const profiles: RoomProfile[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (!isRecord(item) || !isRecord(item.settings) ||
      typeof item.id !== "string" || !item.id.trim() || item.id.length > 128 ||
      typeof item.name !== "string" || !item.name.trim() ||
      typeof item.updatedAt !== "string" || !Number.isFinite(Date.parse(item.updatedAt)) ||
      ids.has(item.id)) continue;
    profiles.push({
      id: item.id,
      name: item.name.trim(),
      settings: sanitizeSettings(item.settings),
      updatedAt: item.updatedAt,
    });
    ids.add(item.id);
    if (profiles.length === MAX_ROOM_PROFILES) break;
  }
  return profiles;
}
