import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Check, Download, Save, Trash2, Upload } from "lucide-react";
import {
  MAX_PROFILE_NAME_LENGTH,
  MAX_ROOM_PROFILES,
  createRoomProfile,
  type RoomProfile,
  type VoiceMeterSettings,
} from "@/lib/voice-meter-settings";
import {
  MAX_SETTINGS_FILE_BYTES,
  createSettingsExport,
  parseSettingsImport,
  type SettingsImportPreview,
} from "@/lib/settings-transfer";

interface RoomProfilesProps {
  settings: VoiceMeterSettings;
  profiles: RoomProfile[];
  onProfiles: (profiles: RoomProfile[]) => void;
  onSettings: (settings: VoiceMeterSettings) => void;
}

type Confirmation =
  | { type: "remove"; profile: RoomProfile }
  | { type: "replace"; profile: RoomProfile }
  | { type: "import"; preview: SettingsImportPreview };

export default function RoomProfiles({ settings, profiles, onProfiles, onSettings }: RoomProfilesProps) {
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const existing = profiles.find((item) => item.name.toLowerCase() === name.trim().toLowerCase());
  const full = profiles.length >= MAX_ROOM_PROFILES && !existing;

  const save = (replace?: RoomProfile) => {
    const profile = createRoomProfile(name, settings);
    onProfiles([profile, ...profiles.filter((item) => item.id !== replace?.id)]);
    setName("");
    setNotice(`Saved “${profile.name}”.`);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || full) return;
    setNotice("");
    if (existing) setConfirmation({ type: "replace", profile: existing });
    else save();
  };

  const exportFile = () => {
    const payload = createSettingsExport(settings, profiles);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "yap-o-meter-settings.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setReading(true);
    setNotice("");
    try {
      if (file.size > MAX_SETTINGS_FILE_BYTES) throw new Error("Choose a settings file under 100 KB.");
      const preview = parseSettingsImport(await file.text(), settings);
      setConfirmation({ type: "import", preview });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not read this settings file.");
    } finally {
      setReading(false);
    }
  };

  const confirm = () => {
    if (!confirmation) return;
    if (confirmation.type === "import") {
      const { settings: imported, roomProfiles } = confirmation.preview;
      if (imported) onSettings(imported);
      if (roomProfiles) onProfiles(roomProfiles);
      setNotice("Import complete.");
    } else if (confirmation.type === "remove") {
      onProfiles(profiles.filter((item) => item.id !== confirmation.profile.id));
      setNotice(`Removed “${confirmation.profile.name}”.`);
    } else {
      save(confirmation.profile);
    }
    setConfirmation(null);
  };

  if (confirmation) {
    return (
      <div className="panel-section confirmation">
        {confirmation.type === "import" ? (
          <>
            <h3>Review import</h3>
            {confirmation.preview.settings && (
              <p>This replaces your current settings with a {confirmation.preview.settings.threshold}% limit and sensitivity {confirmation.preview.settings.sensitivity}.</p>
            )}
            {confirmation.preview.roomProfiles && (
              <>
                <p>This replaces all {profiles.length} saved rooms with {confirmation.preview.roomProfiles.length} from the file.</p>
                <ul>{confirmation.preview.roomProfiles.map((item) => <li key={item.id}>{item.name}</li>)}</ul>
              </>
            )}
            {confirmation.preview.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          </>
        ) : (
          <>
            <h3>{confirmation.type === "remove" ? "Delete" : "Replace"} “{confirmation.profile.name}”?</h3>
            <p>{confirmation.type === "remove" ? "This removes the saved room from this browser. Your current settings will stay the same." : "This saves the current settings over the existing room."}</p>
          </>
        )}
        <div className="button-row">
          <button className="action secondary" onClick={() => setConfirmation(null)}>Cancel</button>
          <button className={confirmation.type === "remove" ? "action danger" : "action primary"} onClick={confirm}>
            {confirmation.type === "import" ? "Apply import" : confirmation.type === "remove" ? "Delete room" : "Replace room"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <section className="panel-section">
        <h3>Room profiles</h3>
        <p>Save this setup in your browser for next time.</p>
        <form onSubmit={submit} className="save-room">
          <label htmlFor="room-name">Room name</label>
          <div className="button-row">
            <input
              id="room-name" type="text" value={name} maxLength={MAX_PROFILE_NAME_LENGTH}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Reading corner" autoComplete="off"
            />
            <button className="action primary" type="submit" disabled={!name.trim() || full || reading}>
              <Save /> Save
            </button>
          </div>
        </form>
        {full && <p>All {MAX_ROOM_PROFILES} spaces are in use. Enter an existing name to replace a room.</p>}
        {profiles.map((profile) => (
          <div key={profile.id} className="saved-room">
            <button
              disabled={reading}
              onClick={() => {
                onSettings(profile.settings);
                setNotice(`Applied “${profile.name}”.`);
              }}
            >
              <strong>{profile.name}</strong>
              <span>Limit {profile.settings.threshold}% · Sensitivity {profile.settings.sensitivity}</span>
            </button>
            <button
              className="icon-button"
              aria-label={`Delete ${profile.name}`}
              onClick={() => setConfirmation({ type: "remove", profile })}
              disabled={reading}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <div role="status" className="room-message">
          {notice && (notice.startsWith("Applied") || notice.startsWith("Saved")) && <Check />}
          {reading ? "Reading settings…" : notice}
        </div>
      </section>
      <section className="panel-section">
        <h3>Move settings</h3>
        <p>Export settings and rooms to a file. Audio and volume history are never included.</p>
        <div className="button-row">
          <button className="action secondary" onClick={exportFile}><Download /> Export</button>
          <button className="action secondary" onClick={() => fileInput.current?.click()} disabled={reading}><Upload /> Import</button>
        </div>
        <input ref={fileInput} hidden type="file" accept=".json,application/json" onChange={importFile} />
      </section>
    </>
  );
}
