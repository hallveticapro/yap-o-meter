import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowLeftRight, AudioLines, BookOpen, Check, Coffee, DoorOpen, GraduationCap, Headphones,
  MicOff, Palette, Play, ScanLine, Settings2, Square, UsersRound, Volume2, VolumeX,
} from "lucide-react";
import {
  CALIBRATION_SECONDS, CLASSROOM_PRESETS, THEMES,
  type ClassroomPreset, type RoomProfile, type VoiceMeterSettings,
} from "@/lib/voice-meter-settings";
import { ALERT_NAMES } from "@/lib/alert-player";
import { maximumLevel } from "@/lib/audio-level";
import Dialog from "./dialog";
import RoomProfiles from "./room-profiles";

const tabs = [
  { title: "Classroom", icon: Settings2 },
  { title: "Themes", icon: Palette },
  { title: "Sound", icon: Volume2 },
  { title: "Rooms", icon: DoorOpen },
];

const presetIcons = {
  silent: BookOpen, partner: UsersRound, group: GraduationCap,
  transition: ArrowLeftRight, "indoor-recess": Play, custom: Settings2,
};

interface SettingsSidebarProps {
  initialTab: number;
  micInterrupted: boolean;
  onClose: () => void;
  settings: VoiceMeterSettings;
  onChange: (change: Partial<VoiceMeterSettings>) => void;
  onApplyPreset: (preset: ClassroomPreset) => void;
  onCalibrate: () => void;
  canCalibrate: boolean;
  roomLevel?: number;
  deviceMotion: boolean;
  onStop?: () => void;
  onPreview: () => void;
  onStopPreview: () => void;
  previewing: boolean;
  soundError: boolean;
  roomProfiles: RoomProfile[];
  onProfiles: (profiles: RoomProfile[]) => boolean;
  warning: string | null;
}

function Range({ title, value, onChange, max = 100 }: {
  title: string;
  value: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const min = max === 100 ? 0 : 1;
  const label = max === 100 ? `${value}%` : `${value} / 10`;
  return (
    <div className="range-field">
      <label htmlFor={id}>{title} <span aria-hidden="true">{label}</span></label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        aria-valuetext={label}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        style={{ backgroundSize: `${100 * (value - min) / (max - min)}% 6px` }}
      />
    </div>
  );
}

function VolumeHeading({ level, limit }: { level?: number; limit: number }) {
  if (level === undefined) return <h3>Volume</h3>;
  const over = level > limit;
  return (
    <div className={over ? "room-level above" : "room-level"}>
      <h3>Volume</h3>
      <span role="meter" aria-label="Current room volume" aria-valuenow={level}
        aria-valuetext={`${level}%, ${over ? "over" : "within"} the limit of ${limit}%`}>
        <AudioLines /> Room now <strong>{level}%</strong>
      </span>
      <div className="level-track" aria-hidden="true">
        <span style={{ width: `${level}%` }} />
        <span className="level-marker" style={{ left: `${limit}%` }} />
      </div>
    </div>
  );
}

function Toggle({ title, checked, onChange, disabled }: {
  title: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="switch-row">
      {title}
      <input type="checkbox" role="switch" checked={checked} disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)} />
    </label>
  );
}

function Credits() {
  return (
    <footer className="credits">
      <p>Made for educators by Andrew Hall</p>
      <div>
        <a href="https://github.com/hallveticapro/yap-o-meter" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="https://www.threads.net/@hallveticapro" target="_blank" rel="noopener noreferrer">Threads</a>
        <a href="https://www.instagram.com/hallveticapro" target="_blank" rel="noopener noreferrer">Instagram</a>
        <a href="https://www.tiktok.com/@hallveticapro" target="_blank" rel="noopener noreferrer">TikTok</a>
      </div>
      <a className="support" href="https://buymeacoffee.com/hallveticapro" target="_blank" rel="noopener noreferrer">
        <Coffee /> Buy Me a Coffee
      </a>
      <p>© {new Date().getFullYear()} Yap-o-Meter</p>
      <a href="/credits.txt" target="_blank" rel="noopener noreferrer">Artwork and font credits</a>
    </footer>
  );
}

