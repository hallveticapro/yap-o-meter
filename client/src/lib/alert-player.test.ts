import { describe, expect, it, vi } from "vitest";
import { ALERT_NAMES, createAlertPlayer, renderAlert } from "./alert-player";
import type { AlertSound } from "./voice-meter-settings";

const sounds = Object.keys(ALERT_NAMES) as AlertSound[];

describe("classroom cues", () => {
  it.each([22050, 44100, 48000, 96000])("keeps the four cues balanced and below clipping at %i Hz", (rate) => {
    for (const sound of sounds) {
      const samples = renderAlert(sound, rate);
      let peak = 0;
      let power = 0;
      let average = 0;
      for (const sample of samples) {
        peak = Math.max(peak, Math.abs(sample));
        power += sample * sample;
        average += sample;
      }
      expect(peak).toBeLessThan(0.8);
      expect(Math.abs(average / samples.length)).toBeLessThan(0.001);
      expect(Math.sqrt(power / rate)).toBeGreaterThan(0.08);
      expect(Math.sqrt(power / rate)).toBeLessThan(0.15);
      expect(Math.abs(samples[0])).toBe(0);
      expect(Math.abs(samples[samples.length - 1])).toBe(0);
      expect(samples.length / rate).toBeLessThan(2);
    }
  });

  it("does not make any sound at zero volume or after stop while resuming", async () => {
    let resume!: () => void;
    const context = {
      state: "suspended",
      createBuffer: vi.fn(),
      resume: vi.fn(() => new Promise<void>((resolve) => { resume = resolve; })),
    };
    const player = createAlertPlayer(context as unknown as AudioContext);
    for (const sound of sounds) expect(await player.play(sound, 0)).toBe(false);
    expect(context.resume).not.toHaveBeenCalled();
    const pending = player.play("ding", 50);
    player.stop();
    context.state = "running";
    resume();
    expect(await pending).toBe(false);
    expect(context.createBuffer).not.toHaveBeenCalled();
  });

  it("reuses the teacher's context, cancels overlapping sounds, and releases ended nodes", async () => {
    const sources: { stop: ReturnType<typeof vi.fn>; onended: () => void; disconnect: ReturnType<typeof vi.fn> }[] = [];
    const context = {
      sampleRate: 48000,
      state: "suspended",
      destination: {},
      resume: vi.fn(async () => { context.state = "running"; }),
      createBuffer: vi.fn((_: number, length: number) => ({ getChannelData: () => new Float32Array(length) })),
      createBufferSource: vi.fn(() => {
        const source = { connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), onended: vi.fn() };
        sources.push(source);
        return source;
      }),
      createGain: vi.fn(() => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() })),
    };
    const player = createAlertPlayer(context as unknown as AudioContext);
    const ended = vi.fn();
    expect(await player.play("chime", 40, ended)).toBe(true);
    const earlierEnd = sources[0].onended;
    expect(await player.play("chime", 75, ended)).toBe(true);
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.createBuffer).toHaveBeenCalledTimes(1);
    expect(context.createGain.mock.results[1].value.gain.value).toBe(0.75);
    expect(sources[0].stop).toHaveBeenCalledOnce();
    earlierEnd();
    expect(ended).not.toHaveBeenCalled();
    sources[1].onended();
    expect(sources[1].disconnect).toHaveBeenCalledOnce();
    expect(ended).toHaveBeenCalledOnce();
  });

  it.each(["start", "stop"])("releases connected nodes even when the audio device fails during %s", async (failure) => {
    const source = {
      connect: vi.fn(), disconnect: vi.fn(),
      start: vi.fn(() => { if (failure === "start") throw new Error("Device disconnected"); }),
      stop: vi.fn(() => { if (failure === "stop") throw new Error("Context closed"); }),
      onended: null as (() => void) | null,
    };
    const output = { gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() };
    const context = {
      sampleRate: 48000, state: "running", destination: {},
      createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
      createBufferSource: () => source,
      createGain: () => output,
    };
    const ended = vi.fn();
    const player = createAlertPlayer(context as unknown as AudioContext);
    expect(await player.play("ding", 50, ended)).toBe(failure !== "start");
    expect(() => { player.stop(); player.stop(); }).not.toThrow();
    expect(source.disconnect).toHaveBeenCalledOnce();
    expect(output.disconnect).toHaveBeenCalledOnce();
    expect(ended).not.toHaveBeenCalled();
  });
});
