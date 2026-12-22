import { beforeEach, describe, expect, it, vi } from "vitest";

const caller = { tokenId: "t1", tokenName: "Claude", userId: "u1" };
const ID = "5f0c1c7e-3b1d-4d2e-9a53-1d3f6a7b8c9d";

const body = {
  title: "Bowling night",
  startSlot: "2026-12-12T19:00",
  stops: [{ title: "Pins & Co", durationMinutes: 120 }],
};

async function load(authorised = true) {
  vi.resetModules();
  vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
  const denied = new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  const authenticateApi = vi.fn().mockResolvedValue(authorised ? { caller } : { response: denied });
  const past = {
    createPastHangout: vi.fn().mockResolvedValue({ ok: true, id: ID, created: true }),
    replacePastHangout: vi.fn().mockResolvedValue({ ok: true, id: ID, created: false }),
    deletePastHangout: vi.fn().mockResolvedValue(true),
    listPastHangouts: vi.fn().mockResolvedValue([{ id: ID }]),
  };
  const prisma = {
    user: { findMany: vi.fn().mockResolvedValue([{ name: "Sam Member" }, { name: null }]) },
  };
  vi.doMock("@/lib/api-token", () => ({ authenticateApi }));
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  vi.doMock("@/lib/hangout-discord", () => ({ siteUrl: async () => "https://tools.test" }));
  vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
  const actual = await vi.importActual<typeof import("@/lib/past-hangouts")>("@/lib/past-hangouts");
  vi.doMock("@/lib/past-hangouts", () => ({ ...actual, ...past }));
  return {
    authenticateApi,
    past,
    prisma,
    list: await import("@/app/api/v1/hangouts/route"),
    one: await import("@/app/api/v1/hangouts/[id]/route"),
    people: await import("@/app/api/v1/people/route"),
  };
}

const post = (json: unknown, method = "POST", raw?: string) =>
  new Request("https://tools.test/api/v1/hangouts", {
    method,
    headers: { authorization: "Bearer stt_x" },
    body: raw ?? JSON.stringify(json),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("/api/v1", () => {
  beforeEach(() => vi.useFakeTimers());

  it("every route answers the auth failure before doing anything", async () => {
    const mod = await load(false);

    expect((await mod.list.GET(post(null))).status).toBe(401);
    expect((await mod.list.POST(post(body))).status).toBe(401);
    expect((await mod.one.PUT(post(body, "PUT"), ctx(ID))).status).toBe(401);
    expect((await mod.one.DELETE(post(null, "DELETE"), ctx(ID))).status).toBe(401);
    expect((await mod.people.GET(post(null))).status).toBe(401);
    expect(mod.past.createPastHangout).not.toHaveBeenCalled();
    expect(mod.past.deletePastHangout).not.toHaveBeenCalled();
    expect(mod.prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("creates with 201 and the link, 200 for a repeated key", async () => {
    const mod = await load();

    const made = await mod.list.POST(post(body));
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({ id: ID, url: `https://tools.test/hub/hangouts/${ID}` });
    expect(mod.past.createPastHangout.mock.calls[0][0]).toEqual(caller);

    mod.past.createPastHangout.mockResolvedValue({ ok: true, id: ID, created: false });
    expect((await mod.list.POST(post(body))).status).toBe(200);
  });

  it("passes a 422 or 429 from the library through with its problems", async () => {
    const mod = await load();
    mod.past.createPastHangout.mockResolvedValue({
      ok: false,
      status: 422,
      error: "Some people could not be matched",
      problems: [{ path: "attendees[0].person", message: 'No member "X"' }],
    });

    const res = await mod.list.POST(post(body));

    expect(res.status).toBe(422);
    expect((await res.json()).problems).toHaveLength(1);
  });

  it("rejects bad bodies: not JSON, too big, wrong shape, a today date", async () => {
    const mod = await load();

    expect((await mod.list.POST(post(null, "POST", "{nope"))).status).toBe(400);
    expect((await mod.list.POST(post(null, "POST", "x".repeat(70_000)))).status).toBe(413);
    const wrong = await mod.list.POST(post({ ...body, extra: 1 }));
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).problems.length).toBeGreaterThan(0);
    expect((await mod.list.POST(post({ ...body, startSlot: "2026-12-21T10:00" }))).status).toBe(
      400
    );
    expect(mod.past.createPastHangout).not.toHaveBeenCalled();
  });

  it("lists this token's hangouts", async () => {
    const mod = await load();

    expect(await (await mod.list.GET(post(null))).json()).toEqual({ hangouts: [{ id: ID }] });
  });

  it("replaces and deletes by id, 404 for anything not its own or not a uuid", async () => {
    const mod = await load();

    const put = await mod.one.PUT(post(body, "PUT"), ctx(ID));
    expect(put.status).toBe(200);
    expect(mod.past.replacePastHangout).toHaveBeenCalledWith(caller, ID, expect.any(Object));
    expect((await mod.one.DELETE(post(null, "DELETE"), ctx(ID))).status).toBe(200);

    mod.past.replacePastHangout.mockResolvedValue({ ok: false, status: 404, error: "x" });
    expect((await mod.one.PUT(post(body, "PUT"), ctx(ID))).status).toBe(404);
    mod.past.replacePastHangout.mockResolvedValue({
      ok: false,
      status: 422,
      error: "bad",
      problems: [],
    });
    expect((await mod.one.PUT(post(body, "PUT"), ctx(ID))).status).toBe(422);
    mod.past.deletePastHangout.mockResolvedValue(false);
    expect((await mod.one.DELETE(post(null, "DELETE"), ctx(ID))).status).toBe(404);
    expect((await mod.one.PUT(post(body, "PUT"), ctx("not-a-uuid"))).status).toBe(404);
    expect((await mod.one.DELETE(post(null, "DELETE"), ctx("not-a-uuid"))).status).toBe(404);
  });

  it("lists member names only, optionally filtered", async () => {
    const mod = await load();

    const res = await mod.people.GET(
      new Request("https://tools.test/api/v1/people?q=son", {
        headers: { authorization: "Bearer stt_x" },
      })
    );

    expect(await res.json()).toEqual({ people: ["Sam Member"] });
    expect(mod.prisma.user.findMany.mock.calls[0][0]).toMatchObject({
      where: { name: { contains: "son", mode: "insensitive" } },
      select: { name: true },
    });
    await mod.people.GET(
      new Request("https://tools.test/api/v1/people", {
        headers: { authorization: "Bearer stt_x" },
      })
    );
    expect(mod.prisma.user.findMany.mock.calls[1][0].where).toEqual({});
  });
});
