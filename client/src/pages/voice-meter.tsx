import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, Square } from "lucide-react";
import Dialog from "@/components/dialog";
import PermissionOverlay from "@/components/permission-overlay";
import SettingsSidebar from "@/components/settings-sidebar";
import StatusPanel from "@/components/status-panel";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { useMicrophone } from "@/hooks/use-microphone";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { useSoundCues } from "@/hooks/use-sound-cues";
import {
  ALERT_RESET_MARGIN, CALIBRATION_SECONDS, DEFAULT_SETTINGS, applyPreset, sanitizeRoomProfiles, sanitizeSettings,
  type CalibrationSuggestion, type RoomProfile, type VoiceMeterSettings,
} from "@/lib/voice-meter-settings";

const emptyRooms: RoomProfile[] = [];

export default function VoiceMeter() {
  const [settings, setSettings, settingsWarning] = useLocalStorage(
    "voice-meter-settings", DEFAULT_SETTINGS, sanitizeSettings,
  );
  const [profiles, setProfiles, profileWarning] = useLocalStorage(
    "voice-meter-room-profiles", emptyRooms, sanitizeRoomProfiles, "shared",
  );
  const [demoState, setDemoState] = useState<"idle" | "active" | "ended">("idle");
  const demo = demoState === "active";
  const [drawer, setDrawer] = useState<{ tab: number; openedLive: boolean } | null>(null);
  const [review, setReview] = useState<CalibrationSuggestion | "interrupted" | null>(null);
  const deviceMotion = usePrefersReducedMotion();
  const mic = useMicrophone(settings.sensitivity, settings.threshold);
  const interrupted = drawer?.openedLive === true && !mic.isMicrophoneActive;
  const paused = mic.isPaused || mic.isCalibrating || review !== null;
  const { playCue, previewCue, previewing, stopCue, muted, soundError } = useSoundCues(mic.audioContext, settings, paused);
  const calibrationRun = useRef(0);

  const updateSettings = useCallback((change: Partial<VoiceMeterSettings>) => {
    setSettings((previous) => ({ ...previous, ...change }));
  }, [setSettings]);

  const openSettings = (tab: number) => {
    stopCue();
    setDrawer({ tab, openedLive: mic.isMicrophoneActive });
  };

  const start = () => {
    stopCue();
    setDemoState("idle");
    setDrawer(null);
    void mic.requestPermission();
  };

  const stop = () => {
    calibrationRun.current++;
    setDrawer(null);
    setReview(null);
    stopCue();
    if (demo) setDemoState("ended");
    else void mic.stopMicrophone();
  };

  useEffect(() => {
    if (!mic.isMicrophoneActive) {
      calibrationRun.current++;
      setReview(null);
    }
  }, [mic.isMicrophoneActive]);

  const calibrate = async () => {
    setDrawer(null);
    stopCue();
    const run = ++calibrationRun.current;
    const result = await mic.calibrate();
    if (run === calibrationRun.current) setReview(result ?? "interrupted");
  };

  const canCalibrate = mic.isMicrophoneActive && !paused;
  const tooLoud = review && review !== "interrupted" &&
    review.expectedNoise > review.recommendedThreshold - ALERT_RESET_MARGIN;

  return (
    <div className={deviceMotion || settings.reducedMotion ? "calm" : undefined}>
      {mic.isMicrophoneActive || demo ? (
        <StatusPanel
          key={demo ? "demo" : "live"}
          demo={demo}
          volume={mic.volumeLevel}
          settings={settings}
          reducedMotion={deviceMotion || settings.reducedMotion}
          muted={muted}
          isPaused={mic.isPaused}
          calibrating={mic.isCalibrating}
          adjusting={review !== null || drawer !== null}
          onStart={start}
          onStop={stop}
          onSettings={openSettings}
          onPause={mic.togglePause}
          onCalibrate={calibrate}
          onMute={() => updateSettings({
            enableAlerts: muted,
            alertVolume: settings.alertVolume || DEFAULT_SETTINGS.alertVolume,
            preset: "custom",
          })}
          onCue={playCue}
        />
      ) : (
        <PermissionOverlay
          onRequestPermission={start}
          onCancel={stop}
          onDemo={() => setDemoState("active")}
          returnToDemo={demoState === "ended"}
          onSettings={() => openSettings(0)}
          deferFocus={interrupted}
          status={mic.status}
          error={mic.permissionError}
        />
      )}

      {drawer && (
        <SettingsSidebar
          initialTab={drawer.tab}
          micInterrupted={interrupted}
          onClose={() => { setDrawer(null); stopCue(); }}
          settings={settings}
          onChange={updateSettings}
          onApplyPreset={(preset) => setSettings((previous) => applyPreset(previous, preset))}
          onCalibrate={calibrate}
          canCalibrate={canCalibrate}
          roomLevel={canCalibrate ? mic.volumeLevel : undefined}
          deviceMotion={deviceMotion}
          onStop={mic.isMicrophoneActive ? stop : undefined}
          onPreview={previewCue}
          onStopPreview={stopCue}
          previewing={previewing}
          soundError={soundError}
          roomProfiles={profiles}
          onProfiles={setProfiles}
          warning={settingsWarning ?? profileWarning}
        />
      )}

      {mic.isMicrophoneActive && review && (
        <Dialog title={review === "interrupted" ? "Calibration paused" : tooLoud ? "Check microphone level" : "Room check complete"} onClose={() => setReview(null)}>
          <div className="help-content">
            {review === "interrupted" ? (
              <p>The meter needs {CALIBRATION_SECONDS} uninterrupted seconds in a quiet room. Your settings haven’t changed.</p>
            ) : tooLoud ? (
              <p>The input stayed too loud to set a useful limit. Find a quiet moment or turn down your device’s microphone input, then try again.</p>
            ) : (
              <>
                <p className="room-average"><Mic /> <span>Average room level <strong>{review.averageNoise}%</strong></span></p>
                <table className="room-comparison" aria-label="Calibration suggestion">
                  <thead>
                    <tr><td /><th scope="col">Now</th><th scope="col">New</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">Volume limit</th>
                      <td>{settings.threshold}%</td>
                      <td>{review.recommendedThreshold}%</td>
                    </tr>
                    <tr>
                      <th scope="row">Sensitivity</th>
                      <td>{settings.sensitivity} / 10</td>
                      <td>{review.recommendedSensitivity} / 10</td>
                    </tr>
                  </tbody>
                </table>
              </>
            )}
            <div className="button-row">
              <button className="action secondary" onClick={() => setReview(null)}>Keep current</button>
              {review === "interrupted" || tooLoud ? (
                <button className="action primary" onClick={() => { setReview(null); void calibrate(); }}>Try again</button>
              ) : (
                <button className="action primary" onClick={() => {
                  updateSettings({
                    threshold: review.recommendedThreshold,
                    sensitivity: review.recommendedSensitivity,
                    preset: "custom",
                  });
                  setReview(null);
                }}>
                  <Check /> Apply
                </button>
              )}
            </div>
            <button className="tool-button danger" onClick={stop}><Square fill="currentColor" /> Stop mic</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
