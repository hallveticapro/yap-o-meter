import { memo, useEffect, useRef, useState } from "react";
import {
  AudioLines, ChartNoAxesCombined, ChevronDown, Maximize, Mic, MicOff, Minimize,
  Palette, Pause, Play, ScanLine, Settings, Square, Volume2, VolumeX, X,
} from "lucide-react";
import { useDisplayMode } from "@/hooks/use-display-mode";
import { useMeterFeedback } from "@/hooks/use-meter-feedback";
import { CALIBRATION_SECONDS, CLASSROOM_PRESETS, type VoiceMeterSettings } from "@/lib/voice-meter-settings";
import Brand from "./brand";
import CanvasVisualizer from "./canvas-visualizer";

interface StatusPanelProps {
  demo: boolean;
  volume: number;
  settings: VoiceMeterSettings;
  reducedMotion: boolean;
  muted: boolean;
  isPaused: boolean;
  calibrating: boolean;
  adjusting: boolean;
  onPause: () => void;
  onSettings: (tab: number) => void;
  onStart: () => void;
  onStop: () => void;
  onMute: () => void;
  onCalibrate: () => void;
  onCue: () => void;
}

const VolumeHistory = memo(function VolumeHistory({ values }: { values: number[] }) {
  const latest = values.at(-1);
  const height = (value: number) => 40 - value * 0.36;
  const description = values.length
    ? `Recent classroom volume ranged from ${Math.min(...values)}% to ${Math.max(...values)}% over ${values.length} active ${values.length === 1 ? "second" : "seconds"}.`
    : "Waiting for the first classroom volume reading.";
  const points = values.map((value, index) =>
    `${(60 - values.length + index) * 3 + 4},${height(value)}`,
  ).join(" ");
  return (
    <div className="history">
      <ChartNoAxesCombined />
      <span>Last minute</span>
      <svg viewBox="0 0 185 44" role="img" aria-label={description}>
        <path d="M4 40H181M4 22H181M4 4H181" stroke="currentColor" opacity=".2" />
        <polyline points={points} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
        {latest !== undefined && <circle cx="181" cy={height(latest)} r="3.5" fill="currentColor" />}
      </svg>
    </div>
  );
});

