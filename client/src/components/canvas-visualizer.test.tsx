import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CanvasVisualizer from "./canvas-visualizer";

const props = { theme: "balls", volumeLevel: 0, isPaused: false, disableInteractions: false } as const;
const sprites = vi.fn();
const context = {
  clearRect: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(),
  moveTo: vi.fn(), ellipse: vi.fn(), fill: vi.fn(), save: vi.fn(),
  restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), drawImage: sprites,
};
const frames = new Map<number, FrameRequestCallback>();
let tick = 0;
let resize: () => void;

function drawFrame() {
  const current = [...frames.values()];
  frames.clear();
  for (const frame of current) frame(tick * 16.7);
}

describe("classroom canvas", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(1280);
    vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(580);
    vi.stubGlobal("devicePixelRatio", 3);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
      frames.set(++tick, fn);
      return tick;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    vi.stubGlobal("ResizeObserver", class {
      constructor(fn: () => void) { resize = fn; }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal("Image", class {
      naturalWidth = 960;
    });
  });

  afterEach(() => {
    cleanup();
    frames.clear();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("preserves resting positions across new readings and switches artwork on theme selection", () => {
    const { rerender } = render(<CanvasVisualizer {...props} />);
    context.translate.mockClear();
    drawFrame();
    const points = context.translate.mock.calls.slice();
    expect(points.length).toBeGreaterThan(8);
    expect(frames.size).toBe(0);
    context.translate.mockClear();
    rerender(<CanvasVisualizer {...props} volumeLevel={2} />);
    drawFrame();
    expect(context.translate.mock.calls).toEqual(points);
    expect(sprites.mock.lastCall?.[2]).toBe(0);
    rerender(<CanvasVisualizer {...props} theme="stars" />);
    expect(sprites.mock.lastCall?.[2]).toBe(320);
  });

  it("bursts on a click or keyboard activation, freezes instantly and stops all frame work on exit", () => {
    const { rerender, unmount } = render(<CanvasVisualizer {...props} />);
    drawFrame();
    const canvas = screen.getByRole("button");
    fireEvent.click(canvas, { clientX: 300, clientY: 350 });
    drawFrame();
    expect(frames.size).toBe(1);
    rerender(<CanvasVisualizer {...props} isPaused />);
    expect(frames.size).toBe(0);
    expect(screen.getByRole("img")).toHaveAttribute("tabindex", "-1");
    fireEvent.click(canvas);
    expect(frames.size).toBe(0);
    rerender(<CanvasVisualizer {...props} disableInteractions />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<CanvasVisualizer {...props} />);
    fireEvent.keyDown(canvas, { key: "Enter" });
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
  });

  it.each([0, 0.9999])("keeps sticker corners within the guide at extreme tilts (%s)", (random) => {
    vi.spyOn(Math, "random").mockReturnValue(random);
    render(<CanvasVisualizer {...props} theme="math" volumeLevel={42} />);
    fireEvent.click(screen.getByRole("button"), { clientX: 500, clientY: 420 });
    drawFrame();
    const angles = context.rotate.mock.calls.map(([angle]) => Math.abs(angle));
    expect(Math.max(...angles)).toBeGreaterThan(0);
    expect(Math.max(...angles)).toBeLessThanOrEqual(Math.PI / 30);
  });

  it("repositions the guide when the limit or play area changes and hides it on pause", () => {
    const { rerender } = render(<CanvasVisualizer {...props} limit={0} />);
    const mark = (level: number) => parseFloat(screen.getByText(`${level}%`).parentElement!.style.bottom);
    expect(mark(0)).toBeGreaterThan(80);
    rerender(<CanvasVisualizer {...props} limit={100} />);
    expect(mark(100)).toBeGreaterThan(500);
    expect(mark(100)).toBeLessThan(580);
    vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(240);
    act(resize);
    expect(mark(100)).toBeLessThan(240);
    rerender(<CanvasVisualizer {...props} limit={100} isPaused />);
    expect(screen.queryByText("100%")).toBeNull();
    rerender(<CanvasVisualizer {...props} />);
    expect(screen.queryByText("100%")).toBeNull();
  });

  it("uses the playfield size, caps pixel work and handles height-only resizes while paused", () => {
    render(<CanvasVisualizer {...props} isPaused />);
    const canvas = screen.getByRole("img") as HTMLCanvasElement;
    expect(canvas.width).toBe(2560);
    expect(canvas.height).toBe(1160);
    sprites.mockClear();
    act(resize);
    expect(sprites).not.toHaveBeenCalled();
    vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(400);
    act(resize);
    expect(canvas.height).toBe(800);
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(3840);
    vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(2160);
    act(resize);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(3_003_000);
    expect(frames.size).toBe(0);
  });
});
