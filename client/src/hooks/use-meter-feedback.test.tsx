import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMeterFeedback } from "./use-meter-feedback";

function setup(level = 40) {
  const props = { level, threshold: 70, suspended: false, adjusting: false, showHistory: true, onCue: vi.fn() };
  const hook = renderHook(useMeterFeedback, { initialProps: props });
  const change = (changes: Partial<typeof props>) => {
    Object.assign(props, changes);
    hook.rerender({ ...props });
  };
  return { ...hook, change, props };
}

function tick(ms: number) {
  act(() => vi.advanceTimersByTime(ms));
}

describe("live classroom feedback", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("samples the current level every second even during unbroken changes and keeps only a minute", () => {
    const { result, change } = setup();
    for (let i = 1; i <= 30; i++) {
      change({ level: i });
      tick(100);
    }
    expect(result.current.history).toEqual([10, 20, 30]);
    change({ level: 42 });
    tick(59000);
    expect(result.current.history).toEqual([30, ...Array(59).fill(42)]);
    change({ suspended: true, level: 0 });
    tick(3000);
    expect(result.current.history.at(-1)).toBe(42);
    change({ showHistory: false });
    expect(result.current.history).toEqual([]);
  });

  it("ignores brief spikes and cues a sustained crossing once using the latest sound choice", () => {
    const { change, props, result } = setup(71);
    const earlier = props.onCue;
    tick(799);
    change({ level: 70 });
    tick(2000);
    expect(earlier).not.toHaveBeenCalled();
    change({ level: 92 });
    tick(400);
    change({ level: 85, onCue: vi.fn() });
    tick(400);
    expect(earlier).not.toHaveBeenCalled();
    expect(props.onCue).toHaveBeenCalledOnce();
    expect(result.current.overLimit).toBe(true);
    tick(120000);
    change({ level: 69 });
    tick(1500);
    change({ level: 90 });
    tick(1500);
    expect(props.onCue).toHaveBeenCalledOnce();
    change({ level: 64 });
    tick(1200);
    expect(result.current.overLimit).toBe(false);
    change({ level: 93 });
    tick(800);
    expect(props.onCue).toHaveBeenCalledTimes(2);
  });

  it("cancels pending feedback during pause, calibration, threshold adjustments and page hiding", () => {
    const { props, change, unmount } = setup(83);
    tick(700);
    change({ suspended: true });
    tick(3200);
    change({ suspended: false });
    tick(700);
    change({ threshold: 65 });
    tick(700);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    tick(3000);
    expect(props.onCue).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    tick(799);
    unmount();
    tick(5000);
    expect(props.onCue).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the visual warning during the sound cooldown and never cues silence", () => {
    const { props, change, result } = setup(50);
    change({ threshold: 0 });
    tick(800);
    change({ level: 0 });
    tick(1200);
    expect(result.current.overLimit).toBe(false);
    change({ level: 12 });
    tick(800);
    expect(result.current.overLimit).toBe(true);
    expect(props.onCue).toHaveBeenCalledOnce();
  });

  it("delays visual announcements for spikes and clears the request once the class meets the limit", () => {
    const { result, props, change } = setup(90);
    tick(200);
    change({ level: 65 });
    expect(result.current.overLimit).toBe(false);
    change({ level: 88 });
    tick(300);
    expect(result.current.overLimit).toBe(true);
    expect(props.onCue).not.toHaveBeenCalled();
    tick(500);
    expect(props.onCue).toHaveBeenCalledOnce();
    change({ level: 70 });
    tick(500);
    expect(result.current.overLimit).toBe(false);
    tick(12000);
    change({ level: 81 });
    tick(1500);
    expect(result.current.overLimit).toBe(true);
    expect(props.onCue).toHaveBeenCalledOnce();
    change({ level: 66 });
    tick(1200);
    change({ level: 82 });
    tick(800);
    expect(props.onCue).toHaveBeenCalledTimes(2);
  });

  it("does not flash the all-clear for a momentary dip during a loud stretch", () => {
    const { result, change, props } = setup(95);
    tick(830);
    change({ level: 30 });
    tick(200);
    expect(result.current.overLimit).toBe(true);
    change({ level: 84 });
    tick(7000);
    expect(result.current.overLimit).toBe(true);
    expect(props.onCue).toHaveBeenCalledOnce();
  });

  it("never sounds when a session is suspended and waits for a new sustained crossing on resume", () => {
    const { props, change, result } = setup(71);
    tick(790);
    change({ suspended: true });
    tick(30000);
    expect(result.current.overLimit).toBe(false);
    expect(props.onCue).not.toHaveBeenCalled();
    change({ suspended: false });
    tick(799);
    expect(props.onCue).not.toHaveBeenCalled();
    tick(1);
    expect(props.onCue).toHaveBeenCalledOnce();
  });

  it("keeps the visible level warning when a teacher closes settings in a loud room", () => {
    const { change, props, result } = setup(60);
    change({ adjusting: true, level: 100 });
    tick(3000);
    expect(result.current.history).toEqual([]);
    expect(props.onCue).not.toHaveBeenCalled();
    expect(result.current.overLimit).toBe(true);
    change({ threshold: 100 });
    expect(result.current.overLimit).toBe(false);
    change({ threshold: 92 });
    change({ adjusting: false });
    expect(result.current.overLimit).toBe(true);
    tick(799);
    expect(props.onCue).not.toHaveBeenCalled();
    tick(1);
    expect(props.onCue).toHaveBeenCalledOnce();
  });
});
