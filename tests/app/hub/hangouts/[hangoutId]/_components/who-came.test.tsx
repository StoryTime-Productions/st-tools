import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WhoCameList } from "@/app/hub/hangouts/[hangoutId]/_components/who-came";

const names = (title: string) =>
  within(screen.getByRole("list", { name: title }))
    .getAllByRole("listitem")
    .map((li) => li.lastChild?.textContent);

describe("WhoCameList", () => {
  it("lists StoryTime members and others apart, each with a count", () => {
    render(
      <WhoCameList
        data={{
          members: [{ id: "u1", name: "Maya" }],
          guests: [
            { id: "g1", name: "Theo" },
            { id: "g2", name: "Pat" },
          ],
        }}
      />
    );
    expect(screen.getByRole("heading", { name: "ST · 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Others · 2" })).toBeInTheDocument();
    expect(names("ST")).toEqual(["Maya"]);
    expect(names("Others")).toEqual(["Theo", "Pat"]);
  });

  it("leaves out the guest list when there were none", () => {
    render(<WhoCameList data={{ members: [{ id: "u1", name: "Maya" }], guests: [] }} />);
    expect(screen.queryByRole("heading", { name: /Others/ })).not.toBeInTheDocument();
  });
});
