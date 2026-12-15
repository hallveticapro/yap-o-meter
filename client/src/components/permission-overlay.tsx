import { useEffect, useRef, useState } from "react";
import { CircleHelp, Mic, MicOff, Monitor, Play, Settings, ShieldCheck, SlidersHorizontal } from "lucide-react";
import type { MicrophoneError, MicrophoneStatus } from "@/hooks/use-microphone";
import { focusAfterScreenChange } from "@/lib/screen-focus";
import meadow from "@/assets/meadow.webp";
import meadowTall from "@/assets/meadow-tall.webp";
import Brand from "./brand";
import Dialog from "./dialog";

interface PermissionOverlayProps {
  onRequestPermission: () => void;
  onCancel: () => void;
  onDemo: () => void;
  returnToDemo: boolean;
  deferFocus: boolean;
  onSettings: () => void;
  status: MicrophoneStatus;
  error: MicrophoneError | null;
}

export default function PermissionOverlay({
  onRequestPermission,
  onCancel,
  onDemo,
  returnToDemo,
  deferFocus,
  onSettings,
  status,
  error,
}: PermissionOverlayProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const action = useRef<HTMLButtonElement>(null);
  const tryDemo = useRef<HTMLButtonElement>(null);
  const starting = status === "starting" || status === "connecting";

  useEffect(() => {
    if (deferFocus) return;
    if (returnToDemo) return focusAfterScreenChange(tryDemo.current);
    if (status === "stopped") return focusAfterScreenChange(action.current);
    if (status === "unsupported") tryDemo.current?.focus();
    else if (status !== "idle") action.current?.focus();
  }, [deferFocus, returnToDemo, status]);

  return (
    <main className="welcome">
      <picture className="welcome-scene" aria-hidden="true">
        <source media="(max-aspect-ratio: 6/5)" srcSet={meadowTall} />
        <img src={meadow} alt="" />
      </picture>
      <nav className="welcome-tools" aria-label="Teacher tools">
        <button className="tool-button" onClick={() => setHelpOpen(true)}>
          <CircleHelp /> How it works
        </button>
        <button className="tool-button" aria-label="Open teacher settings" onClick={onSettings} disabled={starting}>
          <Settings /> Settings
        </button>
      </nav>
      <div className="welcome-content">
        <h1><Brand large /></h1>
        {error ? (
          <div className="notice error" role="alert">
            <strong>{error.title}</strong>
            <p>{error.message}</p>
          </div>
        ) : <p className="intro">See your classroom’s volume in real time.</p>}
        {starting ? (
          <div className="start-pending">
            <p role="status">{status === "connecting"
              ? "Microphone on. Starting the meter…"
              : "Allow microphone access in your browser to begin."}</p>
            <button ref={action} className="action secondary" onClick={onCancel}>Cancel</button>
          </div>
        ) : (
          <div className="start-actions">
            {status !== "unsupported" && (
              <button ref={action} className="action primary" onClick={onRequestPermission}
                aria-describedby={status === "stopped" ? "mic-off" : undefined}>
                <Mic /> {error ? "Try microphone again" : "Start microphone"}
              </button>
            )}
            <button ref={tryDemo} className="action secondary" onClick={onDemo}>
              <Play fill="currentColor" /> Try demo
            </button>
          </div>
        )}
        <p className="privacy"><ShieldCheck /> Audio stays on this device. Nothing is recorded.</p>
        {status === "stopped" && <p id="mic-off" className="stopped" role="status"><MicOff /> Microphone off</p>}
      </div>
      {helpOpen && (
        <Dialog title="How it works" onClose={() => setHelpOpen(false)}>
          <div className="help-content">
            <div><Mic /><p><strong>Start the microphone</strong>Allow access when your browser asks. The louder the room, the higher the balls bounce.</p></div>
            <div><SlidersHorizontal /><p><strong>Set a volume limit</strong>Choose an activity in Settings or calibrate in a quiet room. The percentage shows the relative volume for this microphone.</p></div>
            <div><Monitor /><p><strong>Show the class</strong>Display mode hides teacher controls. Use Exit or press Esc to return.</p></div>
            <div><MicOff /><p><strong>End your session</strong>Pause freezes the display and keeps the microphone on. Stop mic turns it off and clears the trend.</p></div>
            <button className="action primary" onClick={() => setHelpOpen(false)}>Got it</button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
