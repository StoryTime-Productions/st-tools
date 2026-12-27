import { beforeEach, describe, expect, it, vi } from "vitest";

async function loadPageModule() {
  const getCurrentUser = vi.fn();
  const getBucketList = vi.fn();
  const withPhotoCovers = vi.fn(async (grouped: unknown) => grouped);
  const getItemTimeline = vi.fn().mockResolvedValue([]);
  const getMemberOptions = vi.fn().mockResolvedValue([{ id: "m1", name: "Ann" }]);
  vi.doMock("@/lib/hangouts", () => ({ getMemberOptions }));
  vi.doMock("@/lib/get-current-user", () => ({ getCurrentUser }));
  vi.doMock("@/lib/bucket-list", () => ({ getBucketList, withPhotoCovers }));
  const getCancelledHangouts = vi.fn().mockResolvedValue([]);
  vi.doMock("@/lib/hangout-timeline", () => ({ getItemTimeline, getCancelledHangouts }));
  vi.doMock("@/app/bucket-list/_components/bucket-list-view", () => ({
    BucketListView: () => null,
  }));

  const pageModule = await import("@/app/bucket-list/page");
  const { BucketListView } = await import("@/app/bucket-list/_components/bucket-list-view");
  return {
    ...pageModule,
    getCurrentUser,
    getBucketList,
    getItemTimeline,
    getMemberOptions,
    BucketListView,
  };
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
      members: [{ id: "m1", name: "Ann" }],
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
    expect(element?.props.modal).toEqual({ item: done, timeline, cancelled: [] });

    const unknown = await BucketListPage({ searchParams: Promise.resolve({ item: "nope" }) });
    expect(unknown?.props.modal).toBeNull();
    expect(unknown?.props.missingItem).toBe(true);
    expect(element?.props.missingItem).toBe(false);
  });

  it("loads the member list only for an admin", async () => {
    const {
      default: BucketListPage,
      getCurrentUser,
      getBucketList,
      getMemberOptions,
    } = await loadPageModule();
    getBucketList.mockResolvedValue({ TODO: [], IN_PLAN: [], DONE: [] });

    getCurrentUser.mockResolvedValue({ id: "u1", role: "ADMIN", email: "a@b.c" });
    expect((await BucketListPage({ searchParams: Promise.resolve({}) }))?.props.members).toEqual([
      { id: "m1", name: "Ann" },
    ]);

    getMemberOptions.mockClear();
    getCurrentUser.mockResolvedValue({ id: "u2", role: "MEMBER", email: "m@b.c" });
    expect((await BucketListPage({ searchParams: Promise.resolve({}) }))?.props.members).toBeNull();
    expect(getMemberOptions).not.toHaveBeenCalled();
  });
});
