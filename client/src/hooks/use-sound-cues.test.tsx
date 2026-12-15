import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/voice-meter-settings";
import { useSoundCues } from "./use-sound-cues";

function makeAudioSource() {
  return {
    buffer: null,
    connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(),
    onended: null as (() => void) | null,
  };
}

class AudioContextMock {
  static instances: AudioContextMock[] = [];
  state: AudioContextState = "running";
  sampleRate = 48000;
  destination = {};
  sources: ReturnType<typeof makeAudioSource>[] = [];
  close = vi.fn(async () => { this.state = "closed"; });
  resume = vi.fn(async () => { this.state = "running"; });
  createBuffer = vi.fn((_channels: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  }));
  createGain = vi.fn(() => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() }));
  createBufferSource() {
    const source = makeAudioSource();
    this.sources.push(source);
    return source;
  }
  constructor() { AudioContextMock.instances.push(this); }
}

function setup(context: AudioContextMock | null = null) {
  const props = { context, settings: { ...DEFAULT_SETTINGS, alertSound: "ding" as const }, suspended: false };
  const hook = renderHook(({ context, settings, suspended }) =>
    useSoundCues(context as unknown as AudioContext | null, settings, suspended),
  { initialProps: props });
  return { ...hook, props };
}

describe("teacher sound controls", () => {
  beforeEach(() => {
    AudioContextMock.instances = [];
    vi.stubGlobal("AudioContext", AudioContextMock);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("closes a stalled preview and tells the teacher that sound is unavailable", async () => {
    vi.useFakeTimers();
    const context = new AudioContextMock();
    context.state = "suspended";
    context.resume.mockReturnValue(new Promise(() => {}));
    vi.stubGlobal("AudioContext", vi.fn(function () { return context; }));
    const { result } = setup();
    act(() => { void result.current.previewCue(); });
    expect(result.current.previewing).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(result.current.previewing).toBe(false);
    expect(result.current.soundError).toBe(true);
    expect(context.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("offers a way to stop previews, including after a late end from an older sound", async () => {
    const context = new AudioContextMock();
    const { result } = setup(context);
    await act(async () => { await result.current.previewCue(); });
    const oldEnd = context.sources[0].onended!;
    expect(result.current.previewing).toBe(true);
    act(() => { result.current.stopCue(); });
    expect(context.sources[0].stop).toHaveBeenCalledOnce();
    expect(result.current.previewing).toBe(false);
    await act(async () => { await result.current.previewCue(); });
    act(() => { oldEnd(); });
    expect(result.current.previewing).toBe(true);
    act(() => { context.sources[1].onended!(); });
    expect(result.current.previewing).toBe(false);
    expect(context.close).not.toHaveBeenCalled();
  });

  it("lets a manual preview finish before accepting another automatic cue", async () => {
    const context = new AudioContextMock();
    const { result, unmount } = setup(context);
    await act(async () => { await result.current.previewCue(); });
    act(() => { result.current.playCue(); });
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].stop).not.toHaveBeenCalled();
    act(() => { context.sources[0].onended?.(); });
    await act(async () => { result.current.playCue(); });
    expect(context.sources).toHaveLength(2);
    unmount();
    expect(context.sources[1].stop).toHaveBeenCalledOnce();
    expect(context.close).not.toHaveBeenCalled();
    expect(AudioContextMock.instances).toHaveLength(1);
  });

  it("does not report a playback failure when a pending preview is cancelled", async () => {
    const context = new AudioContextMock();
    context.state = "suspended";
    let resume!: () => void;
    context.resume.mockImplementation(() => new Promise<void>((resolve) => { resume = resolve; }));
    const { result } = setup(context);
    let pending!: Promise<void>;
    act(() => { pending = result.current.previewCue(); });
    act(() => { result.current.stopCue(); });
    await act(async () => { context.state = "running"; resume(); await pending; });
    expect(context.sources).toHaveLength(0);
    expect(result.current.soundError).toBe(false);
  });

  it("keeps a newer preview alive when an earlier context fails to resume", async () => {
    const { result } = setup();
    const first = new AudioContextMock();
    first.state = "suspended";
    let reject!: (reason: unknown) => void;
    first.resume.mockImplementation(() => new Promise<void>((_resolve, rejectResume) => { reject = rejectResume; }));
    const second = new AudioContextMock();
    vi.stubGlobal("AudioContext", vi.fn()
      .mockImplementationOnce(function () { return first; })
      .mockImplementationOnce(function () { return second; }));
    let pending!: Promise<void>;
    act(() => { pending = result.current.previewCue(); });
    await act(async () => { await result.current.previewCue(); });
    await act(async () => { reject(new Error("Device suspended")); await pending; });
    expect(second.sources).toHaveLength(1);
    expect(second.sources[0].stop).not.toHaveBeenCalled();
    expect(second.close).not.toHaveBeenCalled();
    expect(result.current.soundError).toBe(false);
    expect(first.close).toHaveBeenCalledOnce();
  });

  it("shows an automatic playback failure and clears it after a successful preview", async () => {
    const context = new AudioContextMock();
    context.state = "closed";
    const { result } = setup(context);
    await act(async () => { result.current.playCue(); });
    expect(result.current.soundError).toBe(true);
    context.state = "running";
    await act(async () => { await result.current.previewCue(); });
    expect(result.current.soundError).toBe(false);
  });

  it("closes an owned preview when it ends or preferences change", async () => {
    const { result, rerender, props } = setup();
    await act(async () => { await result.current.previewCue(); });
    const first = AudioContextMock.instances[0];
    act(() => { first.sources[0].onended?.(); });
    expect(first.close).toHaveBeenCalledOnce();
    await act(async () => { await result.current.previewCue(); });
    const second = AudioContextMock.instances[1];
    rerender({ ...props, settings: { ...props.settings, alertVolume: 0 } });
    expect(result.current.muted).toBe(true);
    expect(second.close).toHaveBeenCalledOnce();
    expect(second.sources[0].stop).toHaveBeenCalledOnce();
    await act(async () => { await result.current.previewCue(); result.current.playCue(); });
    expect(AudioContextMock.instances).toHaveLength(2);
  });

  it("stops playback on page exit and ignores hidden or suspended automatic cues", async () => {
    const context = new AudioContextMock();
    const { result, rerender, props } = setup(context);
    await act(async () => { result.current.playCue(); });
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expect(context.sources[0].stop).toHaveBeenCalledOnce();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => { result.current.playCue(); });
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    rerender({ ...props, suspended: true });
    act(() => { result.current.playCue(); });
    expect(context.sources).toHaveLength(1);
  });

  it("creates an audio context only for an explicit preview and closes it on exit", async () => {
    const { result, unmount } = setup();
    act(() => { result.current.playCue(); });
    expect(AudioContextMock.instances).toHaveLength(0);
    await act(async () => { await result.current.previewCue(); });
    const context = AudioContextMock.instances[0];
    expect(context.sources[0].start).toHaveBeenCalledOnce();
    unmount();
    expect(context.close).toHaveBeenCalledOnce();
    expect(context.sources[0].disconnect).toHaveBeenCalledOnce();
    expect(context.createGain.mock.results[0].value.disconnect).toHaveBeenCalledOnce();
  });

  it("cancels pending automatic playback when the microphone context changes", async () => {
    const context = new AudioContextMock();
    context.state = "suspended";
    let resume!: () => void;
    context.resume.mockImplementation(() => new Promise<void>((resolve) => { resume = resolve; }));
    const { result, rerender, props } = setup(context);
    act(() => { result.current.playCue(); });
    const replacement = new AudioContextMock();
    rerender({ ...props, context: replacement });
    await act(async () => { context.state = "running"; resume(); });
    expect(context.sources).toHaveLength(0);
    expect(result.current.soundError).toBe(false);
    await act(async () => { result.current.playCue(); });
    expect(replacement.sources).toHaveLength(1);
    expect(context.close).not.toHaveBeenCalled();
    expect(replacement.close).not.toHaveBeenCalled();
  });
});
