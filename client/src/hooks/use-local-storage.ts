import { useCallback, useEffect, useRef, useState } from "react";

type StorageSetter<T> = (value: T | ((previous: T) => T)) => void;

interface StoredValue<T> {
  value: T;
  warning: string | null;
}

export function useLocalStorage<T>(
  key: string,
  initialValue: T,
  parse?: (value: unknown) => T,
): [T, StorageSetter<T>, string | null] {
  const optionsRef = useRef({ initialValue, parse });
  optionsRef.current = { initialValue, parse };

  const read = useCallback((storageKey: string): StoredValue<T> => {
    try {
      const item = window.localStorage.getItem(storageKey);
      const { initialValue: fallback, parse: parser } = optionsRef.current;
      return {
        value: item === null ? fallback : parser ? parser(JSON.parse(item)) : JSON.parse(item) as T,
        warning: null,
      };
    } catch {
      return {
        value: optionsRef.current.initialValue,
        warning: "Saved preferences could not be read. You can still use the meter and export your settings.",
      };
    }
  }, []);

  const [state, setState] = useState(() => read(key));
  const currentRef = useRef({ key, state });

  useEffect(() => {
    if (currentRef.current.key === key) return;
    const next = read(key);
    currentRef.current = { key, state: next };
    setState(next);
  }, [key, read]);

  const setValue = useCallback<StorageSetter<T>>((value) => {
    const current = currentRef.current.key === key ? currentRef.current.state : read(key);
    const nextValue = typeof value === "function" ? (value as (previous: T) => T)(current.value) : value;
    let warning: string | null = null;
    try {
      window.localStorage.setItem(key, JSON.stringify(nextValue));
    } catch {
      warning = "Changes are active for this visit but could not be saved. Export your settings to keep them.";
    }
    const next = { value: nextValue, warning };
    currentRef.current = { key, state: next };
    setState(next);
  }, [key, read]);

  return [state.value, setValue, state.warning];
}
