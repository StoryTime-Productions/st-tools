import { beforeEach, describe, expect, it, vi } from "vitest";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ITEM = "33333333-3333-4333-8333-333333333333";
const NOT_ALLOWED =
  "Only the person who suggested it or an admin can change this item; once it is done, only an admin.";
const HANGOUT_ADMIN_ONLY =
  "Only an admin can delete an item that has a hangout, because the hangout is deleted with it.";

async function load(user: unknown = { id: ME, role: "MEMBER" }) {
  vi.resetModules();
  const revalidatePath = vi.fn();
  const getCurrentUser = vi.fn().mockResolvedValue(user);
  const tx = {
    tag: { createMany: vi.fn().mockResolvedValue({}) },
    bucketItem: {
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    bucketItem: {
      findUnique: vi.fn().mockResolvedValue({
        suggestedById: ME,
        status: "TODO",
        hangouts: [],
        _count: { hangouts: 0 },
      }),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    tag: { findMany: vi.fn().mockResolvedValue([]) },
    hangout: {
      findUnique: vi.fn().mockResolvedValue({ status: "SCHEDULED", bucketItem: null }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    $transaction: vi.fn(async (arg: ((t: typeof tx) => Promise<void>) | Promise<unknown>[]) =>
      Array.isArray(arg) ? Promise.all(arg) : arg(tx)
    ),
  };
  vi.doMock("next/cache", () => ({ revalidatePath }));
  vi.doMock("@/lib/get-current-user", () => ({ getCurrentUser }));
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  return { ...(await import("@/app/actions/bucket-list")), prisma, tx, revalidatePath };
}

describe("saveBucketItemAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("needs a signed-in user", async () => {
    const { saveBucketItemAction } = await load(null);
    expect(await saveBucketItemAction({ title: "x" })).toEqual({
      error: "Sign in to use the bucket list.",
    });
  });

  it("reports the first schema problem", async () => {
    const { saveBucketItemAction } = await load();
    expect(await saveBucketItemAction({ title: "x", tags: Array(13).fill("a") })).toEqual({
      error: "Use 12 tags or fewer",
    });
    expect(await saveBucketItemAction({ id: "nope", title: "x" })).toMatchObject({
      error: expect.any(String),
    });
  });

  it("passes the field rules through", async () => {
    const { saveBucketItemAction } = await load();
    expect(await saveBucketItemAction({ title: "  " })).toEqual({ error: "Give it a title." });
    expect(await saveBucketItemAction({ title: "x", seasonYear: 2027 })).toEqual({
      error: "Pick a season to go with the year.",
    });
  });

  it("lets any member add an item, suggested by them, linked to existing tags", async () => {
    const { saveBucketItemAction, prisma, tx, revalidatePath } = await load();
    prisma.tag.findMany.mockResolvedValue([{ name: "outdoors" }]);
    expect(
      await saveBucketItemAction({
        title: " Camping ",
        notes: "tent",
        season: "SUMMER",
        seasonYear: 2027,
        tags: ["outdoors", "outdoors"],
      })
    ).toEqual({ success: true });
    expect(tx.tag.createMany).not.toHaveBeenCalled();
    expect(tx.bucketItem.create).toHaveBeenCalledWith({
      data: {
        title: "Camping",
        notes: "tent",
        season: "SUMMER",
        seasonYear: 2027,
        suggestedById: ME,
        tags: { connect: [{ name: "outdoors" }] },
      },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/bucket-list");
  });

  it("lets any member type new tags, creating only the ones that do not exist yet", async () => {
    const { saveBucketItemAction, prisma, tx } = await load();
    prisma.tag.findMany.mockResolvedValue([{ name: "outdoors" }]);
    expect(
      await saveBucketItemAction({ title: "x", tags: ["brand-new", "outdoors", "other"] })
    ).toEqual({ success: true });
    expect(tx.tag.createMany).toHaveBeenCalledWith({
      data: [{ name: "brand-new" }, { name: "other" }],
      skipDuplicates: true,
    });
    expect(tx.bucketItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tags: { connect: [{ name: "brand-new" }, { name: "outdoors" }, { name: "other" }] },
      }),
    });
  });

  it("lets the suggester edit and replaces the tag set", async () => {
    const { saveBucketItemAction, tx } = await load();
    expect(await saveBucketItemAction({ id: ITEM, title: "Renamed" })).toEqual({ success: true });
    expect(tx.bucketItem.update).toHaveBeenCalledWith({
      where: { id: ITEM },
      data: {
        title: "Renamed",
        notes: null,
        season: null,
        seasonYear: null,
        tags: { set: [] },
      },
    });
    expect(tx.bucketItem.create).not.toHaveBeenCalled();
  });

  it("leaves a Done item's season and year to the app, whatever is sent", async () => {
    const { saveBucketItemAction, prisma, tx } = await load({ id: OTHER, role: "ADMIN" });
    prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "DONE",
      hangouts: [],
    });
    expect(
      await saveBucketItemAction({
        id: ITEM,
        title: "Renamed",
        season: "WINTER",
        seasonYear: 2030,
        // a folder in the input is ignored too: the app owns it
        ...({ driveFolder: "https://drive.google.com/drive/folders/abc" } as object),
      })
    ).toEqual({ success: true });
    expect(tx.bucketItem.update).toHaveBeenCalledWith({
      where: { id: ITEM },
      data: { title: "Renamed", notes: null, tags: { set: [] } },
    });
  });

  it("lets an admin edit someone else's item", async () => {
    const { saveBucketItemAction, prisma, tx } = await load({ id: OTHER, role: "ADMIN" });
    prisma.bucketItem.findUnique.mockResolvedValue({ suggestedById: ME, hangouts: [] });
    expect(await saveBucketItemAction({ id: ITEM, title: "Renamed" })).toEqual({ success: true });
    expect(tx.bucketItem.update).toHaveBeenCalled();
  });

  it("refuses another member's edit", async () => {
    const { saveBucketItemAction, prisma, tx } = await load({ id: OTHER, role: "MEMBER" });
    prisma.bucketItem.findUnique.mockResolvedValue({ suggestedById: ME, hangouts: [] });
    expect(await saveBucketItemAction({ id: ITEM, title: "Renamed" })).toEqual({
      error: NOT_ALLOWED,
    });
    expect(tx.bucketItem.update).not.toHaveBeenCalled();
  });

  it("leaves a Done item's details to the admins, even for the suggester", async () => {
    const suggester = await load();
    suggester.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "DONE",
      hangouts: [],
    });
    expect(await suggester.saveBucketItemAction({ id: ITEM, title: "Renamed" })).toEqual({
      error: NOT_ALLOWED,
    });
    expect(suggester.tx.bucketItem.update).not.toHaveBeenCalled();

    const admin = await load({ id: OTHER, role: "ADMIN" });
    admin.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "DONE",
      hangouts: [],
    });
    expect(await admin.saveBucketItemAction({ id: ITEM, title: "Renamed" })).toEqual({
      success: true,
    });
  });

  it("leaves an item with a hangout to the admins, even for the suggester", async () => {
    const { saveBucketItemAction, prisma, tx } = await load();
    prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "IN_PLAN",
      hangouts: [{ id: "h1" }],
    });
    expect(await saveBucketItemAction({ id: ITEM, title: "Renamed" })).toEqual({
      error: "Only an admin can edit an item that has a hangout.",
    });
    expect(tx.bucketItem.update).not.toHaveBeenCalled();
  });

  it("changes when it ran and who came only on a finished event", async () => {
    const { saveBucketItemAction, prisma } = await load({ id: OTHER, role: "ADMIN" });
    prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "IN_PLAN",
      hangouts: [{ id: "h1" }],
    });
    expect(
      await saveBucketItemAction({ id: ITEM, title: "Trip", event: { startTime: "21:25" } })
    ).toEqual({ error: "Only a finished event can change when it ran or who came." });
  });

  it("has no place, time or people to edit before there is a hangout", async () => {
    const { saveBucketItemAction, prisma } = await load({ id: OTHER, role: "ADMIN" });
    prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "TODO",
      hangouts: [],
    });
    expect(await saveBucketItemAction({ id: ITEM, title: "Trip", place: "Cabin" })).toEqual({
      error: "This item has no hangout yet, so it has no place, time or people to edit.",
    });
  });

  it("reports an item that is gone", async () => {
    const { saveBucketItemAction, prisma } = await load();
    prisma.bucketItem.findUnique.mockResolvedValue(null);
    expect(await saveBucketItemAction({ id: ITEM, title: "x" })).toEqual({
      error: "That item no longer exists.",
    });
  });
});

