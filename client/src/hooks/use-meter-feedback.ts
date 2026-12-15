import { useEffect, useRef, useState } from "react";
import { ALERT_RESET_MARGIN } from "@/lib/voice-meter-settings";

interface MeterInput {
  level: number;
  threshold: number;
  suspended: boolean;
  adjusting: boolean;
  showHistory: boolean;
  onCue: () => void;
}

export function useMeterFeedback({ level, threshold, suspended, adjusting, showHistory, onCue }: MeterInput) {
  const [history, setHistory] = useState<number[]>([]);
  const [overLimit, setOverLimit] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const latest = useRef({ level, onCue });
  const lastCue = useRef(-Infinity);
  const cueReady = useRef(true);
  const paused = suspended || adjusting || hidden;
  const loud = level > threshold;
  const settled = level <= Math.max(0, threshold - ALERT_RESET_MARGIN);

  useEffect(() => {
    latest.current = { level, onCue };
  }, [level, onCue]);

  useEffect(() => {
    const handleVisibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  useEffect(() => {
    if (!showHistory) {
      setHistory([]);
      return;
    }
    if (paused) return;
    const timer = setInterval(() => {
      const sample = latest.current.level;
      setHistory((recent) => [...recent.slice(-59), sample]);
    }, 1000);
    return () => clearInterval(timer);
  }, [paused, showHistory]);

  useEffect(() => {
    cueReady.current = true;
  }, [threshold, paused]);

  useEffect(() => {
    if (paused) {
      setOverLimit(adjusting && loud);
      return;
    }
    if (overLimit === loud) return;
    const timer = setTimeout(() => setOverLimit(loud), loud ? 300 : 500);
    return () => clearTimeout(timer);
  }, [adjusting, loud, overLimit, paused, threshold]);

  useEffect(() => {
    if (paused) return;
    if (settled && !cueReady.current) {
      const timer = setTimeout(() => { cueReady.current = true; }, 1200);
      return () => clearTimeout(timer);
    }
    if (!loud || !cueReady.current) return;
    const timer = setTimeout(() => {
      if (document.hidden) return;
      cueReady.current = false;
      const now = performance.now();
      if (now - lastCue.current >= 6000) {
        lastCue.current = now;
        latest.current.onCue();
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [loud, paused, settled, threshold]);

  return { history, overLimit };
}
