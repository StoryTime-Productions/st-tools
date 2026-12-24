import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  listFolderPhotos: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/get-current-user", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/prisma", () => ({
  prisma: { bucketItem: { findUnique: mocks.findUnique, update: mocks.update } },
}));
vi.mock("@/lib/drive", () => ({ listFolderPhotos: mocks.listFolderPhotos }));
vi.mock("@/lib/event-edit", async () => {
  const { z } = await import("zod");
  return { eventDetailsSchema: z.object({}), commitEventEdit: vi.fn(), memberNamesFor: vi.fn() };
});
vi.mock("@/lib/past-event", () => ({ EVENT_SELECT: {}, EventEditError: Error }));

import { setCardPhotoAction } from "@/app/actions/bucket-list";

const ITEM = "00000000-0000-4000-8000-000000000001";

describe("setCardPhotoAction", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getCurrentUser.mockResolvedValue({ role: "ADMIN" });
    mocks.findUnique.mockResolvedValue({ status: "DONE", driveFolderId: "f1" });
    mocks.listFolderPhotos.mockResolvedValue({ state: "ok", photos: [{ id: "p1", name: "a" }] });
  });

  it("pins a photo from the folder, and unpins it", async () => {
    expect(await setCardPhotoAction(ITEM, "p1")).toEqual({ success: true });
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: ITEM }, data: { coverFileId: "p1" } });
    expect(await setCardPhotoAction(ITEM, null)).toEqual({ success: true });
    expect(mocks.update).toHaveBeenLastCalledWith({
      where: { id: ITEM },
      data: { coverFileId: null },
    });
  });

  it("refuses a member, a photo from elsewhere and an unfinished item", async () => {
    mocks.getCurrentUser.mockResolvedValueOnce({ role: "MEMBER" });
    expect(await setCardPhotoAction(ITEM, "p1")).toHaveProperty("error");
    expect(await setCardPhotoAction(ITEM, "other")).toHaveProperty("error");
    mocks.findUnique.mockResolvedValue({ status: "IN_PLAN", driveFolderId: "f1" });
    expect(await setCardPhotoAction(ITEM, "p1")).toHaveProperty("error");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
