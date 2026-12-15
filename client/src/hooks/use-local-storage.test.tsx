import { StrictMode, useLayoutEffect, type PropsWithChildren } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, sanitizeSettings } from "@/lib/voice-meter-settings";
import { useLocalStorage } from "./use-local-storage";

describe("local preferences", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("loads validated preferences without writing during mount or Strict Mode remount", () => {
    window.localStorage.setItem("settings", JSON.stringify({ threshold: "48", theme: "missing" }));
    const write = vi.spyOn(Storage.prototype, "setItem");
    const wrapper = ({ children }: PropsWithChildren) => <StrictMode>{children}</StrictMode>;
    const { result } = renderHook(() => useLocalStorage("settings", DEFAULT_SETTINGS, sanitizeSettings), { wrapper });
    expect(result.current[0]).toEqual({ ...DEFAULT_SETTINGS, threshold: 48 });
    expect(result.current[2]).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });

  it("applies batched functional updates to the latest value and keeps a stable setter", () => {
    const { result, rerender } = renderHook(() => useLocalStorage("count", 0));
    const setter = result.current[1];
    act(() => {
      setter((value) => value + 1);
      setter((value) => value + 1);
      setter((value) => value + 1);
    });
    expect(result.current[0]).toBe(3);
    expect(JSON.parse(window.localStorage.getItem("count")!)).toBe(3);
    rerender();
    expect(result.current[1]).toBe(setter);
  });

  it("preserves in-memory changes when writes fail and clears the warning after saving succeeds", () => {
    window.localStorage.setItem("count", "5");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });
    const { result } = renderHook(() => useLocalStorage("count", 0));
    act(() => result.current[1]((value) => value + 1));
    expect(result.current[0]).toBe(6);
    expect(result.current[2]).toMatch(/could not be saved/);
    expect(window.localStorage.getItem("count")).toBe("5");
    write.mockRestore();
    act(() => result.current[1]((value) => value + 1));
    expect(result.current[0]).toBe(7);
    expect(result.current[2]).toBeNull();
    expect(window.localStorage.getItem("count")).toBe("7");
  });

  it("recovers from malformed stored JSON without overwriting it", () => {
    window.localStorage.setItem("settings", "{bad");
    const { result } = renderHook(() => useLocalStorage("settings", DEFAULT_SETTINGS, sanitizeSettings));
    expect(result.current[0]).toEqual(DEFAULT_SETTINGS);
    expect(result.current[2]).toMatch(/could not be read/);
    expect(window.localStorage.getItem("settings")).toBe("{bad");
  });

  it("works when browser storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    const { result } = renderHook(() => useLocalStorage("count", 0));
    expect(result.current[2]).toBeTruthy();
    act(() => { result.current[1](2); result.current[1]((value) => value + 1); });
    expect(result.current[0]).toBe(3);
    expect(result.current[2]).toBeTruthy();
  });

  it("reads a changed key without writing the previous key's value into it", () => {
    window.localStorage.setItem("first", "1");
    window.localStorage.setItem("second", "9");
    const { result, rerender } = renderHook(({ storageKey }) => useLocalStorage(storageKey, 0), { initialProps: { storageKey: "first" } });
    rerender({ storageKey: "second" });
    expect(result.current[0]).toBe(9);
    act(() => result.current[1]((value) => value + 1));
    expect(window.localStorage.getItem("first")).toBe("1");
    expect(window.localStorage.getItem("second")).toBe("10");
  });

  it("refreshes a shared library without remotely changing a live meter's preferences", () => {
    const library = renderHook(() => useLocalStorage("rooms", [] as string[], undefined, "shared"));
    const meter = renderHook(() => useLocalStorage("limit", 60));
    window.localStorage.setItem("rooms", '["Music"]');
    window.localStorage.setItem("limit", "75");
    const write = vi.spyOn(Storage.prototype, "setItem");
    act(() => {
      for (const key of ["rooms", "limit"]) {
        window.dispatchEvent(new StorageEvent("storage", { storageArea: localStorage, key }));
      }
    });
    expect(library.result.current[0]).toEqual(["Music"]);
    expect(meter.result.current[0]).toBe(60);
    expect(write).not.toHaveBeenCalled();
    window.localStorage.clear();
    act(() => { window.dispatchEvent(new StorageEvent("storage", { storageArea: localStorage })); });
    expect(library.result.current[0]).toEqual([]);
  });

  it("rejects a stale shared write even before the other tab's event arrives", () => {
    const { result } = renderHook(() => useLocalStorage("rooms", [] as string[], undefined, "shared"));
    window.localStorage.setItem("rooms", '["Art"]');
    act(() => { expect(result.current[1](["Music"])).toBe(false); });
    expect(result.current[0]).toEqual(["Art"]);
    expect(JSON.parse(window.localStorage.getItem("rooms")!)).toEqual(["Art"]);
    act(() => { expect(result.current[1](["Music", "Art"])).toBe(true); });
    expect(JSON.parse(window.localStorage.getItem("rooms")!)).toEqual(["Music", "Art"]);
  });

  it("catches a room change between initial render and subscribing to storage", () => {
    const rooms: string[] = [];
    const { result } = renderHook(() => {
      const library = useLocalStorage("rooms", rooms, undefined, "shared");
      useLayoutEffect(() => {
        window.localStorage.setItem("rooms", '["Library"]');
        window.dispatchEvent(new StorageEvent("storage", { storageArea: localStorage, key: "rooms" }));
      }, []);
      return library;
    });
    expect(result.current[0]).toEqual(["Library"]);
  });

  it("refreshes shared rooms after a back navigation without changing the live limit", () => {
    const rooms: string[] = [];
    const library = renderHook(() => useLocalStorage("rooms", rooms, undefined, "shared"));
    const meter = renderHook(() => useLocalStorage("limit", 60));
    window.localStorage.setItem("rooms", '["Studio"]');
    window.localStorage.setItem("limit", "70");
    act(() => { window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })); });
    expect(library.result.current[0]).toEqual(["Studio"]);
    expect(meter.result.current[0]).toBe(60);
  });

  it("keeps unsaved local rooms available for export if another tab changes storage", () => {
    const { result } = renderHook(() => useLocalStorage("rooms", [] as string[], undefined, "shared"));
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    act(() => { result.current[1](["Music"]); });
    write.mockRestore();
    window.localStorage.setItem("rooms", '["Art"]');
    act(() => { window.dispatchEvent(new StorageEvent("storage", { storageArea: localStorage, key: "rooms" })); });
    expect(result.current[0]).toEqual(["Music"]);
    expect(result.current[2]).toMatch(/export/i);
  });
});
