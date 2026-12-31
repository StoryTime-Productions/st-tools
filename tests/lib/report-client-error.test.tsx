import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import GlobalError from "@/app/global-error";
import { reportClientError } from "@/lib/report-client-error";

afterEach(() => vi.unstubAllGlobals());

describe("reportClientError", () => {
  it("logs and posts the error with the current path", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue({});
    vi.stubGlobal("fetch", fetchMock);
    const error = new Error("boom");
    reportClientError(error);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/errors");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({
      message: "boom",
      route: window.location.pathname,
    });
  });

  it("does not throw when the report itself fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(() => reportClientError(new Error("boom"))).not.toThrow();
    await Promise.resolve();
  });
});

describe("GlobalError", () => {
  it("reports the error and offers a retry", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue({});
    vi.stubGlobal("fetch", fetchMock);
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(<GlobalError error={new Error("root failed")} />, {
      container: document.body.appendChild(document.createElement("div")),
    });

    expect(fetchMock).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalled();
  });
});