describe("deleteBucketItemAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("needs a signed-in user and a real id", async () => {
    expect(await (await load(null)).deleteBucketItemAction(ITEM)).toEqual({
      error: "Sign in to use the bucket list.",
    });
    expect(await (await load()).deleteBucketItemAction("nope")).toEqual({
      error: "That item no longer exists.",
    });
  });

  it("lets the suggester delete", async () => {
    const { deleteBucketItemAction, prisma, revalidatePath } = await load();
    expect(await deleteBucketItemAction(ITEM)).toEqual({ success: true });
    expect(prisma.bucketItem.delete).toHaveBeenCalledWith({ where: { id: ITEM } });
    expect(revalidatePath).toHaveBeenCalledWith("/bucket-list");
    expect(revalidatePath).toHaveBeenCalledWith("/hub");
    expect(revalidatePath).toHaveBeenCalledWith("/hub/calendar");
  });

  it("deletes the item's hangouts with it, so it is gone from the Hub too", async () => {
    const admin = await load({ id: OTHER, role: "ADMIN" });
    admin.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "DONE",
      _count: { hangouts: 1 },
    });
    expect(await admin.deleteBucketItemAction(ITEM)).toEqual({ success: true });
    expect(admin.prisma.hangout.deleteMany).toHaveBeenCalledWith({ where: { bucketItemId: ITEM } });
    expect(admin.prisma.bucketItem.delete).toHaveBeenCalledWith({ where: { id: ITEM } });
  });

  it("keeps a member from deleting an item that has a hangout", async () => {
    const suggester = await load();
    suggester.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "IN_PLAN",
      _count: { hangouts: 1 },
    });
    expect(await suggester.deleteBucketItemAction(ITEM)).toEqual({ error: HANGOUT_ADMIN_ONLY });
    expect(suggester.prisma.hangout.deleteMany).not.toHaveBeenCalled();
    expect(suggester.prisma.bucketItem.delete).not.toHaveBeenCalled();
  });

  it("leaves a Done item to the admins, even for the suggester", async () => {
    const suggester = await load();
    suggester.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "DONE",
      _count: { hangouts: 0 },
    });
    expect(await suggester.deleteBucketItemAction(ITEM)).toEqual({ error: NOT_ALLOWED });
    expect(suggester.prisma.bucketItem.delete).not.toHaveBeenCalled();

    const admin = await load({ id: OTHER, role: "ADMIN" });
    admin.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      status: "DONE",
      _count: { hangouts: 0 },
    });
    expect(await admin.deleteBucketItemAction(ITEM)).toEqual({ success: true });
  });

  it("lets an admin delete, refuses another member, reports a missing item", async () => {
    const admin = await load({ id: OTHER, role: "ADMIN" });
    admin.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      _count: { hangouts: 0 },
    });
    expect(await admin.deleteBucketItemAction(ITEM)).toEqual({ success: true });

    const member = await load({ id: OTHER, role: "MEMBER" });
    member.prisma.bucketItem.findUnique.mockResolvedValue({
      suggestedById: ME,
      _count: { hangouts: 0 },
    });
    expect(await member.deleteBucketItemAction(ITEM)).toEqual({
      error: NOT_ALLOWED,
    });
    expect(member.prisma.bucketItem.delete).not.toHaveBeenCalled();

    const gone = await load();
    gone.prisma.bucketItem.findUnique.mockResolvedValue(null);
    expect(await gone.deleteBucketItemAction(ITEM)).toEqual({
      error: "That item no longer exists.",
    });
  });
});
