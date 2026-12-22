import { beforeEach, describe, expect, it, vi } from "vitest";

const caller = { tokenId: "t1", tokenName: "Claude", userId: "u1", user: { id: "u1" } };

class FakeOpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly problems?: unknown[]
  ) {
    super(message);
  }
}

async function load(authorised = true) {
  vi.resetModules();
  const authenticateApi = vi
    .fn()
    .mockResolvedValue(
      authorised ? { caller } : { response: new Response('{"error":"Forbidden"}', { status: 403 }) }
    );
  const runOp = vi.fn().mockResolvedValue({ attendees: 3 });
  const makeCtx = vi.fn().mockReturnValue({ ctx: true });
  vi.doMock("@/lib/api-token", () => ({ authenticateApi }));
  vi.doMock("@/lib/admin-ops", () => ({
    OpError: FakeOpError,
    catalog: () => [{ op: "attendance.set", summary: "x", input: {} }],
    makeCtx,
    runOp,
  }));
  return { authenticateApi, runOp, makeCtx, route: await import("@/app/api/v1/admin/ops/route") };
}

const call = (body: unknown, raw?: string) =>
  new Request("https://tools.test/api/v1/admin/ops", {
    method: "POST",
    headers: { authorization: "Bearer stt_x" },
    body: raw ?? JSON.stringify(body),
  });

describe("/api/v1/admin/ops", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));

  it("needs the admin scope for both the catalog and a call", async () => {
    const mod = await load(false);

    expect((await mod.route.GET(call(null))).status).toBe(403);
    expect((await mod.route.POST(call({ op: "attendance.set" }))).status).toBe(403);
    expect(mod.authenticateApi).toHaveBeenCalledWith(expect.anything(), "hangouts:admin");
    expect(mod.runOp).not.toHaveBeenCalled();
  });

  it("serves the catalog", async () => {
    const mod = await load();

    expect(await (await mod.route.GET(call(null))).json()).toEqual({
      ops: [{ op: "attendance.set", summary: "x", input: {} }],
    });
  });

  it("runs an op as the caller and returns its result", async () => {
    const mod = await load();

    const res = await mod.route.POST(call({ op: "hangout.get", args: { hangoutId: "h" } }));

    expect(await res.json()).toEqual({ ok: true, result: { attendees: 3 } });
    expect(mod.makeCtx).toHaveBeenCalledWith(caller);
    expect(mod.runOp).toHaveBeenCalledWith("hangout.get", { hangoutId: "h" }, { ctx: true });
  });

  it("defaults args to empty, and rejects a body that is not an op call", async () => {
    const mod = await load();

    await mod.route.POST(call({ op: "people.list" }));
    expect(mod.runOp).toHaveBeenCalledWith("people.list", {}, { ctx: true });
    expect((await mod.route.POST(call({ nope: 1 }))).status).toBe(400);
    expect((await mod.route.POST(call(null, "not json"))).status).toBe(400);
  });

  it("passes a refusal through with its status and problems", async () => {
    const mod = await load();
    mod.runOp.mockRejectedValue(new FakeOpError("No member", 422, [{ path: "person" }]));

    const res = await mod.route.POST(call({ op: "attendance.set", args: {} }));

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "No member", problems: [{ path: "person" }] });
  });

  it("hides the details of an unexpected failure", async () => {
    const mod = await load();
    mod.runOp.mockRejectedValue(new Error("connection string postgres://secret"));

    const res = await mod.route.POST(call({ op: "attendance.set", args: {} }));

    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});
