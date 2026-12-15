import { useState, useEffect, useRef, useCallback } from "react";
import { averageMagnitude, calculateVolumeLevel, magnitudeGain } from "@/lib/audio-level";
import { audioContextConstructor, startAudio } from "@/lib/audio-startup";
import {
  CALIBRATION_SECONDS,
  type CalibrationSuggestion,
  recommendCalibrationSettings,
} from "@/lib/voice-meter-settings";

export type MicrophoneStatus =
  | "idle"
  | "starting"
  | "connecting"
  | "active"
  | "visuals-paused"
  | "stopped"
  | "denied"
  | "unsupported"
  | "error";

export interface MicrophoneError {
  title: string;
  message: string;
}

interface Calibration {
  timer: ReturnType<typeof setTimeout>;
  count: number;
  totalLevel: number;
  totalMagnitude: number;
  resolve: (suggestion: CalibrationSuggestion | null) => void;
}

interface MicrophoneSession {
  context: AudioContext;
  startup: ReturnType<typeof startAudio> | null;
  stream: MediaStream | null;
  analyser: AnalyserNode | null;
  source: MediaStreamAudioSourceNode | null;
  frame: number | null;
  calibration: Calibration | null;
  removeListeners: Array<() => void>;
  paused: boolean;
  active: boolean;
  disposed: boolean;
  start: Promise<boolean> | null;
  cancelStart: (() => void) | null;
  closing: Promise<void> | null;
}

const unsupportedMicrophone = {
  title: "Microphone not supported",
  message: "Try the demo or open this page in another browser.",
};

function getMicrophoneError(error: unknown): MicrophoneError & { status: "denied" | "error" | "unsupported" } {
  if (error instanceof DOMException) {
    if (error.name === "NotSupportedError") {
      return { status: "unsupported", ...unsupportedMicrophone };
    }
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return {
        status: "denied",
        title: "Microphone access is blocked",
        message: "Allow the microphone in your browser or device settings, then try again.",
      };
    }
    if (error.name === "NotFoundError") {
      return {
        status: "error",
        title: "No microphone was found",
        message: "Connect or select a microphone, then try starting the meter again.",
      };
    }
    if (error.name === "NotReadableError" || error.name === "AbortError") {
      return {
        status: "error",
        title: "Microphone is unavailable",
        message: "Another app or device may be using the microphone. Check it, then start again.",
      };
    }
    if (error.name === "TimeoutError") {
      return {
        status: "error",
        title: "Audio could not start",
        message: "The microphone is off. Check your device’s audio settings and try again.",
      };
    }
  }
  return {
    status: "error",
    title: "Microphone could not start",
    message: "Check your microphone and browser permissions, then start again over HTTPS.",
  };
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      continue;
    }
  }
}

function cancelFrame(session: MicrophoneSession) {
  if (session.frame !== null) {
    cancelAnimationFrame(session.frame);
    session.frame = null;
  }
}

function cancelCalibration(session: MicrophoneSession) {
  if (!session.calibration) return;
  const calibration = session.calibration;
  session.calibration = null;
  clearTimeout(calibration.timer);
  calibration.resolve(null);
}

function disposeSession(session: MicrophoneSession): Promise<void> {
  if (session.disposed) return session.closing ?? Promise.resolve();
  session.disposed = true;
  session.cancelStart?.();
  session.cancelStart = null;
  session.startup?.cancel();
  session.startup = null;
  cancelFrame(session);
  cancelCalibration(session);
  session.removeListeners.forEach((remove) => remove());
  session.removeListeners = [];
  if (session.stream) stopTracks(session.stream);
  for (const node of [session.source, session.analyser]) {
    try {
      node?.disconnect();
    } catch {
      continue;
    }
  }
  session.stream = null;
  session.source = null;
  session.analyser = null;
  try {
    session.closing = session.context.state === "closed"
      ? Promise.resolve()
      : session.context.close().catch(() => {});
  } catch {
    session.closing = Promise.resolve();
  }
  return session.closing;
}

