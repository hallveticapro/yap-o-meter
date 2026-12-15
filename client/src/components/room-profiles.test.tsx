import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, MAX_ROOM_PROFILES, createRoomProfile } from "@/lib/voice-meter-settings";
import RoomProfiles from "./room-profiles";

const makeRoom = (name: string) => createRoomProfile(name, DEFAULT_SETTINGS);
const button = (name: string) => screen.getByRole("button", { name });
const roomName = () => screen.getByRole("textbox", { name: "Room name" });

function setup(profiles = [makeRoom("Library")]) {
  const props = {
    profiles, settings: { ...DEFAULT_SETTINGS, threshold: 80 },
    onProfiles: vi.fn(() => true), onSettings: vi.fn(),
  };
  return { ...props, ...render(<RoomProfiles {...props} />) };
}

afterEach(cleanup);

describe("room profiles", () => {
  it("moves focus to confirmation, then returns to the teacher's original control on cancellation", () => {
    const { onProfiles } = setup();
    const remove = button("Delete Library");
    remove.focus();
    fireEvent.click(remove);
    expect(screen.getByRole("heading", { name: /Delete.*Library/ })).toHaveFocus();
    fireEvent.click(button("Cancel"));
    expect(button("Delete Library")).toHaveFocus();
    expect(onProfiles).not.toHaveBeenCalled();
  });

  it("keeps the room identity on an intentional replacement even at the limit", () => {
    const rooms = Array.from({ length: MAX_ROOM_PROFILES }, (_, index) => makeRoom(`Room ${index}`));
    const { onProfiles } = setup(rooms);
    fireEvent.change(roomName(), { target: { value: "A new room" } });
    expect(button("Save")).toBeDisabled();
    fireEvent.change(roomName(), { target: { value: " room 3 " } });
    fireEvent.click(button("Save"));
    expect(onProfiles).not.toHaveBeenCalled();
    fireEvent.click(button("Replace room"));
    expect(onProfiles).toHaveBeenCalledWith([
      expect.objectContaining({ id: rooms[3].id, name: "room 3", settings: expect.objectContaining({ threshold: 80 }) }),
      ...rooms.filter((room) => room !== rooms[3]),
    ]);
    expect(roomName()).toHaveFocus();
  });

  it("never guesses which room to replace when an older export contains repeated names", () => {
    const [first, second] = [makeRoom("Studio"), makeRoom("STUDIO")];
    const { onProfiles } = setup([first, second]);
    fireEvent.change(roomName(), { target: { value: "studio" } });
    expect(button("Save")).toBeDisabled();
    fireEvent.click(button("Delete STUDIO (2 of 2)"));
    expect(screen.getByRole("heading", { name: /STUDIO \(2 of 2\)/ })).toBeInTheDocument();
    fireEvent.click(button("Delete room"));
    expect(onProfiles).toHaveBeenCalledWith([first]);
  });

  it("withdraws a pending deletion when the library changes in a second tab", () => {
    const { profiles, settings, onProfiles, onSettings, rerender } = setup();
    fireEvent.click(button("Delete Library"));
    rerender(<RoomProfiles {...{ settings, onProfiles, onSettings }} profiles={[makeRoom("Studio"), ...profiles]} />);
    expect(screen.queryByRole("button", { name: "Delete room" })).not.toBeInTheDocument();
    expect(screen.getByText(/changed in another tab/i)).toBeInTheDocument();
    expect(button("Delete Studio")).toBeInTheDocument();
    expect(onProfiles).not.toHaveBeenCalled();
  });

  it("won't replace the teacher's current settings when an import conflicts with a newer save", async () => {
    const { onProfiles, onSettings, container } = setup();
    onProfiles.mockReturnValue(false);
    const file = { size: 50, text: async () => '{"settings":{"threshold":55},"roomProfiles":[]}' };
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [file] } });
    fireEvent.click(await screen.findByRole("button", { name: "Apply import" }));
    expect(onSettings).not.toHaveBeenCalled();
    expect(screen.getByText(/changed in another tab/i)).toBeInTheDocument();
    expect(button("Import")).toHaveFocus();
  });

  it("announces a malformed import and allows another attempt without changing any rooms", async () => {
    const { onProfiles, container } = setup();
    const file = { size: 1, text: async () => "{" };
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/not valid JSON/);
    expect(onProfiles).not.toHaveBeenCalled();
    expect(button("Import")).toBeEnabled();
  });
});
