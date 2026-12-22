import { beforeEach, describe, expect, it, vi } from "vitest";

async function loadPageModule() {
  const getCurrentUser = vi.fn();
  const getBucketList = vi.fn();
  const withPhotoCovers = vi.fn(async (grouped: unknown) => grouped);
  const getItemTimeline = vi.fn().mockResolvedValue([]);
  vi.doMock("@/lib/get-current-user", () => ({ getCurrentUser }));
  vi.doMock("@/lib/bucket-list", () => ({ getBucketList, withPhotoCovers }));
  vi.doMock("@/lib/hangout-timeline", () => ({ getItemTimeline }));
  vi.doMock("@/app/bucket-list/_components/bucket-list-view", () => ({
    BucketListView: () => null,
  }));

  const pageModule = await import("@/app/bucket-list/page");
  const { BucketListView } = await import("@/app/bucket-list/_components/bucket-list-view");
  return { ...pageModule, getCurrentUser, getBucketList, getItemTimeline, BucketListView };
}

describe("BucketListPage", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("renders nothing when signed out (the layout redirects)", async () => {
    const { default: BucketListPage, getCurrentUser, getBucketList } = await loadPageModule();
    getCurrentUser.mockResolvedValueOnce(null);

    expect(await BucketListPage({ searchParams: Promise.resolve({}) })).toBeNull();
    expect(getBucketList).not.toHaveBeenCalled();
  });

  it("passes the grouped list and the viewer to the view", async () => {
    const {
      default: BucketListPage,
      getCurrentUser,
      getBucketList,
      BucketListView,
    } = await loadPageModule();
    const grouped = { TODO: [], IN_PLAN: [], DONE: [] };
    getCurrentUser.mockResolvedValueOnce({ id: "u1", role: "ADMIN", email: "a@b.c" });
    getBucketList.mockResolvedValueOnce(grouped);

    const element = await BucketListPage({ searchParams: Promise.resolve({}) });

    expect(element?.type).toBe(BucketListView);
    expect(element?.props).toEqual({
      grouped,
      viewer: { id: "u1", role: "ADMIN" },
      modal: null,
      missingItem: false,
    });
  });

  it("opens the item named by ?item= with its timeline", async () => {
    const {
      default: BucketListPage,
      getCurrentUser,
      getBucketList,
      getItemTimeline,
    } = await loadPageModule();
    const done = { id: "i1", title: "Camping" };
    const grouped = { TODO: [], IN_PLAN: [], DONE: [done] };
    const timeline = [{ id: "e1" }];
    getCurrentUser.mockResolvedValue({ id: "u1", role: "MEMBER", email: "a@b.c" });
    getBucketList.mockResolvedValue(grouped);
    getItemTimeline.mockResolvedValue(timeline);

    const element = await BucketListPage({ searchParams: Promise.resolve({ item: "i1" }) });
    expect(getItemTimeline).toHaveBeenCalledWith("i1");
    expect(element?.props.modal).toEqual({ item: done, timeline });

    const unknown = await BucketListPage({ searchParams: Promise.resolve({ item: "nope" }) });
    expect(unknown?.props.modal).toBeNull();
    expect(unknown?.props.missingItem).toBe(true);
    expect(element?.props.missingItem).toBe(false);
  });
});
