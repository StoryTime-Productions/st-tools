import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { makeUser } from "../../../helpers/fixtures";
import AdminMembersPage from "@/app/admin/members/page";

const roleSelectMock = vi.hoisted(() =>
  vi.fn(({ userId, currentRole }: { userId: string; currentRole: string }) => (
    <div data-testid={`role-select-${userId}`}>{currentRole}</div>
  ))
);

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
  vi.fn(({ entries }: { entries: { email: string; joined: boolean }[] }) => (
    <div data-testid="access-list">{entries.map((e) => `${e.email}:${e.joined}`).join(",")}</div>
  ))
);
vi.mock("@/app/admin/members/_components/access-list", () => ({ AccessList: accessListMock }));

vi.mock("@/app/admin/members/_components/edit-member", () => ({ EditMember: () => null }));
vi.mock("@/app/admin/members/_components/role-select", () => ({
  RoleSelect: roleSelectMock,
}));

const { getCurrentUser } = await import("@/lib/get-current-user");
const { prisma } = await import("@/lib/prisma");
const getCurrentUserMock = vi.mocked(getCurrentUser);
const findManyMock = vi.mocked(prisma.user.findMany);

describe("AdminMembersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders member summary cards and admin badge", async () => {
    findManyMock.mockResolvedValueOnce([
      makeUser({
        id: "admin-1",
        name: "Alice Admin",
        email: "alice@example.com",
        role: "ADMIN",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      }),
      makeUser({
        id: "member-1",
        name: "Bob Member",
        email: "bob@example.com",
        role: "MEMBER",
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
        updatedAt: new Date("2026-01-02T00:00:00.000Z"),
      }),
      makeUser({
        id: "member-2",
        name: "Cara Member",
        email: "cara@example.com",
        role: "MEMBER",
        createdAt: new Date("2026-01-03T00:00:00.000Z"),
        updatedAt: new Date("2026-01-03T00:00:00.000Z"),
      }),
    ]);
    getCurrentUserMock.mockResolvedValueOnce(
      makeUser({
        id: "admin-1",
        name: "Alice Admin",
        role: "ADMIN",
        email: "alice@example.com",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      })
    );

    const output = await AdminMembersPage();
    render(output);

    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.getByText("Admins")).toBeInTheDocument();
    expect(screen.getAllByText("Members").length).toBeGreaterThan(0);
    // one compact summary: total 3, administrators 1, members 2
    expect(screen.getByText("Total").nextElementSibling).toHaveTextContent("3");
    expect(screen.getByText("Admins").nextElementSibling).toHaveTextContent("1");

    expect(findManyMock).toHaveBeenCalledWith({
      orderBy: { createdAt: "asc" },
    });
  });

  it("renders the members table rows and passes role props", async () => {
    findManyMock.mockResolvedValueOnce([
      makeUser({
        id: "admin-1",
        name: "Alice Admin",
        email: "alice@example.com",
        role: "ADMIN",
        createdAt: new Date("2026-02-01T00:00:00.000Z"),
        updatedAt: new Date("2026-02-01T00:00:00.000Z"),
      }),
      makeUser({
        id: "member-1",
        name: "Bob Member",
        email: "bob@example.com",
        role: "MEMBER",
        createdAt: new Date("2026-02-02T00:00:00.000Z"),
        updatedAt: new Date("2026-02-02T00:00:00.000Z"),
      }),
    ]);
    getCurrentUserMock.mockResolvedValueOnce(
      makeUser({
        id: "admin-1",
        name: "Alice Admin",
        role: "ADMIN",
        email: "alice@example.com",
        createdAt: new Date("2026-02-01T00:00:00.000Z"),
        updatedAt: new Date("2026-02-01T00:00:00.000Z"),
      })
    );

    const output = await AdminMembersPage();
    render(output);

    expect(screen.getByText("Alice Admin")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByText("Bob Member")).toBeInTheDocument();
    expect(screen.getByText("bob@example.com")).toBeInTheDocument();

    expect(screen.getByTestId("role-select-admin-1")).toHaveTextContent("ADMIN");
    expect(screen.getByTestId("role-select-member-1")).toHaveTextContent("MEMBER");

    expect(roleSelectMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-1",
        label: "Alice Admin",
        currentRole: "ADMIN",
        currentUserId: "admin-1",
      }),
      undefined
    );
    expect(roleSelectMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "member-1", label: "Bob Member" }),
      undefined
    );

    // the signed-in admin is marked, and the avatar column has a hidden header for screen readers
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getByText("Avatar")).toHaveClass("sr-only");
  });

  it("uses email initial fallback when member name is missing", async () => {
    findManyMock.mockResolvedValueOnce([
      makeUser({
        id: "admin-1",
        name: "Alice Admin",
        email: "alice@example.com",
        role: "ADMIN",
        createdAt: new Date("2026-03-01T00:00:00.000Z"),
        updatedAt: new Date("2026-03-01T00:00:00.000Z"),
      }),
      makeUser({
        id: "member-no-name",
        name: null,
        email: "zeta@example.com",
        role: "MEMBER",
        createdAt: new Date("2026-03-02T00:00:00.000Z"),
        updatedAt: new Date("2026-03-02T00:00:00.000Z"),
      }),
    ]);
    getCurrentUserMock.mockResolvedValueOnce(
      makeUser({
        id: "admin-1",
        name: "Alice Admin",
        role: "ADMIN",
        email: "alice@example.com",
        createdAt: new Date("2026-03-01T00:00:00.000Z"),
        updatedAt: new Date("2026-03-01T00:00:00.000Z"),
      })
    );

    const output = await AdminMembersPage();
    render(output);

    expect(screen.getByText("zeta@example.com")).toBeInTheDocument();
    expect(screen.getByText("Z")).toBeInTheDocument();
  });

  it("passes the allowlist to the access card and marks who has already joined", async () => {
    findManyMock.mockResolvedValueOnce([
      makeUser({ id: "m1", name: "Bob", email: "Bob@Example.com", role: "MEMBER" }),
    ]);
    vi.mocked(prisma.allowedEmail.findMany).mockResolvedValueOnce([
      { email: "bob@example.com", addedBy: null, createdAt: new Date() },
      { email: "new@example.com", addedBy: "admin", createdAt: new Date() },
    ]);
    getCurrentUserMock.mockResolvedValueOnce(makeUser({ id: "m1", role: "MEMBER" }));
    render(await AdminMembersPage());
    expect(screen.getByText("Who can sign up")).toBeInTheDocument();
    expect(screen.getByTestId("access-list")).toHaveTextContent(
      "bob@example.com:true,new@example.com:false"
    );
  });
});
