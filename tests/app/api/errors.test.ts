import { beforeEach, describe, expect, it, vi } from "vitest";

async function load() {
  const recordError = vi.fn().mockResolvedValue(undefined);
  vi.doMock("@/lib/error-events", () => ({ recordError }));
  const mod = await import("@/app/api/errors/route");
  return { ...mod, recordError };
}

function post(body: unknown) {
  return new Request("http://localhost/api/errors", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/errors", () => {
  beforeEach(() => vi.resetModules());

  it("records a browser error", async () => {
    const { POST, recordError } = await load();
    const res = await POST(post({ message: "boom", stack: "at x", route: "/boards" }));
    expect(res.status).toBe(200);
    expect(recordError).toHaveBeenCalledWith({
      source: "client",
      message: "boom",
      stack: "at x",
      route: "/boards",
    });
  });

  it("rejects an empty message, oversized fields and bad JSON", async () => {
    const { POST, recordError } = await load();
    expect((await POST(post({ message: "  " }))).status).toBe(400);
    expect((await POST(post({ message: "m", stack: "s".repeat(4001) }))).status).toBe(400);
    expect((await POST(post("not json"))).status).toBe(400);
    expect(recordError).not.toHaveBeenCalled();
  });
});
