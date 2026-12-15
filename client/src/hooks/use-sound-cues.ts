import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAlertPlayer } from "@/lib/alert-player";
import { audioContextConstructor } from "@/lib/audio-startup";
import type { VoiceMeterSettings } from "@/lib/voice-meter-settings";

export function useSoundCues(
  context: AudioContext | null,
  { enableAlerts, alertSound, alertVolume }: VoiceMeterSettings,
  suspended: boolean,
) {
  const livePlayer = useMemo(() => context ? createAlertPlayer(context) : null, [context]);
  const preview = useRef<{
    player: ReturnType<typeof createAlertPlayer>;
    context: AudioContext | null;
  } | null>(null);
  const generation = useRef(0);
  const [previewing, setPreviewing] = useState(false);
  const [soundError, setSoundError] = useState(false);
  const muted = !enableAlerts || alertVolume === 0;

  const clearPreview = useCallback(() => {
    const current = preview.current;
    if (!current) return;
    preview.current = null;
    setPreviewing(false);
    current.player.stop();
    if (current.context) void current.context.close().catch(() => {});
  }, []);

  const stopCue = useCallback(() => {
    generation.current++;
    livePlayer?.stop();
    clearPreview();
  }, [clearPreview, livePlayer]);

  useEffect(() => {
    const onVisibilityChange = () => { if (document.hidden) stopCue(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", stopCue);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", stopCue);
      stopCue();
    };
  }, [stopCue]);

  useEffect(() => {
    stopCue();
    setSoundError(false);
  }, [alertSound, alertVolume, muted, stopCue, suspended]);

  const playCue = useCallback(() => {
    if (!livePlayer || muted || suspended || document.hidden || preview.current) return;
    const request = ++generation.current;
    void livePlayer.play(alertSound, alertVolume).then((played) => {
      if (request === generation.current) setSoundError(!played);
    });
  }, [alertSound, alertVolume, livePlayer, muted, suspended]);

  const previewCue = useCallback(async () => {
    if (muted || document.hidden) return;
    stopCue();
    const request = ++generation.current;
    setSoundError(false);
    try {
      let context: AudioContext | null = null;
      let player = livePlayer;
      if (!player) {
        const Audio = audioContextConstructor();
        if (!Audio) throw new Error("Web Audio is unavailable");
        context = new Audio();
        player = createAlertPlayer(context);
      }
      const current = { context, player };
      preview.current = current;
      setPreviewing(true);
      const played = await player.play(alertSound, alertVolume, clearPreview);
      if (!played && preview.current === current) {
        clearPreview();
        setSoundError(true);
      }
    } catch {
      if (request === generation.current) {
        clearPreview();
        setSoundError(true);
      }
    }
  }, [alertSound, alertVolume, clearPreview, livePlayer, muted, stopCue]);

  return { muted, playCue, previewCue, previewing, stopCue, soundError };
}
