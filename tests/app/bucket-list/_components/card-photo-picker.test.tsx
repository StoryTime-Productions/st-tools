import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CardPhotoPicker } from "@/app/bucket-list/_components/card-photo-picker";

const fetchMock = vi.fn();
const reply = (body: unknown, ok = true) =>
  fetchMock.mockResolvedValueOnce({ ok, json: async () => body });
const photos = [
  { id: "p1", name: "1.jpg" },
  { id: "p2", name: "2.jpg" },
];

describe("CardPhotoPicker", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("offers the folder's photos and reports the choice, including back to the first", async () => {
    reply({ state: "ok", photos });
    const onChange = vi.fn();
    const { rerender } = render(<CardPhotoPicker itemId="b1" value={null} onChange={onChange} />);
    await userEvent.click(await screen.findByRole("radio", { name: "Photo 2 of 2" }));
    expect(onChange).toHaveBeenLastCalledWith("p2");
    expect(fetchMock).toHaveBeenCalledWith("/api/bucket-list/items/b1/photos");

    rerender(<CardPhotoPicker itemId="b1" value="p2" onChange={onChange} />);
    await userEvent.click(screen.getByRole("radio", { name: "First photo in the folder" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("says when the folder is empty", async () => {
    reply({ state: "ok", photos: [] });
    render(<CardPhotoPicker itemId="b1" value={null} onChange={vi.fn()} />);
    expect(await screen.findByText("No photos in the folder yet.")).toBeVisible();
  });

  it("says when the photos cannot be loaded", async () => {
    reply({}, false);
    render(<CardPhotoPicker itemId="b1" value={null} onChange={vi.fn()} />);
    expect(await screen.findByText("Couldn't load the photos.")).toBeVisible();
  });
});