export function useMicrophone(sensitivity: number = 5, threshold: number = 70) {
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [status, setStatus] = useState<MicrophoneStatus>("idle");
  const [permissionError, setPermissionError] = useState<MicrophoneError | null>(null);
  const [audioContext, setAudioContext] = useState<AudioContext | null>(null);
  const sessionRef = useRef<MicrophoneSession | null>(null);
  const mountedRef = useRef(true);
  const settingsRef = useRef({ sensitivity, threshold });

  const endSession = useCallback((
    nextStatus: MicrophoneStatus,
    error: MicrophoneError | null = null,
  ) => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (mountedRef.current) {
      setStatus(nextStatus);
      setPermissionError(error);
      setAudioContext(null);
      setIsCalibrating(false);
      setVolumeLevel(0);
    }
    return session ? disposeSession(session) : Promise.resolve();
  }, []);

  const startMonitoring = useCallback((session: MicrophoneSession) => {
    if (session.frame !== null || !session.analyser) return;
    const data = new Uint8Array(session.analyser.frequencyBinCount);
    let lastSample = -Infinity;
    let lastPublish = -Infinity;

    const sample = (timestamp: number) => {
      session.frame = null;
      if (sessionRef.current !== session || session.paused || document.hidden) return;
      const elapsed = timestamp - lastSample;
      if (elapsed >= 1000 / 30) {
        lastSample = timestamp;
        try {
          const equivalentFramesAt60Hz = elapsed * 60 / 1000;
          session.analyser!.smoothingTimeConstant = 0.8 ** equivalentFramesAt60Hz;
          session.analyser!.getByteFrequencyData(data);
        } catch {
          void endSession("error", {
            title: "Microphone was interrupted",
            message: "The browser stopped providing audio. Start the microphone again.",
          });
          return;
        }
        const calibration = session.calibration;
        const sensitivity = settingsRef.current.sensitivity;
        if (calibration) {
          const magnitude = averageMagnitude(data);
          calibration.count++;
          calibration.totalMagnitude += magnitude;
          calibration.totalLevel += Math.min(100, magnitude * magnitudeGain(sensitivity));
        } else if (timestamp - lastPublish >= 100) {
          lastPublish = timestamp;
          setVolumeLevel(Math.round(calculateVolumeLevel(data, sensitivity)));
        }
      }
      session.frame = requestAnimationFrame(sample);
    };
    session.frame = requestAnimationFrame(sample);
  }, [endSession]);

  const requestPermission = useCallback((): Promise<boolean> => {
    const existing = sessionRef.current;
    if (existing) return existing.start ?? Promise.resolve(existing.active);
    if (!mountedRef.current) return Promise.resolve(false);
    const AudioContextConstructor = audioContextConstructor();
    const insecure = window.isSecureContext === false;
    if (insecure || !navigator.mediaDevices?.getUserMedia || !AudioContextConstructor) {
      setStatus("unsupported");
      setPermissionError(insecure ? {
        title: "Microphone access needs HTTPS",
        message: "Open the secure address or try the demo here.",
      } : unsupportedMicrophone);
      return Promise.resolve(false);
    }

    let session: MicrophoneSession;
    try {
      const context = new AudioContextConstructor();
      session = {
        context, startup: null, stream: null, analyser: null, source: null, frame: null,
        calibration: null, removeListeners: [], paused: false, active: false,
        disposed: false, start: null, cancelStart: null, closing: null,
      };
      sessionRef.current = session;
      setStatus("starting");
      setPermissionError(null);
      const cancelled = new Promise<false>((resolve) => {
        session.cancelStart = () => resolve(false);
      });
      const startup = startAudio(context);
      session.startup = startup;
      let permission: Promise<MediaStream>;
      try {
        permission = navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        permission = Promise.reject(error);
      }
      const capture = permission.then((stream) => {
        if (sessionRef.current !== session || session.disposed) {
          stopTracks(stream);
          return null;
        }
        session.stream = stream;
        if (context.state !== "running") setStatus("connecting");
        startup.watch();
        return stream;
      });
      const ready = Promise.all([capture, startup.ready]).then(([stream]) => {
        if (!stream || sessionRef.current !== session || session.disposed) return false;
        session.startup = null;
        if (context.state !== "running") throw new Error("Audio context is not running");
        const tracks = stream.getAudioTracks();
        if (!tracks.length || tracks.some((track) => track.readyState === "ended" || track.muted)) {
          throw new Error("Microphone track is unavailable");
        }
        session.analyser = context.createAnalyser();
        session.analyser.fftSize = 256;
        session.source = context.createMediaStreamSource(stream);
        session.source.connect(session.analyser);
        const interrupt = () => {
          if (sessionRef.current !== session) return;
          void endSession("error", {
            title: "Microphone was interrupted",
            message: "Check that your microphone is connected and unmuted, then start again.",
          });
        };
        for (const track of tracks) {
          for (const event of ["ended", "mute"]) {
            track.addEventListener(event, interrupt);
            session.removeListeners.push(() => track.removeEventListener(event, interrupt));
          }
        }
        const contextChanged = () => {
          if (sessionRef.current === session && !document.hidden && context.state !== "running") {
            interrupt();
          }
        };
        context.addEventListener("statechange", contextChanged);
        session.removeListeners.push(() => context.removeEventListener("statechange", contextChanged));
        session.active = true;
        setStatus("active");
        setAudioContext(context);
        if (!document.hidden) startMonitoring(session);
        return true;
      }).catch((error: unknown) => {
        if (sessionRef.current === session) {
          const normalized = getMicrophoneError(error);
          void endSession(normalized.status, normalized);
        }
        return false;
      });
      session.start = Promise.race([ready, cancelled]);
      return session.start;
    } catch (error) {
      const normalized = getMicrophoneError(error);
      void endSession(normalized.status, normalized);
      return Promise.resolve(false);
    }
  }, [endSession, startMonitoring]);

  const calibrate = useCallback((): Promise<CalibrationSuggestion | null> => {
    const session = sessionRef.current;
    if (!session?.active || session.paused || document.hidden) return Promise.resolve(null);
    cancelCalibration(session);
    setIsCalibrating(true);
    const settings = { ...settingsRef.current };
    return new Promise((resolve) => {
      const calibration: Calibration = {
        count: 0,
        totalLevel: 0,
        totalMagnitude: 0,
        resolve,
        timer: setTimeout(() => {
          if (session.calibration !== calibration) return;
          session.calibration = null;
          setIsCalibrating(false);
          if (calibration.count < 20) {
            resolve(null);
            return;
          }
          resolve(recommendCalibrationSettings(
            calibration.totalLevel / calibration.count, settings, calibration.totalMagnitude / calibration.count,
          ));
        }, CALIBRATION_SECONDS * 1000),
      };
      session.calibration = calibration;
    });
  }, []);

  const stopMicrophone = useCallback(() => endSession("stopped"), [endSession]);

  const togglePause = useCallback(() => {
    const session = sessionRef.current;
    if (!session?.active) return;
    session.paused = !session.paused;
    cancelCalibration(session);
    setIsCalibrating(false);
    setVolumeLevel(0);
    setStatus(session.paused ? "visuals-paused" : "active");
    if (session.paused) cancelFrame(session);
    else if (!document.hidden) startMonitoring(session);
  }, [startMonitoring]);

  useEffect(() => {
    const previous = settingsRef.current;
    settingsRef.current = { sensitivity, threshold };
    if (previous.sensitivity !== sensitivity || previous.threshold !== threshold) {
      const session = sessionRef.current;
      if (session) cancelCalibration(session);
      setIsCalibrating(false);
    }
  }, [sensitivity, threshold]);

  useEffect(() => {
    mountedRef.current = true;
    const handleVisibilityChange = () => {
      const session = sessionRef.current;
      if (!session?.active) return;
      session.startup?.cancel();
      session.startup = null;
      cancelCalibration(session);
      setIsCalibrating(false);
      setVolumeLevel(0);
      if (document.hidden) {
        cancelFrame(session);
        return;
      }
      const resume = async () => {
        let startup: ReturnType<typeof startAudio> | null = null;
        try {
          if (session.context.state === "suspended") {
            startup = session.startup = startAudio(session.context);
            startup.watch();
            await startup.ready;
          }
          if (sessionRef.current !== session || session.startup !== startup) return;
          if (session.context.state !== "running") throw new Error("Audio was interrupted");
          session.startup = null;
          if (!session.paused) startMonitoring(session);
        } catch {
          if (sessionRef.current === session && session.startup === startup) {
            void endSession("error", {
              title: "Microphone was interrupted",
              message: "The browser paused audio. Start the microphone again.",
            });
          }
        }
      };
      void resume();
    };
    const handlePageHide = () => { void endSession("stopped"); };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      void endSession("stopped");
    };
  }, [endSession, startMonitoring]);

  const isMicrophoneActive = status === "active" || status === "visuals-paused";
  return {
    volumeLevel,
    isPermissionGranted: isMicrophoneActive,
    isMicrophoneActive,
    isCalibrating,
    isPaused: status === "visuals-paused",
    status,
    permissionError,
    audioContext,
    requestPermission,
    calibrate,
    stopMicrophone,
    togglePause,
  };
}
