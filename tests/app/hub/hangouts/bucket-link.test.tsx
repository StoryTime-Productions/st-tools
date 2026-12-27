import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { BucketLink } from "@/app/hub/hangouts/[hangoutId]/_components/bucket-link";

describe("BucketLink", () => {
  it("shows nothing without an item", () => {
    const { container } = render(<BucketLink item={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is one link back to the item on the list, and no controls", () => {
    render(<BucketLink item={{ id: "b1", title: "Camping" }} />);

    expect(screen.getByRole("link", { name: "Touching Grass: Camping" })).toHaveAttribute(
      "href",
      "/bucket-list?item=b1"
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
