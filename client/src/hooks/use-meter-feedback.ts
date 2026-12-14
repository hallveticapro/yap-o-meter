import { useEffect, useRef, useState } from "react";

interface MeterInput {
  level: number;
  threshold: number;
  suspended: boolean;
  showHistory: boolean;
  onCue: () => void;
}

export function useMeterFeedback({ level, threshold, suspended, showHistory, onCue }: MeterInput) {
  const [history, setHistory] = useState<number[]>([]);
  const [overLimit, setOverLimit] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const latest = useRef({ level, onCue });
  const lastCue = useRef(-Infinity);
  const paused = suspended || hidden;
  const loud = level > threshold;
  const settled = level <= Math.max(0, threshold - 4);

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
    setOverLimit(false);
  }, [threshold, paused]);

  useEffect(() => {
    if (paused || (overLimit ? !settled : !loud)) return;
    const timer = setTimeout(() => {
      if (document.hidden) return;
      setOverLimit(!overLimit);
      const now = performance.now();
      if (!overLimit && now - lastCue.current >= 6000) {
        lastCue.current = now;
        latest.current.onCue();
      }
    }, overLimit ? 1200 : 800);
    return () => clearTimeout(timer);
  }, [loud, overLimit, paused, settled, threshold]);

  return { history, overLimit };
}
