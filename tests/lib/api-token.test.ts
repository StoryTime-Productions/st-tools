import { beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-12-21T12:00:00Z");
const row = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  name: "Claude",
  userId: "u1",
  scopes: ["hangouts:backfill"],
  expiresAt: new Date("2027-03-01T00:00:00Z"),
  revokedAt: null,
  lastUsedAt: null,
  user: { id: "u1", role: "ADMIN" },
  ...over,
});

async function load() {
  vi.resetModules();
  const prisma = {
    apiToken: {
      create: vi.fn().mockResolvedValue({ id: "t1" }),
      findUnique: vi.fn().mockResolvedValue(row()),
      update: vi.fn().mockResolvedValue({}),
    },
    user: { findUnique: vi.fn().mockResolvedValue({ role: "ADMIN" }) },
  };
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  return { prisma, ...(await import("@/lib/api-token")) };
}

const req = (auth?: string) =>
  new Request("https://tools.test/api/v1/people", {
    headers: auth ? { authorization: auth } : {},
  });

describe("issueApiToken", () => {
  beforeEach(() => vi.unstubAllEnvs());

  it("stores only the hash and returns the plain token once", async () => {
    const mod = await load();

    const issued = await mod.issueApiToken({
      userId: "u1",
      name: "Claude",
      scopes: ["hangouts:backfill"],
      now: NOW,
    });

    expect(issued.token.startsWith("stt_")).toBe(true);
    const data = mod.prisma.apiToken.create.mock.calls[0][0].data;
    expect(data.tokenHash).toBe(mod.hashToken(issued.token));
    expect(JSON.stringify(data)).not.toContain(issued.token);
    expect(data.prefix).toBe(issued.token.slice(0, 10));
    expect(issued.expiresAt.toISOString()).toBe("2027-03-21T12:00:00.000Z");
  });

  it("refuses bad lifetimes and scopes", async () => {
    const mod = await load();

    await expect(
      mod.issueApiToken({ userId: "u1", name: "x", scopes: ["hangouts:backfill"], days: 0 })
    ).rejects.toThrow(/Days/);
    await expect(
      mod.issueApiToken({ userId: "u1", name: "x", scopes: ["hangouts:backfill"], days: 366 })
    ).rejects.toThrow(/Days/);
    await expect(mod.issueApiToken({ userId: "u1", name: "x", scopes: [] })).rejects.toThrow(
      /Scopes/
    );
    await expect(
      mod.issueApiToken({ userId: "u1", name: "x", scopes: ["admin" as never] })
    ).rejects.toThrow(/Scopes/);
  });
});

describe("authenticateApi", () => {
  it("accepts a live token and names its owner", async () => {
    const mod = await load();

    const auth = await mod.authenticateApi(req("Bearer stt_abc"), "hangouts:backfill", NOW);

    expect(auth).toEqual({
      caller: {
        tokenId: "t1",
        tokenName: "Claude",
        userId: "u1",
        user: { id: "u1", role: "ADMIN" },
      },
    });
    expect(mod.prisma.apiToken.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: mod.hashToken("stt_abc") } })
    );
    expect(mod.prisma.apiToken.update).toHaveBeenCalledOnce();
  });

  it("does not write lastUsedAt again within ten minutes", async () => {
    const mod = await load();
    mod.prisma.apiToken.findUnique.mockResolvedValue(
      row({ lastUsedAt: new Date(NOW.getTime() - 60_000) })
    );

    await mod.authenticateApi(req("Bearer stt_abc"), "hangouts:backfill", NOW);

    expect(mod.prisma.apiToken.update).not.toHaveBeenCalled();
  });

  it.each([
    ["no header", undefined],
    ["not bearer", "Basic stt_abc"],
    ["wrong prefix", "Bearer abc"],
  ])("401 for %s without touching the database", async (_name, header) => {
    const mod = await load();

    const auth = await mod.authenticateApi(req(header), "hangouts:backfill", NOW);

    expect("response" in auth && auth.response.status).toBe(401);
    expect(mod.prisma.apiToken.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ["unknown", null],
    ["revoked", row({ revokedAt: new Date("2026-12-01T00:00:00Z") })],
    ["expired", row({ expiresAt: NOW })],
  ])("the same 401 for an %s token", async (_name, found) => {
    const mod = await load();
    mod.prisma.apiToken.findUnique.mockResolvedValue(found);

    const auth = await mod.authenticateApi(req("Bearer stt_abc"), "hangouts:backfill", NOW);

    expect("response" in auth && auth.response.status).toBe(401);
    expect("response" in auth && (await auth.response.json())).toEqual({ error: "Unauthorized" });
    expect(mod.prisma.apiToken.update).not.toHaveBeenCalled();
  });

  it("403 when the token lacks the scope", async () => {
    const mod = await load();
    mod.prisma.apiToken.findUnique.mockResolvedValue(row({ scopes: [] }));

    const auth = await mod.authenticateApi(req("Bearer stt_abc"), "hangouts:backfill", NOW);

    expect("response" in auth && auth.response.status).toBe(403);
  });
});

describe("the admin scope", () => {
  it("can be issued only to an admin", async () => {
    const mod = await load();

    await mod.issueApiToken({ userId: "u1", name: "Claude", scopes: ["hangouts:admin"] });
    expect(mod.prisma.apiToken.create).toHaveBeenCalledOnce();

    mod.prisma.user.findUnique.mockResolvedValue({ role: "MEMBER" });
    await expect(
      mod.issueApiToken({ userId: "u2", name: "x", scopes: ["hangouts:admin"] })
    ).rejects.toThrow(/admin/);
    expect(mod.prisma.apiToken.create).toHaveBeenCalledOnce();
  });

  it("stops working the moment its owner is no longer an admin", async () => {
    const mod = await load();
    mod.prisma.apiToken.findUnique.mockResolvedValue(
      row({ scopes: ["hangouts:admin"], user: { id: "u1", role: "MEMBER" } })
    );

    const auth = await mod.authenticateApi(req("Bearer stt_abc"), "hangouts:admin", NOW);

    expect("response" in auth && auth.response.status).toBe(403);
    expect(mod.prisma.apiToken.update).not.toHaveBeenCalled();
  });

  it("is not granted by a backfill-only token", async () => {
    const mod = await load();

    const auth = await mod.authenticateApi(req("Bearer stt_abc"), "hangouts:admin", NOW);

    expect("response" in auth && auth.response.status).toBe(403);
  });
});
