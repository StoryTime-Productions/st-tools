import { beforeEach, describe, expect, it, vi } from "vitest";

const ITEM = "33333333-3333-4333-8333-333333333333";
const FOLDER = "1AbCdEfGhIjKlMnOpQrStUvWx";
const FILE = "1FileFileFileFile12";

async function load(user: unknown = { id: "u" }) {
  vi.resetModules();
  const drive = {
    listFolderPhotos: vi.fn().mockResolvedValue({ state: "ok", photos: [{ id: FILE, name: "a" }] }),
    getPhotoInfo: vi
      .fn()
      .mockResolvedValue({ id: FILE, name: "a", mimeType: "image/jpeg", parents: [FOLDER] }),
    fetchPhoto: vi
      .fn()
      .mockImplementation(
        async () => new Response("bytes", { headers: { "content-type": "image/webp" } })
      ),
  };
  const prisma = {
    bucketItem: {
      findUnique: vi.fn().mockResolvedValue({ status: "DONE", driveFolderId: FOLDER }),
      findFirst: vi.fn().mockResolvedValue({ id: ITEM }),
    },
  };
  vi.doMock("@/lib/get-current-user", () => ({ getCurrentUser: vi.fn().mockResolvedValue(user) }));
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/drive", () => drive);
  const list = await import("@/app/api/bucket-list/items/[itemId]/photos/route");
  const photo = await import("@/app/api/bucket-list/photos/[fileId]/route");
  return { list: list.GET, photo: photo.GET, drive, prisma };
}

const listCall = (get: Awaited<ReturnType<typeof load>>["list"], id = ITEM) =>
  get(new Request("http://x"), { params: Promise.resolve({ itemId: id }) });
const photoCall = (get: Awaited<ReturnType<typeof load>>["photo"], id = FILE, query = "") =>
  get(new Request(`http://x/p${query}`), { params: Promise.resolve({ fileId: id }) });

describe("GET /api/bucket-list/items/[itemId]/photos", () => {
  beforeEach(() => vi.clearAllMocks());

  it("needs a signed-in member", async () => {
    const { list } = await load(null);
    expect((await listCall(list)).status).toBe(401);
  });

  it("404s a bad id, a missing item, a not-done item and one without a folder", async () => {
    const { list, prisma } = await load();
    expect((await listCall(list, "nope")).status).toBe(404);
    prisma.bucketItem.findUnique.mockResolvedValueOnce(null);
    expect((await listCall(list)).status).toBe(404);
    prisma.bucketItem.findUnique.mockResolvedValueOnce({ status: "TODO", driveFolderId: FOLDER });
    expect((await listCall(list)).status).toBe(404);
    prisma.bucketItem.findUnique.mockResolvedValueOnce({ status: "DONE", driveFolderId: null });
    expect((await listCall(list)).status).toBe(404);
  });

  it("returns the folder's photos", async () => {
    const { list, drive } = await load();
    const response = await listCall(list);
    expect(await response.json()).toEqual({ state: "ok", photos: [{ id: FILE, name: "a" }] });
    expect(drive.listFolderPhotos).toHaveBeenCalledWith(FOLDER);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("GET /api/bucket-list/photos/[fileId]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("needs a signed-in member", async () => {
    const { photo } = await load(null);
    expect((await photoCall(photo)).status).toBe(401);
  });

  it("404s an odd id, a non-image, a file outside any linked folder", async () => {
    const { photo, drive, prisma } = await load();
    expect((await photoCall(photo, "../x")).status).toBe(404);
    drive.getPhotoInfo.mockResolvedValueOnce(null);
    expect((await photoCall(photo)).status).toBe(404);
    drive.getPhotoInfo.mockResolvedValueOnce({ id: FILE, name: "a", mimeType: "image/png" });
    expect((await photoCall(photo)).status).toBe(404);
    prisma.bucketItem.findFirst.mockResolvedValueOnce(null);
    expect((await photoCall(photo)).status).toBe(404);
    expect(drive.fetchPhoto).not.toHaveBeenCalled();
  });

  it("streams the photo at the asked size", async () => {
    const { photo, drive } = await load();
    const response = await photoCall(photo, FILE, "?size=full");
    expect(await response.text()).toBe("bytes");
    expect(response.headers.get("Content-Type")).toBe("image/webp");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(drive.fetchPhoto).toHaveBeenLastCalledWith(expect.anything(), "full");
    await photoCall(photo);
    expect(drive.fetchPhoto).toHaveBeenLastCalledWith(expect.anything(), "thumb");
  });

  it("falls back to the file's type and 502s when Drive fails", async () => {
    const { photo, drive } = await load();
    drive.fetchPhoto.mockResolvedValueOnce({
      body: new Response("b").body,
      headers: new Headers(),
    });
    const typeless = await photoCall(photo);
    expect(typeless.headers.get("Content-Type")).toBe("image/jpeg");
    drive.fetchPhoto.mockResolvedValueOnce(null);
    expect((await photoCall(photo)).status).toBe(502);
  });
});
