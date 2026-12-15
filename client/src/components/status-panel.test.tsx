import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/voice-meter-settings";
import StatusPanel from "./status-panel";

const props = {
  demo: false, volume: 100, muted: false, isPaused: false, calibrating: false, adjusting: true,
  settings: DEFAULT_SETTINGS, reducedMotion: true, onPause: vi.fn(), onSettings: vi.fn(), onStart: vi.fn(),
  onStop: vi.fn(), onMute: vi.fn(), onCalibrate: vi.fn(), onCue: vi.fn(),
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("classroom feedback", () => {
  it.each([true, false])("exposes the next screen before moving focus to the microphone state (demo %s)", (demo) => {
    vi.useFakeTimers();
    render(<StatusPanel {...props} demo={demo} />);
    const target = demo ? screen.getByRole("slider", { name: "Demo volume" }) : screen.getByText("Mic on");
    if (demo) expect(target).toHaveAccessibleDescription("Demo · Mic off");
    expect(target).not.toHaveFocus();
    act(() => { vi.advanceTimersByTime(200); });
    expect(target).toHaveFocus();
  });

  it("leaves a teacher who already reached Stop in control", () => {
    vi.useFakeTimers();
    render(<StatusPanel {...props} />);
    const stop = screen.getByRole("button", { name: "Stop mic" });
    stop.focus();
    act(() => { vi.advanceTimersByTime(500); });
    expect(stop).toHaveFocus();
  });

  it("cancels pending focus when the session closes immediately", () => {
    vi.useFakeTimers();
    const { unmount } = render(<StatusPanel {...props} demo />);
    const focus = vi.spyOn(screen.getByRole("slider"), "focus");
    unmount();
    act(() => { vi.advanceTimersByTime(500); });
    expect(focus).not.toHaveBeenCalled();
  });

  it.each([0, 100])("shows a visible first history sample at %i percent and resets it on opt-out", (volume) => {
    vi.useFakeTimers();
    const settings = { ...DEFAULT_SETTINGS, showHistory: true, enableAlerts: false };
    const panel = <StatusPanel {...props} volume={volume} settings={settings} adjusting={false} />;
    const { rerender } = render(panel);
    expect(screen.getByRole("img", { name: /Waiting for the first/ }).querySelector("circle")).toBeNull();
    act(() => { vi.advanceTimersByTime(1000); });
    const graph = screen.getByRole("img", { name: new RegExp(`${volume}%.*1 active second`) });
    const marker = graph.querySelector("circle")!;
    expect(marker).toBeInTheDocument();
    const [, , width, height] = graph.getAttribute("viewBox")!.split(" ").map(Number);
    const radius = Number(marker.getAttribute("r"));
    const x = Number(marker.getAttribute("cx"));
    const y = Number(marker.getAttribute("cy"));
    expect(radius).toBeGreaterThan(0);
    expect(Math.min(x, y, width - x, height - y)).toBeGreaterThanOrEqual(radius);
    rerender(<StatusPanel {...props} settings={{ ...settings, showHistory: false }} />);
    expect(graph).not.toBeInTheDocument();
    rerender(panel);
    expect(screen.getByRole("img", { name: /Waiting for the first/ }).querySelector("circle")).toBeNull();
  });

  it("keeps the stop action and a quiet-room instruction available without motion during calibration", () => {
    render(<StatusPanel {...props} calibrating />);
    expect(screen.getByRole("heading")).toHaveTextContent("Listening");
    expect(screen.getByText(/quiet for 3 seconds/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Stop mic" })).toBeEnabled();
    expect(screen.queryByRole("meter")).toBeNull();
    expect(screen.getByRole("button", { name: "Pause visuals" })).toBeDisabled();
  });

  it("does not tell a loud class they are quiet when the teacher finishes adjustments", () => {
    const { rerender } = render(<StatusPanel {...props} />);
    expect(screen.getByRole("heading")).toHaveTextContent("A little softer");
    rerender(<StatusPanel {...props} adjusting={false} />);
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("heading")).toHaveTextContent("A little softer");
    expect(props.onCue).not.toHaveBeenCalled();
  });
});
