import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PastRides } from "@/app/hub/hangouts/[hangoutId]/_components/past-rides";

const correct = vi.hoisted(() => vi.fn());
vi.mock("@/components/address-field", async () => import("../../../helpers/plain-address-field"));
vi.mock("@/app/actions/correct-rides", () => ({ correctRideAction: correct }));
vi.mock("@/app/actions/carpools", () => ({}));
vi.mock("@/app/actions/hangout-transit", () => ({}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const people = [
  { userId: "u1", name: "Alex", homeAddress: "1 Main St" },
  { userId: "u2", name: "Sam", homeAddress: null },
];

beforeEach(() => correct.mockResolvedValue({ success: true }));

describe("PastRides", () => {
  it("adds a car for the person picked", async () => {
    render(<PastRides hangoutId="h1" cars={[]} people={people} />);
    fireEvent.change(screen.getByLabelText("Adding a car or transit for"), {
      target: { value: "u2" },
    });
    expect(screen.getByText("Add Sam's car")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Their start address"), {
      target: { value: "2 Elm St" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add car" }));
    await waitFor(() =>
      expect(correct).toHaveBeenCalledWith("h1", {
        do: "offerCar",
        userId: "u2",
        seats: 4,
        address: "2 Elm St",
      })
    );
  });

  it("asks for who came when there is nobody", () => {
    render(<PastRides hangoutId="h1" cars={[]} people={[]} />);
    expect(screen.getByText("Add who came first, then their rides.")).toBeInTheDocument();
  });
});
