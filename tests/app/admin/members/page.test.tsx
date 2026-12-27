import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { makeUser } from "../../../helpers/fixtures";
import AdminMembersPage from "@/app/admin/members/page";

vi.mock("@/lib/get-current-user", () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findMany: vi.fn(),
    },
    allowedEmail: {
      findMany: vi.fn(async () => []),
    },
  },
}));

const accessListMock = vi.hoisted(() =>
  vi.fn(({ pending }: { pending: { email: string; addedBy: string | null }[] }) => (
    <div data-testid="access-list">{pending.map((e) => `${e.email}:${e.addedBy}`).join(",")}</div>
  ))
);
vi.mock("@/app/admin/members/_components/access-list", () => ({ AccessList: accessListMock }));

vi.mock("@/app/admin/members/_components/directory", () => ({ Directory: () => "directory" }));
vi.mock("@/app/admin/members/_components/activity", () => ({
  Activity: ({ period }: { period: string }) => `activity ${period}`,
}));
vi.mock("@/app/admin/members/_components/view-toggle", () => ({ ViewToggle: () => null }));

const { getCurrentUser } = await import("@/lib/get-current-user");
const { prisma } = await import("@/lib/prisma");
const getCurrentUserMock = vi.mocked(getCurrentUser);
const findManyMock = vi.mocked(prisma.user.findMany);

describe("AdminMembersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const signIn = () => {
    getCurrentUserMock.mockResolvedValueOnce(makeUser({ id: "a1", role: "ADMIN" }));
    findManyMock.mockResolvedValueOnce([
      makeUser({ id: "a1", role: "ADMIN" }),
      makeUser({ id: "m1", email: "bob@example.com" }),
    ]);
  };

  it("counts members and shows the directory with invites by default", async () => {
    signIn();
    render(await AdminMembersPage());
    expect(screen.getByText("2 members, 1 admin")).toBeInTheDocument();
    expect(screen.getByText("directory")).toBeInTheDocument();
    expect(screen.getByTestId("access-list")).toBeInTheDocument();
  });

  it.each([
    [{ view: "activity" }, "activity all"],
    [{ view: "activity", period: "season" }, "activity season"],
  ])("shows activity for %o, without the invite form", async (params, text) => {
    signIn();
    render(await AdminMembersPage({ searchParams: Promise.resolve(params) }));
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByTestId("access-list")).not.toBeInTheDocument();
  });

  it("lists only invites not yet used, naming who added them", async () => {
    findManyMock.mockResolvedValueOnce([
      makeUser({ id: "m1", name: "Bob", email: "Bob@Example.com", role: "ADMIN" }),
    ]);
    vi.mocked(prisma.allowedEmail.findMany).mockResolvedValueOnce([
      { email: "bob@example.com", addedBy: null, createdAt: new Date() },
      { email: "new@example.com", addedBy: "bob@example.com", createdAt: new Date() },
    ]);
    getCurrentUserMock.mockResolvedValueOnce(makeUser({ id: "m1", role: "ADMIN" }));
    render(await AdminMembersPage());
    expect(screen.getByTestId("access-list")).toHaveTextContent(/^new@example.com:Bob$/);
  });

  it("reads nothing about members for someone who is not an admin", async () => {
    getCurrentUserMock.mockResolvedValueOnce(makeUser({ id: "m1", role: "MEMBER" }));
    expect(await AdminMembersPage()).toBeNull();
    expect(findManyMock).not.toHaveBeenCalled();
    expect(prisma.allowedEmail.findMany).not.toHaveBeenCalled();
  });
});
