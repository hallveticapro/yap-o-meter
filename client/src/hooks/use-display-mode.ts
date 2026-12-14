import { useCallback, useEffect, useRef, useState } from "react";

export function useDisplayMode() {
  const [displayMode, setDisplayMode] = useState(false);
  const requested = useRef(false);
  const exit = useCallback(() => {
    requested.current = false;
    setDisplayMode(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  const enter = useCallback(() => {
    requested.current = true;
    setDisplayMode(true);
    void document.documentElement.requestFullscreen?.().then(() => {
      if (!requested.current) exit();
    }).catch(() => {});
  }, [exit]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (requested.current && event.key === "Escape") exit();
    };
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        requested.current = false;
        setDisplayMode(false);
      }
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("keydown", handleKeyDown);
      if (requested.current) exit();
    };
  }, [exit]);

  return { displayMode, enter, exit };
}