export default function SettingsSidebar({
  initialTab, micInterrupted, onClose, settings, onChange, onApplyPreset, onCalibrate, canCalibrate,
  deviceMotion, roomLevel, onStop, onPreview, onStopPreview, previewing, soundError, roomProfiles, onProfiles, warning,
}: SettingsSidebarProps) {
  const [tab, setTab] = useState(initialTab);
  const peak = maximumLevel(settings.sensitivity);
  const tabList = useRef<HTMLDivElement>(null);
  const soundNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (soundError) soundNotice.current?.scrollIntoView({ block: "nearest" });
  }, [soundError, tab]);
  const selectTab = (index: number) => {
    if (index !== tab && previewing) onStopPreview();
    setTab(index);
    tabList.current?.querySelectorAll("button")[index]?.focus();
  };
  const navigate = (event: KeyboardEvent) => {
    const next = {
      ArrowRight: (tab + 1) % tabs.length,
      ArrowLeft: (tab + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(next);
  };
  return (
    <Dialog title="Teacher settings" onClose={onClose} drawer>
      <div ref={tabList} role="tablist" aria-label="Teacher settings" className="settings-tabs" onKeyDown={navigate}>
        {tabs.map(({ title, icon: Icon }, index) => (
          <button key={title} id={`tab-${index}`} role="tab" aria-controls="settings-panel"
            aria-selected={tab === index} tabIndex={tab === index ? 0 : -1}
            onClick={() => selectTab(index)}
          >
            <Icon /> {title}
          </button>
        ))}
      </div>
      <div key={tab} role="tabpanel" className="settings-panel" id="settings-panel" aria-labelledby={`tab-${tab}`} tabIndex={0}>
        {warning && <p className="notice error" role="status">{warning}</p>}
        {tab === 0 && (
          <>
            <section className="panel-section">
              <h3>Classroom activity</h3>
              <p>Choose a starting point for the limit, sensitivity and sound.</p>
              <div className="preset-list">
                {CLASSROOM_PRESETS.map((preset) => {
                  const Icon = presetIcons[preset.id];
                  const audible = preset.enableAlerts && settings.alertVolume > 0;
                  return (
                    <button key={preset.id} className="choice preset" aria-pressed={settings.preset === preset.id}
                      onClick={() => onApplyPreset(preset)}
                    >
                      <Icon />
                      <span><strong>{preset.name}</strong><small>{preset.description}</small></span>
                      <span className="preset-level">
                        {preset.threshold}%
                        {audible ? <Volume2 /> : <VolumeX />}
                        <span className="sr-only"> limit, sensitivity {preset.sensitivity} of 10, sound {audible ? "on" : "off"}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
            <section className="panel-section">
              <VolumeHeading level={roomLevel} limit={settings.threshold} />
              <Range title="Volume limit" value={settings.threshold} onChange={(threshold) => onChange({ threshold, preset: "custom" })} />
              <Range title="Microphone sensitivity" value={settings.sensitivity} max={10}
                onChange={(sensitivity) => onChange({ sensitivity, preset: "custom" })} />
              {settings.threshold >= peak && (
                <p role="status" className="notice">{settings.threshold >= 100
                  ? "At a 100% limit, the meter will never ask for quieter voices."
                  : `With this sensitivity, the meter only reaches ${peak}%. Raise sensitivity or lower the limit for a warning.`}
                </p>
              )}
              <button className="action secondary" disabled={!canCalibrate} onClick={onCalibrate}>
                <ScanLine /> Calibrate room
              </button>
              <p>{canCalibrate
                ? `Listen for ${CALIBRATION_SECONDS} seconds in a quiet room, then review the suggested limit and sensitivity.`
                : "Start the microphone and resume visuals to calibrate."}</p>
            </section>
            <section className="panel-section">
              <h3>Display</h3>
              <Toggle title="Show limit line" checked={settings.showThreshold} onChange={(showThreshold) => onChange({ showThreshold })} />
              <Toggle title="Show recent trend" checked={settings.showHistory} onChange={(showHistory) => onChange({ showHistory })} />
              <Toggle title="Reduced motion" checked={deviceMotion || settings.reducedMotion} disabled={deviceMotion}
                onChange={(reducedMotion) => onChange({ reducedMotion })} />
              <p>{deviceMotion ? "Your device requests reduced motion." : "Use a calm meter without bouncing or bursts."}</p>
            </section>
            <Credits />
          </>
        )}
        {tab === 1 && (
          <>
            {(deviceMotion || settings.reducedMotion) && <p className="notice">Reduced motion is on. Themes change the background without adding movement.</p>}
            {["General", "School", "Seasons"].map((group) => (
              <section className="panel-section" key={group}>
                <h3>{group}</h3>
                <div className="theme-grid">
                  {THEMES.filter((theme) => theme.group === group).map((theme) => (
                    <button key={theme.id} className="choice theme-card" aria-pressed={settings.theme === theme.id}
                      onClick={() => onChange({ theme: theme.id })}>
                      <span className={`theme-preview scene-${theme.id}`} aria-hidden="true">
                        <span className="theme-art" style={{ backgroundPositionY: `${THEMES.indexOf(theme) / (THEMES.length - 1) * 100}%` }} />
                      </span>
                      {theme.name}
                      {settings.theme === theme.id && <Check className="selected-check" />}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
        {tab === 2 && (
          <section className="panel-section">
            <h3>Audio alerts</h3>
            <Toggle title="Play a sound over the limit" checked={settings.enableAlerts}
              onChange={(enableAlerts) => onChange({ enableAlerts, preset: "custom" })} />
            <p>A sound plays once when the room stays over the limit. Brief noises don’t trigger it. Automatic alerts pause while settings are open.</p>
            <div className="sound-choices">
              {Object.entries(ALERT_NAMES).map(([sound, name]) => (
                <button key={sound} className="choice sound-choice" aria-pressed={sound === settings.alertSound}
                  onClick={() => onChange({ alertSound: sound as VoiceMeterSettings["alertSound"] })}>
                  {name} {sound === settings.alertSound && <Check />}
                </button>
              ))}
            </div>
            <Range title="Alert volume" value={settings.alertVolume} onChange={(alertVolume) => onChange({ alertVolume })} />
            <button className="action secondary" disabled={!settings.enableAlerts || settings.alertVolume === 0}
              onClick={previewing ? onStopPreview : onPreview}>
              {previewing ? <><Square fill="currentColor" /> Stop preview</> : <><Headphones /> Preview sound</>}
            </button>
            {soundError && (
              <p ref={soundNotice} role="alert" className="notice error">Sound couldn’t play. Check your browser’s audio settings.</p>
            )}
            {(!settings.enableAlerts || settings.alertVolume === 0) && <p>Alerts are muted. The visual cue will still appear.</p>}
          </section>
        )}
        {tab === 3 && <RoomProfiles settings={settings} profiles={roomProfiles} onProfiles={onProfiles} onSettings={onChange} />}
      </div>
      <div className="drawer-footer">
        {micInterrupted && <span className="mic-status off" role="alert"><MicOff /> Mic off</span>}
        {onStop && <button className="action danger" onClick={onStop}><Square fill="currentColor" /> Stop mic</button>}
        <button className="action primary" onClick={onClose}><Check /> Done</button>
      </div>
    </Dialog>
  );
}
