import { useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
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
  readSettingsFile,
  type SettingsImportPreview,
} from "@/lib/settings-transfer";

interface RoomProfilesProps {
  settings: VoiceMeterSettings;
  profiles: RoomProfile[];
  onProfiles: (profiles: RoomProfile[]) => boolean;
  onSettings: (settings: VoiceMeterSettings) => void;
}

type Review =
  | { type: "remove" | "replace"; profile: RoomProfile }
  | { type: "import"; preview: SettingsImportPreview };

type Notice = {
  area: "rooms" | "transfer" | "error";
  text: string;
  applied?: RoomProfile;
};

const changedElsewhere: Notice = {
  area: "rooms", text: "Rooms changed in another tab. Review the updated list and try again.",
};

function matches(profiles: RoomProfile[], name: string) {
  const key = name.trim().toLowerCase();
  return profiles.filter((item) => item.name.toLowerCase() === key);
}

function roomLabel(profile: RoomProfile, profiles: RoomProfile[]) {
  const group = matches(profiles, profile.name);
  return group.length < 2 ? profile.name : `${profile.name} (${group.indexOf(profile) + 1} of ${group.length})`;
}

function ImportDetails({ preview, count }: { preview: SettingsImportPreview; count: number }) {
  const { settings, roomProfiles, warnings } = preview;
  return (
    <>
      {settings && (
        <p>This replaces your current settings with a {settings.threshold}% limit and sensitivity {settings.sensitivity}.</p>
      )}
      {roomProfiles && (
        <>
          <p>This replaces all {count} saved rooms with {roomProfiles.length} from the file.</p>
          <ul>{roomProfiles.map((room) => <li key={room.id}>{roomLabel(room, roomProfiles)}</li>)}</ul>
        </>
      )}
      {warnings.map((warning) => <p key={warning}>{warning}</p>)}
    </>
  );
}

