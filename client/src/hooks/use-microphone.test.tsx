import { Profiler } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMicrophone } from "./use-microphone";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

class MockTrack extends EventTarget {
  readyState: MediaStreamTrackState = "live";
  muted = false;
  stop = vi.fn(() => { this.readyState = "ended"; });
}

function createStream() {
  const track = new MockTrack();
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, track };
}

class MockAudioContext extends EventTarget {
  static instances: MockAudioContext[] = [];
  state: AudioContextState = "running";
  destination = {};
  close = vi.fn(async () => { this.state = "closed"; });
  resume = vi.fn(async () => { this.state = "running"; });
  analyser = {
    fftSize: 0,
    smoothingTimeConstant: 0,
    frequencyBinCount: 4,
    getByteFrequencyData: vi.fn((data: Uint8Array) => data.fill(30)),
    disconnect: vi.fn(),
  };
  source = { connect: vi.fn(), disconnect: vi.fn() };
  createAnalyser = vi.fn(() => this.analyser);
  createMediaStreamSource = vi.fn(() => this.source);

  constructor() {
    super();
    MockAudioContext.instances.push(this);
  }
}

describe("useMicrophone", () => {
  let getUserMedia: ReturnType<typeof vi.fn>;
  let capture: ReturnType<typeof createStream>;
  let frames: Map<number, FrameRequestCallback>;
  let nextFrame: number;

  beforeEach(() => {
    frames = new Map();
    nextFrame = 0;
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    }));
    vi.stubGlobal("cancelAnimationFrame", vi.fn((id: number) => frames.delete(id)));
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    capture = createStream();
    getUserMedia = vi.fn().mockResolvedValue(capture.stream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    MockAudioContext.instances = [];
    vi.stubGlobal("AudioContext", MockAudioContext);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function frame(timestamp: number) {
    await act(async () => {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(timestamp));
    });
  }

  it("waits for a teacher action before requesting or creating audio resources", () => {
    const { result } = renderHook(() => useMicrophone());
    expect(result.current.status).toBe("idle");
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(MockAudioContext.instances).toHaveLength(0);
  });

  it("stops tracks, disconnects nodes and closes the context when stopped", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const context = MockAudioContext.instances[0];
    await act(async () => { await result.current.stopMicrophone(); });
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(context.source.disconnect).toHaveBeenCalledTimes(1);
    expect(context.analyser.disconnect).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
    expect(result.current.status).toBe("stopped");
  });

  it("releases active microphone resources on unmount", async () => {
    const { result, unmount } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const context = MockAudioContext.instances[0];
    unmount();
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(context.source.disconnect).toHaveBeenCalledTimes(1);
    expect(context.analyser.disconnect).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("turns off capture immediately while context closure is pending", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const closing = deferred<void>();
    MockAudioContext.instances[0].close.mockReturnValue(closing.promise);
    let stopped!: Promise<void>;
    act(() => { stopped = result.current.stopMicrophone(); });
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(result.current.isMicrophoneActive).toBe(false);
    expect(result.current.status).toBe("stopped");
    expect(result.current.audioContext).toBeNull();
    await act(async () => { closing.resolve(); await stopped; });
  });

  it("releases late permission grants after the teacher stops", async () => {
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useMicrophone());
    let start!: Promise<boolean>;
    act(() => { start = result.current.requestPermission(); });
    await act(async () => { await result.current.stopMicrophone(); });
    await act(async () => { pending.resolve(capture.stream); await start; });
    expect(await start).toBe(false);
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(result.current.isMicrophoneActive).toBe(false);
    expect(result.current.status).toBe("stopped");
    expect(frames.size).toBe(0);
  });

  it("settles a cancelled start without waiting for the browser permission dialog", async () => {
    getUserMedia.mockReturnValue(new Promise<MediaStream>(() => {}));
    const { result } = renderHook(() => useMicrophone());
    let start!: Promise<boolean>;
    act(() => { start = result.current.requestPermission(); });
    const settled = vi.fn();
    void start.then(settled);
    await act(async () => { await result.current.stopMicrophone(); });
    expect(settled).toHaveBeenCalledWith(false);
  });

  it("releases late permission grants after unmount", async () => {
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValue(pending.promise);
    const { result, unmount } = renderHook(() => useMicrophone());
    let start!: Promise<boolean>;
    act(() => { start = result.current.requestPermission(); });
    unmount();
    await act(async () => { pending.resolve(capture.stream); await start; });
    expect(await start).toBe(false);
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("settles calibration as cancelled when stopped", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    let calibration!: Promise<unknown>;
    act(() => { calibration = result.current.calibrate(); });
    await act(async () => { await result.current.stopMicrophone(); });
    const settled = vi.fn();
    void calibration.then(settled);
    await act(async () => { await Promise.resolve(); });
    expect(settled).toHaveBeenCalledWith(null);
  });

  it("constructs and resumes the context within the initiating call", async () => {
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValue(pending.promise);
    const context = new MockAudioContext();
    context.state = "suspended";
    vi.stubGlobal("AudioContext", vi.fn(function () { return context; }));
    const { result } = renderHook(() => useMicrophone());
    let start!: Promise<boolean>;
    act(() => {
      start = result.current.requestPermission();
      expect(context.resume).toHaveBeenCalledTimes(1);
      expect(getUserMedia).toHaveBeenCalledTimes(1);
    });
    await act(async () => { pending.resolve(capture.stream); await start; });
    expect(result.current.audioContext).toBe(context);
    expect(result.current.status).toBe("active");
    expect(context.source.connect).toHaveBeenCalledWith(context.analyser);
    expect(context.source.connect).not.toHaveBeenCalledWith(context.destination);
  });

  it("coalesces repeated starts while permission is pending and while active", async () => {
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useMicrophone());
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    act(() => {
      first = result.current.requestPermission();
      second = result.current.requestPermission();
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(MockAudioContext.instances).toHaveLength(1);
    await act(async () => { pending.resolve(capture.stream); await Promise.all([first, second]); });
    await act(async () => { await result.current.requestPermission(); });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(MockAudioContext.instances).toHaveLength(1);
  });

  it("keeps a newer session alive when an older permission grant arrives", async () => {
    const oldCapture = createStream();
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(capture.stream);
    const { result } = renderHook(() => useMicrophone());
    let oldStart!: Promise<boolean>;
    act(() => { oldStart = result.current.requestPermission(); });
    await act(async () => { await result.current.stopMicrophone(); });
    await act(async () => { await result.current.requestPermission(); });
    const newContext = result.current.audioContext;
    await act(async () => { pending.resolve(oldCapture.stream); await oldStart; });
    expect(oldCapture.track.stop).toHaveBeenCalledTimes(1);
    expect(capture.track.stop).not.toHaveBeenCalled();
    expect(result.current.audioContext).toBe(newContext);
    expect(result.current.status).toBe("active");
  });

  it("ignores a stale denial after a newer session starts", async () => {
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(capture.stream);
    const { result } = renderHook(() => useMicrophone());
    let oldStart!: Promise<boolean>;
    act(() => { oldStart = result.current.requestPermission(); });
    await act(async () => { await result.current.stopMicrophone(); });
    await act(async () => { await result.current.requestPermission(); });
    await act(async () => {
      pending.reject(new DOMException("Denied", "NotAllowedError"));
      await oldStart;
    });
    expect(result.current.status).toBe("active");
    expect(result.current.permissionError).toBeNull();
    expect(capture.track.stop).not.toHaveBeenCalled();
  });

  it.each(["NotAllowedError", "SecurityError"])("releases the primed context on %s", async (name) => {
    getUserMedia.mockRejectedValue(new DOMException("Denied", name));
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { expect(await result.current.requestPermission()).toBe(false); });
    expect(MockAudioContext.instances[0].close).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("denied");
    expect(result.current.permissionError?.title).toMatch(/blocked/);
    expect(result.current.audioContext).toBeNull();
  });

  it("releases the primed context when the capture API throws synchronously", async () => {
    getUserMedia.mockImplementation(() => { throw new DOMException("Denied", "NotAllowedError"); });
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { expect(await result.current.requestPermission()).toBe(false); });
    expect(MockAudioContext.instances[0].close).toHaveBeenCalledTimes(1);
    expect(result.current.isMicrophoneActive).toBe(false);
  });

  it("releases late tracks when resuming the audio context fails", async () => {
    const pending = deferred<MediaStream>();
    getUserMedia.mockReturnValue(pending.promise);
    const context = new MockAudioContext();
    context.state = "suspended";
    context.resume.mockRejectedValue(new Error("Audio is blocked"));
    vi.stubGlobal("AudioContext", vi.fn(function () { return context; }));
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { expect(await result.current.requestPermission()).toBe(false); });
    await act(async () => { pending.resolve(capture.stream); await Promise.resolve(); });
    expect(result.current.status).toBe("error");
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["NotSupportedError", /another browser/i],
    ["NotFoundError", /connect or select/i],
    ["AbortError", /another app/i],
    ["NotReadableError", /another app/i],
    ["TimeoutError", /audio settings/i],
  ] as const)("explains how to recover from %s without leaking system details", async (name, advice) => {
    getUserMedia.mockRejectedValueOnce(new DOMException("Private system detail", name));
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { expect(await result.current.requestPermission()).toBe(false); });
    expect(result.current.permissionError?.message).toMatch(advice);
    expect(JSON.stringify(result.current.permissionError)).not.toContain("Private system detail");
    expect(result.current.isMicrophoneActive).toBe(false);
    expect(MockAudioContext.instances[0].close).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("identifies an insecure page before attempting any capture", async () => {
    vi.stubGlobal("isSecureContext", false);
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { expect(await result.current.requestPermission()).toBe(false); });
    expect(result.current.status).toBe("unsupported");
    expect(result.current.permissionError?.title).toMatch(/HTTPS/);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(MockAudioContext.instances).toHaveLength(0);
  });

  it("handles unavailable browser APIs without requesting capture", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { expect(await result.current.requestPermission()).toBe(false); });
    expect(result.current.status).toBe("unsupported");
    expect(MockAudioContext.instances).toHaveLength(0);
  });

  it("lets the teacher take time to grant access but releases the mic if audio never starts", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    const audio = deferred<void>();
    const context = new MockAudioContext();
    context.state = "suspended";
    context.resume.mockReturnValue(audio.promise);
    vi.stubGlobal("AudioContext", vi.fn(function () { return context; }));
    const { result } = renderHook(() => useMicrophone());
    let start!: Promise<boolean>;
    act(() => { start = result.current.requestPermission(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(result.current.status).toBe("starting");
    await act(async () => { permission.resolve(capture.stream); });
    expect(result.current.status).toBe("connecting");
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(result.current.status).toBe("error");
    expect(await start).toBe(false);
    expect(capture.track.stop).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
    await act(async () => { audio.resolve(); });
    expect(result.current.status).toBe("error");
    expect(frames.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases the mic if audio cannot resume after a background interruption", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const context = MockAudioContext.instances[0];
    await act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      context.state = "suspended";
      context.resume.mockReturnValue(deferred<void>().promise);
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.status).toBe("error");
    expect(capture.track.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores a previous resume attempt after the tab changes visibility again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const context = MockAudioContext.instances[0];
    const pending = deferred<void>();
    const visibility = (hidden: boolean) => {
      Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    await act(async () => {
      visibility(true);
      context.state = "suspended";
      context.resume.mockReturnValueOnce(pending.promise);
      visibility(false);
      visibility(true);
      visibility(false);
      pending.reject(new Error("stale"));
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(result.current.status).toBe("active");
    expect(frames.size).toBe(1);
    expect(capture.track.stop).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["ended", "mute"])("ends capture when the track reports %s", async (event) => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    await act(async () => { capture.track.dispatchEvent(new Event(event)); });
    expect(result.current.status).toBe("error");
    expect(result.current.isMicrophoneActive).toBe(false);
    expect(result.current.audioContext).toBeNull();
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("reports an audio context interruption instead of showing listening", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const context = MockAudioContext.instances[0];
    await act(async () => {
      context.state = "suspended";
      context.dispatchEvent(new Event("statechange"));
    });
    expect(result.current.status).toBe("error");
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
  });

  it("ends the session when the browser stops providing analyser data", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    MockAudioContext.instances[0].analyser.getByteFrequencyData.mockImplementation(() => {
      throw new Error("Audio capture has ended");
    });
    await frame(0);
    expect(result.current.status).toBe("error");
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("finishes physical cleanup even if disconnection and context closure fail", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const context = MockAudioContext.instances[0];
    context.source.disconnect.mockImplementation(() => { throw new Error("Already disconnected"); });
    context.close.mockRejectedValue(new Error("Already closed"));
    await act(async () => { await result.current.stopMicrophone(); });
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(context.analyser.disconnect).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("stopped");
    expect(frames.size).toBe(0);
  });

  it("stops capture and invalidates pending requests on pagehide", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    await act(async () => { window.dispatchEvent(new Event("pagehide")); });
    expect(capture.track.stop).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("stopped");
    expect(result.current.audioContext).toBeNull();
  });

  it("samples at most 30 times per second and publishes at most ten updates", async () => {
    const updates = vi.fn();
    const { result } = renderHook(() => useMicrophone(), {
      wrapper: ({ children }) => <Profiler id="meter" onRender={updates}>{children}</Profiler>,
    });
    await act(async () => { await result.current.requestPermission(); });
    const context = MockAudioContext.instances[0];
    let level = 1;
    context.analyser.getByteFrequencyData.mockImplementation((data) => data.fill(level++));
    updates.mockClear();
    for (let index = 0; index < 144; index++) await frame(index * 1000 / 144);
    expect(context.analyser.getByteFrequencyData.mock.calls.length).toBeLessThanOrEqual(30);
    expect(context.analyser.getByteFrequencyData.mock.calls.length).toBeGreaterThanOrEqual(20);
    expect(updates.mock.calls.length).toBeLessThanOrEqual(10);
    expect(updates.mock.calls.length).toBeGreaterThanOrEqual(7);
    expect(Number.isInteger(result.current.volumeLevel)).toBe(true);
  });

  it("pauses sampling while retaining the microphone and resumes on teacher action", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    await frame(0);
    expect(result.current.volumeLevel).toBeGreaterThan(0);
    act(() => { result.current.togglePause(); });
    expect(result.current.status).toBe("visuals-paused");
    expect(result.current.isMicrophoneActive).toBe(true);
    expect(result.current.volumeLevel).toBe(0);
    expect(frames.size).toBe(0);
    expect(capture.track.stop).not.toHaveBeenCalled();
    act(() => { result.current.togglePause(); });
    await frame(200);
    expect(result.current.status).toBe("active");
    expect(result.current.volumeLevel).toBeGreaterThan(0);
  });

  it("gives a quiet room the same decay time across displays and irregular analyser reads", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    const analyser = MockAudioContext.instances[0].analyser;
    let residual = 0;
    analyser.getByteFrequencyData.mockImplementation((bins) => {
      residual *= analyser.smoothingTimeConstant;
      return bins.fill(Math.round(255 * residual));
    });
    await frame(0);
    for (const times of [[50, 100, 150, 200], [275, 350, 400], [600]]) {
      residual = 1;
      for (const time of times) await frame(time);
      expect(residual).toBeCloseTo(0.8 ** 12, 8);
    }
    act(() => { result.current.togglePause(); });
    act(() => { result.current.togglePause(); });
    residual = 1;
    await frame(6000);
    expect(result.current.volumeLevel).toBe(0);
  });

  it("skips hidden-tab samples and resumes when visible", async () => {
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    await frame(0);
    const analyser = MockAudioContext.instances[0].analyser;
    await act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await frame(200);
    expect(result.current.volumeLevel).toBe(0);
    expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
    await act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await frame(400);
    expect(result.current.volumeLevel).toBeGreaterThan(0);
    expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(2);
  });

  it("returns a calibration suggestion only after real local samples", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(() => useMicrophone(5, 70));
    await act(async () => { await result.current.requestPermission(); });
    let calibration!: ReturnType<typeof result.current.calibrate>;
    act(() => { calibration = result.current.calibrate(); });
    for (let timestamp = 0; timestamp < 3000; timestamp += 50) await frame(timestamp);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    const suggestion = await calibration;
    expect(suggestion?.averageNoise).toBe(35);
    expect(suggestion?.recommendedThreshold).toBe(60);
    expect(result.current.isCalibrating).toBe(false);
  });

  it("distinguishes clipping at high sensitivity from an overloaded microphone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(() => useMicrophone(10, 70));
    await act(async () => { await result.current.requestPermission(); });
    let frameTime = 0;
    const captureLevel = async (level: number) => {
      MockAudioContext.instances[0].analyser.getByteFrequencyData.mockImplementation((bins) => bins.fill(level));
      let calibration!: ReturnType<typeof result.current.calibrate>;
      act(() => { calibration = result.current.calibrate(); });
      for (let i = 0; i < 60; i++) {
        await frame(frameTime);
        frameTime += 50;
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      return calibration;
    };
    const adjustable = await captureLevel(75);
    expect(adjustable?.averageNoise).toBe(100);
    expect(adjustable?.expectedNoise).toBeLessThan(adjustable!.recommendedThreshold);
    expect(adjustable?.recommendedSensitivity).toBeLessThan(9);
    const overloaded = await captureLevel(255);
    expect(overloaded?.averageNoise).toBe(100);
    expect(overloaded?.expectedNoise).toBeGreaterThan(overloaded!.recommendedThreshold);
  });

  it("rejects calibration with too few samples", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    let calibration!: ReturnType<typeof result.current.calibrate>;
    act(() => { calibration = result.current.calibrate(); });
    await frame(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(await calibration).toBeNull();
  });

  it("cancels the previous calibration when another begins", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(() => useMicrophone());
    await act(async () => { await result.current.requestPermission(); });
    let first!: ReturnType<typeof result.current.calibrate>;
    let second!: ReturnType<typeof result.current.calibrate>;
    act(() => { first = result.current.calibrate(); });
    act(() => { second = result.current.calibrate(); });
    expect(await first).toBeNull();
    await act(async () => { await result.current.stopMicrophone(); });
    expect(await second).toBeNull();
  });

  it.each(["pause", "hidden", "unmount", "settings"])("settles calibration when interrupted by %s", async (reason) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result, rerender, unmount } = renderHook(
      ({ sensitivity }) => useMicrophone(sensitivity),
      { initialProps: { sensitivity: 5 } },
    );
    await act(async () => { await result.current.requestPermission(); });
    let calibration!: ReturnType<typeof result.current.calibrate>;
    act(() => { calibration = result.current.calibrate(); });
    await act(async () => {
      if (reason === "pause") result.current.togglePause();
      if (reason === "unmount") unmount();
      if (reason === "settings") rerender({ sensitivity: 7 });
      if (reason === "hidden") {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }
    });
    expect(await calibration).toBeNull();
  });
});
