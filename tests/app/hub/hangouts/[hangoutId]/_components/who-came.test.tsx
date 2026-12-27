import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WhoCameList } from "@/app/hub/hangouts/[hangoutId]/_components/who-came";

const names = (title: string) =>
  within(screen.getByRole("list", { name: title }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

describe("WhoCameList", () => {
  it("lists core members and guests apart, each with a count", () => {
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
    expect(screen.getByRole("heading", { name: "Core members · 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Guests · 2" })).toBeInTheDocument();
    expect(names("Core members")).toEqual(["Maya"]);
    expect(names("Guests")).toEqual(["Theo", "Pat"]);
  });

  it("leaves out the guest list when there were none", () => {
    render(<WhoCameList data={{ members: [{ id: "u1", name: "Maya" }], guests: [] }} />);
    expect(screen.queryByRole("heading", { name: /Guests/ })).not.toBeInTheDocument();
  });
});
