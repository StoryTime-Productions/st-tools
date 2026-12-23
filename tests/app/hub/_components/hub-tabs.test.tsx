import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { HubTabs } from "@/app/hub/_components/hub-tabs";

describe("HubTabs", () => {
  it("offers Overview and Calendar, marks the active one, and no longer has an Ideas tab", () => {
    render(<HubTabs active="/hub/calendar" />);
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/hub");
    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: "Ideas" })).not.toBeInTheDocument();
  });
});