export default function StatusPanel({
  demo, volume, settings, reducedMotion, muted, isPaused, calibrating, adjusting,
  onPause, onSettings, onStart, onStop, onMute, onCalibrate, onCue,
}: StatusPanelProps) {
  const [demoLevel, setDemoLevel] = useState(43);
  const [demoPaused, setDemoPaused] = useState(false);
  const demoSlider = useRef<HTMLInputElement>(null);
  const micStatus = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const target = demo ? demoSlider.current : micStatus.current;
    target?.focus();
  }, [demo, calibrating]);
  const { displayMode, enter, exit } = useDisplayMode();
  const level = demo ? demoLevel : volume;
  const paused = demo ? demoPaused : isPaused;
  const { threshold, theme, showThreshold, showHistory } = settings;
  const { history, overLimit } = useMeterFeedback({
    level, threshold, onCue, showHistory: showHistory && !demo,
    suspended: paused || calibrating,
    adjusting,
  });
  const activity = CLASSROOM_PRESETS.find((item) => item.id === settings.preset)?.name ?? "Custom";
  const warning = !paused && !calibrating && (demo ? level > threshold : overLimit);
  const message = paused ? "Visuals paused" : calibrating ? "Listening…"
    : warning ? "A little softer" : "Nice volume!";
  const status = demo ? "Demo · Mic off" : "Mic on";
  const hideMeter = paused || calibrating;

  return (
    <main className={`session scene-${theme} ${displayMode ? "projecting" : ""} ${warning ? "over-limit" : ""}`}>
      <header className="session-top">
        {!displayMode && <Brand />}
        <span id="mic-status" ref={micStatus} tabIndex={-1} className={demo ? "mic-status demo" : "mic-status"}>
          {demo ? <MicOff /> : <Mic />} {status}
        </span>
        <div className="header-buttons">
          {displayMode ? (
            <button className="tool-button" onClick={exit} aria-label="Exit display mode"><Minimize /> Exit</button>
          ) : (
            <>
              <button className="tool-button" onClick={enter} disabled={calibrating || paused} aria-label="Enter display mode">
                <Maximize /> <span>Display mode</span>
              </button>
              <button className="tool-button" aria-label="Open teacher settings" onClick={() => onSettings(0)} disabled={calibrating}>
                <Settings /> <span>Settings</span>
              </button>
              <button className="tool-button danger" onClick={onStop}>
                {demo ? <><X /> Exit demo</> : <><Square fill="currentColor" /> Stop mic</>}
              </button>
            </>
          )}
        </div>
      </header>

      <div className="scene-area">
      <section className="feedback">
        <div className="feedback-heading">
          <h1 aria-live="polite">{message}</h1>
          {!hideMeter && (
            <span className="level-number" role="meter" aria-label="Classroom volume"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={level} aria-valuetext={`${level} percent`}>
              {level}<span>%</span>
            </span>
          )}
        </div>
        {paused && <p>{demo ? "Resume to continue the demo." : "The microphone is still on."}</p>}
        {calibrating && (
          <p>
            Keep the room quiet for {CALIBRATION_SECONDS} seconds.
            {!reducedMotion && (
              <span className="calibration-progress" aria-hidden="true" style={{ animationDuration: `${CALIBRATION_SECONDS}s` }} />
            )}
          </p>
        )}
        {!hideMeter && (
          <div className="feedback-detail">
            {displayMode ? (
              <span>{activity !== "Custom" && `${activity} · `}Limit {threshold}%</span>
            ) : (
              <button onClick={() => onSettings(0)}>
                <span>{activity}<span className="separator"> · </span><span className="limit-label">Limit {threshold}%</span></span>
                <ChevronDown />
                <span className="sr-only">Change classroom activity or volume limit</span>
              </button>
            )}
          </div>
        )}
      </section>

      <div className="playfield">
        {reducedMotion ? (
          <div className="calm-meter" aria-hidden="true">
            <div className="calm-fill" style={{ width: `${hideMeter ? 0 : level}%` }} />
            {showThreshold && <div className="calm-limit" style={{ left: `${threshold}%` }} />}
          </div>
        ) : (
          <>
            <CanvasVisualizer
              theme={theme}
              volumeLevel={level}
              isPaused={paused || calibrating}
              disableInteractions={displayMode}
            />
            {showThreshold && !hideMeter && (
              <div className="limit-line" style={{ bottom: `${threshold}%` }} aria-hidden="true">
                <span>{threshold}%</span>
              </div>
            )}
          </>
        )}
      </div>

      </div>
      {!displayMode && (
        <footer className="session-tools">
          {demo ? (
            <div className="demo-controls">
              <label htmlFor="demo-level"><AudioLines /> Demo volume</label>
              <input id="demo-level" ref={demoSlider} aria-describedby="mic-status"
                type="range" min={0} max={100} value={demoLevel} disabled={paused}
                onChange={(event) => setDemoLevel(event.currentTarget.valueAsNumber)}
                style={{ backgroundSize: `${demoLevel}% 6px` }} />
            </div>
          ) : showHistory && <VolumeHistory values={history} />}
          <div className="control-group">
            <button className="tool-button" disabled={calibrating} onClick={demo ? () => setDemoPaused(!demoPaused) : onPause}
              aria-label={paused ? "Resume visuals" : "Pause visuals"}>
              {paused ? <Play /> : <Pause />}
              <span>{paused ? "Resume" : "Pause"}<span className="long-label"> visuals</span></span>
            </button>
            <button className="tool-button" onClick={() => onSettings(1)} disabled={calibrating}>
              <Palette /> Themes
            </button>
            {!demo && (
              <>
                <button className="tool-button" onClick={onMute} disabled={calibrating} aria-label={muted ? "Unmute alerts" : "Mute alerts"}>
                  {muted ? <VolumeX /> : <Volume2 />} {muted ? "Unmute" : "Mute"}<span className="long-label"> alerts</span>
                </button>
                <button className="tool-button" onClick={onCalibrate} disabled={paused || calibrating} aria-label="Calibrate room">
                  <ScanLine /> Calibrate
                </button>
              </>
            )}
            {demo && <button className="tool-button primary" onClick={onStart}><Mic /> Start mic</button>}
          </div>
        </footer>
      )}
    </main>
  );
}
