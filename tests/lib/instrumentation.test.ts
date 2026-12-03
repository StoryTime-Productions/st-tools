import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

async function load() {
  const recordError = vi.fn().mockResolvedValue(undefined);
  vi.doMock("@/lib/error-events", () => ({ recordError }));
  const { onRequestError } = await import("@/instrumentation");
  return { onRequestError, recordError };
}

const request = { path: "/boards", method: "GET", headers: {} };
const context = {
  routerKind: "App Router",
  routePath: "/boards",
  routeType: "render",
  renderSource: "react-server-components",
  revalidateReason: undefined,
} as const;

describe("onRequestError", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  it("records server errors with the method and path", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const { onRequestError, recordError } = await load();
    const error = new Error("boom");
    await onRequestError(error, request, context);
    expect(recordError).toHaveBeenCalledWith({
      source: "server",
      message: "boom",
      stack: error.stack,
      route: "GET /boards",
    });
  });

  it("falls back to the string form when the message is empty", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const { onRequestError, recordError } = await load();
    await onRequestError("plain string", request, context);
    expect(recordError.mock.calls[0][0].message).toBe("plain string");
  });

  it("skips non-node runtimes, where Prisma is unavailable", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    const { onRequestError, recordError } = await load();
    await onRequestError(new Error("boom"), request, context);
    expect(recordError).not.toHaveBeenCalled();
  });
});
