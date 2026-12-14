import { useSyncExternalStore } from "react";

const motion = typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : null;

function subscribe(listener: () => void) {
  motion?.addEventListener("change", listener);
  return () => motion?.removeEventListener("change", listener);
}

export function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribe, () => motion?.matches ?? false);
}
