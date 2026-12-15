import { useCallback, useEffect, useRef, useState } from "react";

type DisplaySession = { nativeFullscreen: boolean };

function exitNativeFullscreen() {
  if (document.fullscreenElement !== document.documentElement) return;
  try {
    void Promise.resolve(document.exitFullscreen?.()).catch(() => {});
  } catch {
    return;
  }
}

export function useDisplayMode() {
  const [displayMode, setDisplayMode] = useState(false);
  const session = useRef<DisplaySession | null>(null);
  const nativeRequest = useRef<DisplaySession | null>(null);
  const mounted = useRef(false);

  const exit = useCallback(() => {
    session.current = null;
    if (mounted.current) setDisplayMode(false);
    if (nativeRequest.current) exitNativeFullscreen();
  }, []);

  const enter = useCallback(() => {
    if (!mounted.current || session.current) return;
    const current = { nativeFullscreen: false };
    session.current = current;
    setDisplayMode(true);
    if (document.fullscreenElement) {
      current.nativeFullscreen = Boolean(nativeRequest.current)
        && document.fullscreenElement === document.documentElement;
      return;
    }
    if (!document.documentElement.requestFullscreen) return;

    nativeRequest.current = current;
    const failed = () => {
      if (nativeRequest.current === current
        && document.fullscreenElement !== document.documentElement) nativeRequest.current = null;
    };
    try {
      void Promise.resolve(document.documentElement.requestFullscreen()).then(() => {
        if (document.fullscreenElement !== document.documentElement) {
          failed();
          return;
        }
        nativeRequest.current ??= current;
        if (!session.current) {
          exitNativeFullscreen();
        } else {
          session.current.nativeFullscreen = true;
        }
      }, failed);
    } catch {
      failed();
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (session.current && event.key === "Escape") exit();
    };
    const handleFullscreenChange = () => {
      const current = session.current;
      if (document.fullscreenElement === document.documentElement) {
        if (!nativeRequest.current) return;
        if (current) current.nativeFullscreen = true;
        else exitNativeFullscreen();
      } else if (current?.nativeFullscreen) {
        exit();
      }
      if (document.fullscreenElement !== document.documentElement) nativeRequest.current = null;
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      mounted.current = false;
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("keydown", handleKeyDown);
      exit();
    };
  }, [exit]);

  return { displayMode, enter, exit };
}
