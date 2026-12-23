import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { GoogleDriveIcon } from "@/components/icons/google-drive";

describe("GoogleDriveIcon", () => {
  it("is a decorative six-part logo that takes a size from the caller", () => {
    const { container } = render(<GoogleDriveIcon className="size-4" />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("focusable", "false");
    expect(svg).toHaveClass("size-4");
    expect(svg?.querySelectorAll("path")).toHaveLength(6);
  });
});
