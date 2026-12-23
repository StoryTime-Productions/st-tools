import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BucketGallery } from "@/app/bucket-list/_components/bucket-gallery";

const fetchMock = vi.fn();

function reply(body: unknown, ok = true) {
  fetchMock.mockResolvedValueOnce({ ok, json: async () => body });
}

const photos = [
  { id: "p1", name: "1.jpg" },
  { id: "p2", name: "2.jpg" },
  { id: "p3", name: "3.jpg" },
];

describe("BucketGallery", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("loads nothing until opened, then shows thumbnails through the member route", async () => {
    reply({ state: "ok", photos });
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findByRole("button", { name: "Open photo 1 of 3" })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/bucket-list/items/b1/photos");
    const thumb = document.querySelector("img");
    expect(thumb?.getAttribute("src")).toBe("/api/bucket-list/photos/p1?size=thumb");
    expect(screen.getByRole("button", { name: "Hide photos" }).getAttribute("aria-expanded")).toBe(
      "true"
    );

    await userEvent.click(screen.getByRole("button", { name: "Hide photos" }));
    expect(screen.queryByRole("button", { name: "Open photo 1 of 3" })).toBeNull();
  });

  it("puts the photo count on the toggle when the page already knows it", async () => {
    render(<BucketGallery itemId="b1" itemTitle="Camping" photoCount={39} />);
    expect(screen.getByRole("button", { name: "Photos (39)" })).toBeTruthy();
    reply({ state: "ok", photos });
    await userEvent.click(screen.getByRole("button", { name: "Photos (39)" }));
    expect(await screen.findByRole("button", { name: "Hide photos" })).toBeTruthy();
  });

  it("lays one or two photos out in two columns and more in three", async () => {
    reply({ state: "ok", photos: photos.slice(0, 2) });
    const { unmount } = render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    await screen.findByRole("button", { name: "Open photo 1 of 2" });
    expect(document.querySelector("ul")?.className).toContain("grid-cols-2");
    unmount();

    reply({ state: "ok", photos });
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    await screen.findByRole("button", { name: "Open photo 1 of 3" });
    expect(document.querySelector("ul")?.className).toContain("grid-cols-3");
  });

  it("opens a lightbox and steps with the buttons and the arrow keys, wrapping round", async () => {
    reply({ state: "ok", photos });
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open photo 2 of 3" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Photo 2 of 3");
    expect(screen.getByAltText("Camping, photo 2 of 3").getAttribute("src")).toBe(
      "/api/bucket-list/photos/p2?size=full"
    );

    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByAltText("Camping, photo 3 of 3")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByAltText("Camping, photo 1 of 3")).toBeTruthy();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByAltText("Camping, photo 3 of 3")).toBeTruthy();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByAltText("Camping, photo 1 of 3")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(screen.getByAltText("Camping, photo 3 of 3")).toBeTruthy();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("hides the step buttons for a single photo", async () => {
    reply({ state: "ok", photos: [photos[0]] });
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open photo 1 of 1" }));
    expect(screen.queryByRole("button", { name: /Next/ })).toBeNull();
  });

  it("says so when the folder is empty", async () => {
    reply({ state: "ok", photos: [] });
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findByText("No photos in the folder yet.")).toBeTruthy();
  });

  it("explains an unshared folder and an unconfigured server without a retry", async () => {
    reply({ state: "not-shared" });
    const first = render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findByText(/can't see this folder/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    first.unmount();

    reply({ state: "not-configured" });
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findByText(/aren't set up/)).toBeTruthy();
  });

  it("offers a retry after an error, whether the route fails or the network does", async () => {
    reply({}, false);
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(await screen.findByText(/Couldn't load the photos/)).toBeTruthy();

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/Couldn't load the photos/)).toBeTruthy();

    reply({ state: "ok", photos });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Open photo 1 of 3" })).toBeTruthy();
  });

  it("ignores a reply that lands after it was closed", async () => {
    let resolve: (value: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(screen.getByText("Loading photos...")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Hide photos" }));
    resolve({ ok: true, json: async () => ({ state: "ok", photos }) });
    reply({ state: "ok", photos: [] });
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(screen.queryByRole("button", { name: "Open photo 1 of 3" })).toBeNull();
  });

  it("returns focus to the thumbnail that was last shown when the lightbox closes", async () => {
    reply({ state: "ok", photos });
    render(<BucketGallery itemId="b1" itemTitle="Camping" />);
    await userEvent.click(screen.getByRole("button", { name: "Photos" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open photo 1 of 3" }));
    await screen.findByRole("dialog");
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open photo 2 of 3" }))
    );
  });
});
