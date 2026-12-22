import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RouteStrip } from "@/components/transit/line-badge";

describe("RouteStrip", () => {
  it("shows the rides in order with words for screen readers, and drops the walks", () => {
    const { container } = render(
      <RouteStrip
        legs={[
          { mode: "WALK" },
          { mode: "SUBWAY", agency: "STM", line: "2" },
          { mode: "BUS", agency: "STM", line: "160" },
          { mode: "WALK" },
        ]}
      />
    );
    expect(screen.getByText("Orange line")).toBeInTheDocument();
    expect(screen.getByText("Bus 160")).toBeInTheDocument();
    expect(screen.queryByText("Walk")).not.toBeInTheDocument();
    expect(container.textContent?.indexOf("Orange line")).toBeLessThan(
      container.textContent?.indexOf("Bus 160") ?? 0
    );
  });

  it("shows an Uber and a walk-only trip", () => {
    const { rerender } = render(
      <RouteStrip legs={[{ mode: "CAR", agency: "Uber", line: "Uber" }]} />
    );
    expect(screen.getByText("Uber", { selector: "[aria-hidden]" })).toBeInTheDocument();
    rerender(<RouteStrip legs={[{ mode: "WALK" }]} />);
    expect(screen.getByText("Walk")).toBeInTheDocument();
  });
});