export default function RoomProfiles({ settings, profiles, onProfiles, onSettings }: RoomProfilesProps) {
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [review, setReview] = useState<(Review & { snapshot: RoomProfile[] }) | null>(null);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const transferMessage = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const existing = matches(profiles, name);
  const full = profiles.length >= MAX_ROOM_PROFILES && !existing.length;
  const canSave = name.trim() && !full && !reading && existing.length <= 1;

  useLayoutEffect(() => {
    if (review && review.snapshot !== profiles) {
      setReview(null);
      setNotice(changedElsewhere);
    } else if (review) {
      heading.current?.focus();
    } else if (trigger.current) {
      const control = trigger.current;
      trigger.current = null;
      if (control.isConnected && !control.matches(":disabled")) control.focus();
      else nameInput.current?.focus();
    }
  }, [review, profiles, notice]);

  useLayoutEffect(() => {
    if (notice?.area === "transfer" || notice?.area === "error") {
      transferMessage.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [notice]);

  const updateRooms = (rooms: RoomProfile[]) => {
    if (onProfiles(rooms)) return true;
    setNotice(changedElsewhere);
    return false;
  };

  const save = (replace?: RoomProfile) => {
    const profile = createRoomProfile(name, settings);
    if (replace) profile.id = replace.id;
    if (!updateRooms([profile, ...profiles.filter((item) => item.id !== profile.id)])) return;
    setName("");
    setNotice({ area: "rooms", text: `Saved “${profile.name}”.` });
    nameInput.current?.focus();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    if (!existing.length) return save();
    trigger.current = nameInput.current;
    setReview({ type: "replace", profile: existing[0], snapshot: profiles });
  };

  const exportFile = () => {
    try {
      const payload = createSettingsExport(settings, profiles);
      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const link = document.createElement("a");
      link.href = url;
      link.download = "yap-o-meter-settings.json";
      link.click();
      setNotice(blob.size > MAX_SETTINGS_FILE_BYTES
        ? { area: "error", text: "This backup exceeds 100 KB. Shorten the longest room names in the file before importing it." }
        : { area: "transfer", text: "Check your downloads for yap-o-meter-settings.json." });
    } catch {
      setNotice({ area: "error", text: "Could not start the download. Check your browser’s download permissions and try again." });
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setReading(true);
    setNotice(null);
    try {
      const preview = await readSettingsFile(file, settings);
      setReview({ type: "import", preview, snapshot: profiles });
    } catch (error) {
      setNotice({ area: "error", text: error instanceof Error ? error.message : "Could not read this settings file." });
    } finally {
      trigger.current = importButton.current;
      setReading(false);
    }
  };

  const confirm = () => {
    if (!review) return;
    setReview(null);
    if (review.type === "import") {
      const { settings: imported, roomProfiles } = review.preview;
      if (roomProfiles && !updateRooms(roomProfiles)) return;
      if (imported) onSettings(imported);
      setNotice({ area: "transfer", text: "Import complete." });
    } else if (review.type === "remove") {
      if (!updateRooms(profiles.filter((item) => item.id !== review.profile.id))) return;
      setNotice({ area: "rooms", text: `Removed “${roomLabel(review.profile, profiles)}”.` });
    } else {
      save(review.profile);
    }
  };

  return (
    <>
      {review && (
        <div className="panel-section">
          <h3 ref={heading} tabIndex={-1}>
            {review.type === "import" ? "Review import" :
              `${review.type === "remove" ? "Delete" : "Replace"} “${roomLabel(review.profile, review.snapshot)}”?`}
          </h3>
          {review.type === "import" ? <ImportDetails preview={review.preview} count={profiles.length} /> : (
            <p>{review.type === "remove"
              ? "This removes the saved room from this browser. Your current settings will stay the same."
              : "This saves the current settings over the existing room."}</p>
          )}
          <div className="button-row">
            <button className="action secondary" onClick={() => setReview(null)}>Cancel</button>
            <button className={review.type === "remove" ? "action danger" : "action primary"} onClick={confirm}>
              {review.type === "import" ? "Apply import" : review.type === "remove" ? "Delete room" : "Replace room"}
            </button>
          </div>
        </div>
      )}
      <div hidden={!!review}>
        <section className="panel-section">
          <h3>Room profiles</h3>
          <p>Save this setup in your browser. Choose a room to apply its settings.</p>
          <form onSubmit={submit} className="save-room">
            <label htmlFor="room-name">Room name</label>
            <div className="button-row">
              <input
                ref={nameInput} id="room-name" type="text" value={name} maxLength={MAX_PROFILE_NAME_LENGTH}
                onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: "nearest" })}
                onChange={(event) => { setName(event.target.value); setNotice(null); }}
                placeholder="e.g. Reading corner" autoComplete="off"
              />
              <button className="action primary" type="submit" disabled={!canSave}>
                <Save /> Save
              </button>
            </div>
          </form>
          {full && <p>All {MAX_ROOM_PROFILES} spaces are in use. Enter an existing name to replace a room.</p>}
          {existing.length > 1 && <p role="status">Several rooms share this name. Use a new name or remove a duplicate first.</p>}
          <div role="status" className="room-message">{notice?.area === "rooms" && notice.text}</div>
          {profiles.map((profile) => {
            const label = roomLabel(profile, profiles);
            return (
              <div key={profile.id} className="saved-room">
                <button
                  disabled={reading}
                  onClick={() => {
                    onSettings(profile.settings);
                    setNotice({ area: "rooms", text: `Applied “${label}”.`, applied: profile });
                  }}
                >
                  <strong>{label} {notice?.applied === profile && <Check />}</strong>
                  <span>Limit {profile.settings.threshold}% · Sensitivity {profile.settings.sensitivity}</span>
                </button>
                <button
                  className="icon-button"
                  aria-label={`Delete ${label}`}
                  onClick={(event) => {
                    trigger.current = event.currentTarget;
                    setReview({ type: "remove", profile, snapshot: profiles });
                  }}
                  disabled={reading}
                >
                  <Trash2 />
                </button>
              </div>
            );
          })}
        </section>
        <section className="panel-section">
          <h3>Move settings</h3>
          <p>Export settings and rooms to a file. Audio and volume history are never included.</p>
          <div className="button-row">
            <button className="action secondary" onClick={exportFile} disabled={reading}><Download /> Export</button>
            <button ref={importButton} className="action secondary" onClick={() => fileInput.current?.click()} disabled={reading}>
              <Upload /> Import
            </button>
          </div>
          <input ref={fileInput} hidden type="file" accept=".json,application/json" onChange={importFile} />
          <div
            ref={transferMessage}
            role={notice?.area === "error" ? "alert" : "status"}
            className={notice?.area === "error" ? "notice error" : "room-message"}
          >
            {reading ? "Reading settings…" : notice && notice.area !== "rooms" && notice.text}
          </div>
        </section>
      </div>
    </>
  );
}
