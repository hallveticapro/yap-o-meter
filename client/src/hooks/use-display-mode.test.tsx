import { StrictMode, type PropsWithChildren } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDisplayMode } from "./use-display-mode";

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("classroom display lifecycle", () => {
  let fullscreenElement: Element | null;
  let requestFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let exitFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let originalDescriptors: (PropertyDescriptor | undefined)[];
  const properties = [
    [document, "fullscreenElement"],
    [document, "exitFullscreen"],
    [document.documentElement, "requestFullscreen"],
  ] as const;

  function fullscreenChange(element: Element | null) {
    fullscreenElement = element;
    document.dispatchEvent(new Event("fullscreenchange"));
  }

  beforeEach(() => {
    originalDescriptors = properties.map(([target, name]) => Object.getOwnPropertyDescriptor(target, name));
    fullscreenElement = null;
    requestFullscreen = vi.fn(async () => { fullscreenChange(document.documentElement); });
    exitFullscreen = vi.fn(async () => { fullscreenChange(null); });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreenElement });
    Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exitFullscreen });
    Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: requestFullscreen });
  });

  afterEach(() => {
    cleanup();
    properties.forEach(([target, name], index) => {
      const descriptor = originalDescriptors[index];
      if (descriptor) Object.defineProperty(target, name, descriptor);
      else Reflect.deleteProperty(target, name);
    });
    vi.restoreAllMocks();
  });

  it("enters and exits owned browser fullscreen without duplicate requests", async () => {
    const { result } = renderHook(useDisplayMode);
    expect(result.current.displayMode).toBe(false);
    await act(async () => { result.current.enter(); result.current.enter(); });
    expect(result.current.displayMode).toBe(true);
    expect(fullscreenElement).toBe(document.documentElement);
    expect(requestFullscreen).toHaveBeenCalledOnce();
    await act(async () => { result.current.exit(); });
    expect(result.current.displayMode).toBe(false);
    expect(fullscreenElement).toBeNull();
    expect(exitFullscreen).toHaveBeenCalledOnce();
  });

  it("keeps a usable projector view when native fullscreen is unavailable", () => {
    Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: undefined });
    const { result } = renderHook(useDisplayMode);
    act(() => { result.current.enter(); });
    expect(result.current.displayMode).toBe(true);
    act(() => { fullscreenChange(null); });
    expect(result.current.displayMode).toBe(true);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(result.current.displayMode).toBe(false);
    expect(exitFullscreen).not.toHaveBeenCalled();
  });

  it.each(["throw", "reject"])("keeps projector controls usable when fullscreen requests %s", async (failure) => {
    requestFullscreen.mockImplementation(() => {
      if (failure === "throw") throw new Error("Fullscreen blocked");
      return Promise.reject(new Error("Fullscreen blocked"));
    });
    const { result } = renderHook(useDisplayMode);
    await act(async () => { result.current.enter(); });
    expect(result.current.displayMode).toBe(true);
    act(() => { fullscreenChange(null); });
    expect(result.current.displayMode).toBe(true);
    act(() => { result.current.exit(); result.current.enter(); });
    expect(result.current.displayMode).toBe(true);
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    await act(async () => {});
    expect(exitFullscreen).not.toHaveBeenCalled();
  });

  it.each(["throw", "reject", "unavailable"])("leaves projector mode when native exit is %s", async (failure) => {
    const { result } = renderHook(useDisplayMode);
    await act(async () => { result.current.enter(); });
    if (failure === "unavailable") {
      Object.defineProperty(document, "exitFullscreen", { configurable: true, value: undefined });
    } else {
      exitFullscreen.mockImplementation(() => {
        if (failure === "throw") throw new Error("Exit blocked");
        return Promise.reject(new Error("Exit blocked"));
      });
    }
    await act(async () => { result.current.exit(); });
    expect(result.current.displayMode).toBe(false);
  });

  it("follows browser fullscreen exit even while its request promise is pending", async () => {
    const pending = deferred();
    requestFullscreen.mockReturnValue(pending.promise);
    const { result } = renderHook(useDisplayMode);
    act(() => { result.current.enter(); fullscreenChange(document.documentElement); fullscreenChange(null); });
    expect(result.current.displayMode).toBe(false);
    await act(async () => { pending.resolve(); });
    expect(result.current.displayMode).toBe(false);
    await act(async () => { result.current.enter(); });
    expect(result.current.displayMode).toBe(true);
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
  });

  it("lets Escape cancel a pending request and immediately enter again", async () => {
    const first = deferred();
    const second = deferred();
    requestFullscreen.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(useDisplayMode);
    act(() => { result.current.enter(); });
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(result.current.displayMode).toBe(false);
    act(() => { result.current.enter(); });
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    await act(async () => { first.reject(new Error("Cancelled")); fullscreenChange(document.documentElement); second.resolve(); });
    expect(result.current.displayMode).toBe(true);
    expect(exitFullscreen).not.toHaveBeenCalled();
    act(() => { fullscreenChange(null); });
    expect(result.current.displayMode).toBe(false);
  });

  it.each(["exit", "unmount"])("releases fullscreen that arrives after %s", async (cancel) => {
    const pending = deferred();
    requestFullscreen.mockReturnValue(pending.promise);
    const { result, unmount } = renderHook(useDisplayMode);
    act(() => { result.current.enter(); });
    act(() => { if (cancel === "exit") result.current.exit(); else unmount(); });
    await act(async () => { fullscreenElement = document.documentElement; pending.resolve(); });
    expect(fullscreenElement).toBeNull();
    expect(exitFullscreen).toHaveBeenCalledOnce();
    if (cancel === "exit") expect(result.current.displayMode).toBe(false);
  });

  it("does not let a stale completion exit a newer display session", async () => {
    const first = deferred();
    const second = deferred();
    requestFullscreen.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = renderHook(useDisplayMode);
    act(() => { result.current.enter(); result.current.exit(); result.current.enter(); });
    await act(async () => { fullscreenChange(document.documentElement); second.resolve(); first.resolve(); });
    expect(result.current.displayMode).toBe(true);
    expect(fullscreenElement).toBe(document.documentElement);
    expect(exitFullscreen).not.toHaveBeenCalled();
    act(() => { fullscreenChange(null); });
    expect(result.current.displayMode).toBe(false);
  });

  it.each(["another element", "document root"])("preserves existing fullscreen on %s", async (target) => {
    const existing = target === "document root" ? document.documentElement : document.createElement("video");
    fullscreenElement = existing;
    const { result, unmount } = renderHook(useDisplayMode);
    act(() => { result.current.enter(); });
    expect(result.current.displayMode).toBe(true);
    expect(requestFullscreen).not.toHaveBeenCalled();
    act(() => { result.current.exit(); });
    unmount();
    expect(fullscreenElement).toBe(existing);
    expect(exitFullscreen).not.toHaveBeenCalled();
  });

  it("releases an earlier fullscreen request when a newer attempt was rejected", async () => {
    const first = deferred();
    requestFullscreen.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error("Cancelled"));
    const { result } = renderHook(useDisplayMode);
    await act(async () => { result.current.enter(); result.current.exit(); result.current.enter(); });
    await act(async () => { fullscreenChange(document.documentElement); first.resolve(); });
    expect(result.current.displayMode).toBe(true);
    await act(async () => { result.current.exit(); });
    expect(fullscreenElement).toBeNull();
    expect(exitFullscreen).toHaveBeenCalledOnce();
  });

  it("does not exit another element after an owned request is superseded", async () => {
    const pending = deferred();
    requestFullscreen.mockReturnValue(pending.promise);
    const { result, unmount } = renderHook(useDisplayMode);
    act(() => { result.current.enter(); });
    fullscreenElement = document.createElement("video");
    act(() => { result.current.exit(); });
    unmount();
    await act(async () => { pending.resolve(); });
    expect(fullscreenElement?.tagName).toBe("VIDEO");
    expect(exitFullscreen).not.toHaveBeenCalled();
  });

  it("relinquishes ownership when another fullscreen element replaces the display", async () => {
    const { result } = renderHook(useDisplayMode);
    await act(async () => { result.current.enter(); });
    const video = document.createElement("video");
    act(() => { fullscreenChange(video); });
    expect(result.current.displayMode).toBe(false);
    expect(fullscreenElement).toBe(video);
    act(() => { result.current.enter(); fullscreenChange(document.documentElement); result.current.exit(); });
    expect(fullscreenElement).toBe(document.documentElement);
    expect(exitFullscreen).not.toHaveBeenCalled();
    expect(requestFullscreen).toHaveBeenCalledOnce();
  });

  it("cleans up listeners and fullscreen in Strict Mode and ignores calls after unmount", async () => {
    const documentRemove = vi.spyOn(document, "removeEventListener");
    const windowRemove = vi.spyOn(window, "removeEventListener");
    const wrapper = ({ children }: PropsWithChildren) => <StrictMode>{children}</StrictMode>;
    const { result, unmount } = renderHook(useDisplayMode, { wrapper });
    const enter = result.current.enter;
    await act(async () => { enter(); });
    unmount();
    expect(fullscreenElement).toBeNull();
    expect(exitFullscreen).toHaveBeenCalledOnce();
    expect(documentRemove.mock.calls.filter(([name]) => name === "fullscreenchange")).toHaveLength(2);
    expect(windowRemove.mock.calls.filter(([name]) => name === "keydown")).toHaveLength(2);
    act(() => { enter(); fullscreenChange(document.documentElement); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(requestFullscreen).toHaveBeenCalledOnce();
    expect(exitFullscreen).toHaveBeenCalledOnce();
  });
});
