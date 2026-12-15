import type { AlertSound } from "./voice-meter-settings";
import { startAudio } from "./audio-startup";

export const ALERT_NAMES = {
  shush: "Soft shush",
  ding: "Three dings",
  chime: "Gentle chime",
  bell: "School bell",
} satisfies Record<AlertSound, string>;

const notes = {
  ding: [[0, 880], [0.24, 783.99], [0.48, 659.25]],
  chime: [[0, 523.25], [0.13, 659.25], [0.27, 783.99]],
  bell: [[0, 587.33]],
} as const;

const duration = { shush: 0.85, ding: 0.96, chime: 1.42, bell: 1.65 };

function synthesizeShush(samples: Float32Array, rate: number) {
  let seed = 9327;
  let low = 0;
  let high = 0;
  let smooth = 0;
  const a = 1 - Math.exp(-2 * Math.PI * 1300 / rate);
  const b = 1 - Math.exp(-2 * Math.PI * 4200 / rate);
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    low += a * (noise - low);
    high += b * (noise - high);
    smooth += b * (high - low - smooth);
    const t = i / (samples.length - 1);
    samples[i] = smooth * Math.sin(Math.PI * t) ** 1.4 * (1.4 - t);
  }
}

export function renderAlert(sound: AlertSound, sampleRate: number) {
  const samples = new Float32Array(Math.ceil(sampleRate * duration[sound]));
  if (sound === "shush") {
    synthesizeShush(samples, sampleRate);
  } else {
    const bell = sound === "bell";
    const decay = bell ? 3.6 : sound === "chime" ? 5 : 12;
    const attack = sound === "chime" ? 0.024 : 0.012;
    for (const [offset, frequency] of notes[sound]) {
      const start = Math.round(offset * sampleRate);
      for (let i = start; i < samples.length; i++) {
        const t = (i - start) / sampleRate;
        const phase = 2 * Math.PI * frequency * t;
        const envelope = Math.min(1, t / attack) * Math.exp(-decay * t);
        const fundamental = Math.sin(phase);
        const overtone = 0.23 * Math.sin(phase * (bell ? 2.01 : 2)) * Math.exp(-4 * t);
        const shimmer = bell ? 0.12 * Math.sin(phase * 2.72) * Math.exp(-8 * t) : 0;
        samples[i] += (fundamental + overtone + shimmer) * envelope;
      }
    }
  }
  let peak = 0;
  let energy = 0;
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= Math.min(1, (samples.length - 1 - i) / (sampleRate * 0.06));
    peak = Math.max(peak, Math.abs(samples[i]));
    energy += samples[i] * samples[i];
  }
  const gain = Math.min(0.78 / peak, 0.135 / Math.sqrt(energy / sampleRate));
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}

export function createAlertPlayer(context: AudioContext) {
  const buffers = new Map<AlertSound, AudioBuffer>();
  let playback: { source: AudioBufferSourceNode; release: () => void } | null = null;
  let generation = 0;
  let startup: ReturnType<typeof startAudio> | null = null;

  function stop() {
    generation++;
    startup?.cancel();
    startup = null;
    const current = playback;
    playback = null;
    if (!current) return;
    current.source.onended = null;
    try {
      current.source.stop();
    } catch {
      return;
    } finally {
      current.release();
    }
  }

  async function play(sound: AlertSound, volume: number, onEnd?: () => void) {
    stop();
    if (!Number.isFinite(volume) || volume <= 0 || context.state === "closed") return false;
    const request = generation;
    let next: AudioBufferSourceNode | null = null;
    let output: GainNode | null = null;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      next?.disconnect();
      output?.disconnect();
    };
    try {
      if (context.state === "suspended") {
        startup = startAudio(context);
        startup.watch();
        await startup.ready;
        if (request === generation) startup = null;
      }
      if (request !== generation || context.state !== "running") return false;

      let buffer = buffers.get(sound);
      if (!buffer) {
        const samples = renderAlert(sound, context.sampleRate);
        buffer = context.createBuffer(1, samples.length, context.sampleRate);
        buffer.getChannelData(0).set(samples);
        buffers.set(sound, buffer);
      }

      next = context.createBufferSource();
      output = context.createGain();
      next.buffer = buffer;
      output.gain.value = Math.min(volume, 100) / 100;
      next.connect(output);
      output.connect(context.destination);
      next.onended = () => {
        release();
        if (playback?.source === next) {
          playback = null;
          onEnd?.();
        }
      };
      playback = { source: next, release };
      next.start();
      return true;
    } catch {
      if (playback?.source === next) playback = null;
      release();
      return false;
    }
  }

  return { play, stop };
}
