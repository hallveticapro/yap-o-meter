export function audioContextConstructor() {
  return window.AudioContext || (window as typeof window & {
    webkitAudioContext?: typeof AudioContext;
  }).webkitAudioContext;
}

export function startAudio(context: AudioContext) {
  const resume = context.state === "suspended" ? context.resume() : Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = true;
  let cancel!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    cancel = () => reject(new DOMException("Audio failed to start", "TimeoutError"));
  });
  const ready = Promise.race([resume, stopped]).finally(() => {
    pending = false;
    clearTimeout(timer);
  });
  const watch = () => {
    if (pending && timer === undefined) timer = setTimeout(cancel, 5000);
  };
  return { ready, watch, cancel };
}
