import { useCallback, useEffect, useRef, useState } from "react";

type StorageSetter<T> = (value: T | ((previous: T) => T)) => boolean;

interface StoredValue<T> {
  value: T;
  warning: string | null;
  saved: string | null;
}

export function useLocalStorage<T>(
  key: string,
  initialValue: T,
  parse?: (value: unknown) => T,
  mode: "local" | "shared" = "local",
): [T, StorageSetter<T>, string | null] {
  const read = useCallback((storageKey: string): StoredValue<T> => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(storageKey);
      const value = saved === null ? initialValue : JSON.parse(saved);
      return {
        saved,
        value: saved !== null && parse ? parse(value) : value,
        warning: null,
      };
    } catch {
      return {
        saved,
        value: initialValue,
        warning: "Saved preferences could not be read. You can still use the meter and export your settings.",
      };
    }
  }, [initialValue, parse]);

  const [state, setState] = useState(() => read(key));
  const currentRef = useRef({ key, state });

  useEffect(() => {
    const refresh = () => {
      const current = currentRef.current;
      if (current.key === key && current.state.warning) return;
      const next = read(key);
      if (current.key === key && current.state.saved === next.saved) return;
      currentRef.current = { key, state: next };
      setState(next);
    };
    if (mode !== "shared") {
      if (currentRef.current.key !== key) refresh();
      return;
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) refresh();
    };
    const onRestore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onRestore);
    refresh();
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onRestore);
    };
  }, [key, mode, read]);

  const setValue = useCallback<StorageSetter<T>>((value) => {
    const current = currentRef.current.key === key ? currentRef.current.state : read(key);
    const nextValue = typeof value === "function" ? (value as (previous: T) => T)(current.value) : value;
    let warning: string | null = null;
    let saved = current.saved;
    try {
      if (mode === "shared" && window.localStorage.getItem(key) !== current.saved) {
        if (current.warning) {
          warning = "Another tab saved changes. Export your local settings before reloading.";
        } else {
          const latest = read(key);
          currentRef.current = { key, state: latest };
          setState(latest);
          return false;
        }
      } else {
        const serialized = JSON.stringify(nextValue);
        window.localStorage.setItem(key, serialized);
        saved = serialized;
      }
    } catch {
      warning = "Changes are active for this visit but could not be saved. Export your settings to keep them.";
    }
    const next = { value: nextValue, saved, warning };
    currentRef.current = { key, state: next };
    setState(next);
    return true;
  }, [key, mode, read]);

  return [state.value, setValue, state.warning];
}
