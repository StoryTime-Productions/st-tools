import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/get-current-user", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mocks.findUnique, update: mocks.update } },
}));

import { updateMemberAction } from "@/app/actions/admin";

const values = {
  userId: "00000000-0000-4000-8000-000000000002",
  name: " Sam Member ",
  homeAddress: "1 Main St",
  discordId: "",
};

describe("updateMemberAction", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getCurrentUser.mockResolvedValue({ role: "ADMIN" });
    mocks.findUnique.mockResolvedValue({ homeAddress: "1 Main St" });
  });

  it("refuses anyone who is not an admin", async () => {
    mocks.getCurrentUser.mockResolvedValue({ role: "MEMBER" });
    expect(await updateMemberAction(values)).toEqual({ error: "Forbidden: Admin access required" });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("saves the details and leaves an unchanged address's position alone", async () => {
    expect(await updateMemberAction(values)).toEqual({ success: true });
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: values.userId },
      data: { name: "Sam Member", discordId: null },
    });
  });

  it("stores the position of a picked address", async () => {
    await updateMemberAction({
      ...values,
      homeAddress: "2 Oak Ave",
      position: { lat: 45, lon: -73 },
    });
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ homeAddress: "2 Oak Ave", homeLat: 45, homeLon: -73 }),
      })
    );
  });

  it("refuses a new address that was only typed", async () => {
    expect(await updateMemberAction({ ...values, homeAddress: "2 oak" })).toEqual({
      error: "Pick an address from the suggestions.",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("rejects a malformed Discord ID and reports one already taken", async () => {
    expect(await updateMemberAction({ ...values, discordId: "abc" })).toEqual({
      error: "A Discord ID is 17 to 20 digits",
    });
    mocks.update.mockRejectedValue({ code: "P2002" });
    expect(await updateMemberAction({ ...values, discordId: "1".repeat(18) })).toEqual({
      error: "Another member already has that Discord ID.",
    });
  });
});
