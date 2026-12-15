import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/voice-meter-settings";
import StatusPanel from "./status-panel";

const props = {
  demo: false, volume: 100, muted: false, isPaused: false, calibrating: false, adjusting: true,
  settings: DEFAULT_SETTINGS, reducedMotion: true, onPause: vi.fn(), onSettings: vi.fn(), onStart: vi.fn(),
  onStop: vi.fn(), onMute: vi.fn(), onCalibrate: vi.fn(), onCue: vi.fn(),
};

afterEach(cleanup);

describe("classroom feedback", () => {
  it("does not tell a loud class they are quiet when the teacher finishes adjustments", () => {
    const { rerender } = render(<StatusPanel {...props} />);
    expect(screen.getByRole("heading")).toHaveTextContent("A little softer");
    rerender(<StatusPanel {...props} adjusting={false} />);
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("heading")).toHaveTextContent("A little softer");
    expect(props.onCue).not.toHaveBeenCalled();
  });
});
