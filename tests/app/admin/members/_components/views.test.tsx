import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { makeUser } from "../../../../helpers/fixtures";
import { Activity } from "@/app/admin/members/_components/activity";
import { Directory } from "@/app/admin/members/_components/directory";
import { PeriodToggle } from "@/app/admin/members/_components/period-toggle";
import { ViewToggle } from "@/app/admin/members/_components/view-toggle";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/app/admin/members/_components/edit-member", () => ({ EditMember: () => null }));
vi.mock("@/app/admin/members/_components/role-select", () => ({ RoleSelect: () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    discordBirthday: { findMany: vi.fn(async () => [{ discordId: "1", month: 8, day: 7 }]) },
  },
}));
vi.mock("@/lib/discord-members", () => ({
  getDiscordMembers: vi.fn(
    async () =>
      new Map<string, unknown>([
        ["1", { name: "Ace", username: "ace", avatarUrl: "a.png", role: "Crew" }],
        ["2", "absent"],
        ["4", { name: "Dee", username: "dee", avatarUrl: "d.png", role: null }],
      ])
  ),
}));
vi.mock("@/lib/member-stats", () => ({
  getMemberStats: vi.fn(async () => ({
    total: 4,
    byUser: new Map([
      ["u1", { attended: [], drove: 0, suggested: [], projects: [] }],
      [
        "u2",
        {
          attended: [{ id: "h", title: "Picnic", day: "2026-05-02", drove: true }],
          drove: 1,
          suggested: [],
          projects: ["Site"],
        },
      ],
    ]),
  })),
}));

beforeEach(() => vi.clearAllMocks());

describe("Directory", () => {
  it("shows each account, its Discord side, birthday and address", async () => {
    const users = [
      makeUser({ id: "u1", name: "Uma", discordId: "1", homeAddress: "1 Main St" }),
      makeUser({ id: "u2", name: "Vic", discordId: "2" }),
      makeUser({ id: "u3", name: "Wes", discordId: "3" }),
      makeUser({ id: "u4", name: "Xia", discordId: "4" }),
      makeUser({ id: "u5", name: null, discordId: null }),
    ];
    render(await Directory({ users, currentUserId: "u1" }));
    const rows = within(screen.getByRole("list", { name: "Members" })).getAllByRole("listitem");
    const first = rows.find((row) => row.textContent?.includes("Uma"))!;
    for (const text of ["You", "@ace", "Crew", "August 7", "1 Main St"])
      expect(first).toHaveTextContent(text);
    expect(screen.getByText("Discord connected, not in the server")).toBeInTheDocument();
    expect(screen.getByText(/details couldn.t load/)).toBeInTheDocument();
    expect(screen.getByText("No server roles")).toBeInTheDocument();
    expect(screen.getByText("Discord not connected")).toBeInTheDocument();
    expect(screen.getByText("No name")).toBeInTheDocument();
  });
});

describe("Activity", () => {
  const users = [makeUser({ id: "u1", name: "Amy" }), makeUser({ id: "u2", name: "Zed" })];

  it("sorts by attendance and shows each metric", async () => {
    render(await Activity({ users, period: "all" }));
    const [, first, second] = screen.getAllByRole("row");
    expect(first).toHaveTextContent("Zed");
    expect(first).toHaveTextContent("1 of 4");
    expect(first).toHaveTextContent("25%");
    expect(first).toHaveTextContent("May 2, 2026");
    expect(second).toHaveTextContent("None yet");
    expect(screen.getByText("4 past hangouts, all time")).toBeInTheDocument();
  });
});

describe("toggles", () => {
  it("keeps the view and period in the address", () => {
    render(
      <>
        <ViewToggle value="directory" />
        <PeriodToggle value="all" />
      </>
    );
    fireEvent.click(screen.getByRole("button", { name: "Activity" }));
    expect(replace).toHaveBeenLastCalledWith("/admin/members?view=activity", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Directory" }));
    expect(replace).toHaveBeenLastCalledWith("/admin/members", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "This season" }));
    expect(replace).toHaveBeenLastCalledWith("/admin/members?view=activity&period=season", {
      scroll: false,
    });
  });
});
