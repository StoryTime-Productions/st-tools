import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HomeAddressForm } from "@/app/settings/profile/_components/home-address-form";

const actionMocks = vi.hoisted(() => ({
  updateHomeAddressAction: vi.fn(),
  suggestAddressesAction: vi.fn(),
}));
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/app/actions/profile", () => actionMocks);
vi.mock("sonner", () => ({ toast: toastMocks }));

// jsdom has neither, and the suggestion list uses both
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);
Element.prototype.scrollIntoView = vi.fn();

// the list's aria attributes are set a frame after it changes
const nextFrame = () => act(() => vi.advanceTimersByTimeAsync(20));

function submit(value: string) {
  fireEvent.change(screen.getByLabelText("Home address"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Save address" }));
}

describe("HomeAddressForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actionMocks.suggestAddressesAction.mockResolvedValue([]);
  });

  it("saves the address and shows the geocoded match", async () => {
    actionMocks.updateHomeAddressAction.mockResolvedValue({
      success: true,
      address: "290 Bremner Blvd, Toronto",
      located: true,
    });
    render(<HomeAddressForm initialAddress={null} initialLocated={false} />);
    expect(screen.queryByText(/Saved as/)).not.toBeInTheDocument();

    submit("290 bremner");
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Home address saved"));
    expect(actionMocks.updateHomeAddressAction).toHaveBeenCalledWith("290 bremner", undefined);
    // the field already shows what was saved, so it isn't repeated underneath
    expect(screen.queryByText(/Saved as/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Home address")).toHaveValue("290 Bremner Blvd, Toronto");
  });

  it("notes unlocated addresses, reports errors, and clears", async () => {
    render(<HomeAddressForm initialAddress="12 Elm St" initialLocated={false} />);
    expect(screen.getByText(/couldn't locate it on the map/)).toBeInTheDocument();

    actionMocks.updateHomeAddressAction.mockResolvedValueOnce({
      error: "Couldn't find that address. Check it and try again.",
    });
    submit("zzqq");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't find that address. Check it and try again."
    );
    expect(screen.getByLabelText("Home address")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Home address")).toHaveValue("zzqq");

    actionMocks.updateHomeAddressAction.mockResolvedValueOnce({
      success: true,
      address: null,
      located: false,
    });
    submit("");
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Home address cleared"));
    expect(screen.queryByText(/Saved as/)).not.toBeInTheDocument();
  });

  it("suggests matches while typing and saves the picked one with its position", async () => {
    vi.useFakeTimers();
    const address = "12 Elm Street, Toronto ON";
    actionMocks.suggestAddressesAction.mockResolvedValue([{ address, lat: 43.6, lon: -79.4 }]);
    actionMocks.updateHomeAddressAction.mockResolvedValue({
      success: true,
      address,
      located: true,
    });
    render(<HomeAddressForm initialAddress={null} initialLocated={false} />);
    const input = screen.getByRole("combobox", { name: "Home address" });
    await nextFrame();
    expect(input).toHaveAttribute("aria-expanded", "false");

    fireEvent.change(input, { target: { value: "12" } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await nextFrame();
    expect(actionMocks.suggestAddressesAction).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "12 el" } });
    fireEvent.change(input, { target: { value: "12 elm" } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await nextFrame();
    expect(actionMocks.suggestAddressesAction).toHaveBeenCalledTimes(1);
    expect(actionMocks.suggestAddressesAction).toHaveBeenCalledWith("12 elm");
    expect(input).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("option", { name: address }));
    await nextFrame();
    expect(input).toHaveValue(address);
    expect(input).toHaveAttribute("aria-expanded", "false");
    await act(() => vi.advanceTimersByTimeAsync(300));
    await nextFrame();
    expect(actionMocks.suggestAddressesAction).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save address" }));
    });
    expect(actionMocks.updateHomeAddressAction).toHaveBeenCalledWith(address, {
      lat: 43.6,
      lon: -79.4,
    });
    vi.useRealTimers();
  });

  it("closes the suggestions on Escape", async () => {
    vi.useFakeTimers();
    actionMocks.suggestAddressesAction.mockResolvedValue([
      { address: "12 Elm Street, Toronto ON", lat: 43.6, lon: -79.4 },
    ]);
    render(<HomeAddressForm initialAddress={null} initialLocated={false} />);
    const input = screen.getByRole("combobox", { name: "Home address" });
    await nextFrame();

    fireEvent.change(input, { target: { value: "12 elm" } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await nextFrame();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("points at the highlighted suggestion only while the list is open", async () => {
    vi.useFakeTimers();
    actionMocks.suggestAddressesAction.mockResolvedValue([
      { address: "12 Elm Street, Toronto ON", lat: 43.6, lon: -79.4 },
    ]);
    render(<HomeAddressForm initialAddress={null} initialLocated={false} />);
    const input = screen.getByRole("combobox", { name: "Home address" });
    await nextFrame();

    fireEvent.change(input, { target: { value: "12 elm" } });
    await act(() => vi.advanceTimersByTimeAsync(400));
    await nextFrame();
    expect(input).toHaveAttribute("aria-activedescendant", screen.getByRole("option").id);
    // left to the text cursor
    expect(fireEvent.keyDown(input, { key: "Home" })).toBe(true);

    fireEvent.keyDown(input, { key: "Escape" });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(input).not.toHaveAttribute("aria-activedescendant");
    vi.useRealTimers();
  });

  it("says when nothing matches, and keeps the text if saving fails", async () => {
    vi.useFakeTimers();
    actionMocks.updateHomeAddressAction.mockRejectedValue(new Error("offline"));
    render(<HomeAddressForm initialAddress={null} initialLocated={false} />);
    const input = screen.getByRole("combobox", { name: "Home address" });
    await nextFrame();

    fireEvent.change(input, { target: { value: "zzqq" } });
    await act(() => vi.advanceTimersByTimeAsync(400));
    await nextFrame();
    expect(screen.getByRole("status")).toHaveTextContent("No suggestions");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save address" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't save the address. Try again.");
    expect(input).toHaveValue("zzqq");
    vi.useRealTimers();
  });
});
