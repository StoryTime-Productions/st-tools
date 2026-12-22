import { beforeEach, describe, expect, it, vi } from "vitest";

const STACK_A =
  "Error: boom\n    at loadBoard (/app/src/lib/boards.ts:42:11)\n    at run (/app/x.ts:1:1)";
const STACK_A_MOVED =
  "Error: boom\n    at loadBoard (/app/src/lib/boards.ts:57:3)\n    at run (/app/x.ts:9:9)";
const STACK_B = "Error: boom\n    at otherFn (/app/src/lib/costs.ts:10:2)";

async function load() {
  const prisma = { errorEvent: { upsert: vi.fn().mockResolvedValue({}) } };
  vi.doMock("@/lib/prisma", () => ({ prisma }));
  const mod = await import("@/lib/error-events");
  return { ...mod, prisma };
}

describe("fingerprintError", () => {
  beforeEach(() => vi.resetModules());

  it("ignores ids, numbers and line moves", async () => {
    const { fingerprintError } = await load();
    expect(fingerprintError("Card 12 not found", STACK_A)).toBe(
      fingerprintError("Card 987 not found", STACK_A_MOVED)
    );
    expect(fingerprintError("No board 11111111-1111-4111-8111-111111111111", STACK_A)).toBe(
      fingerprintError("No board 22222222-2222-4222-8222-222222222222", STACK_A)
    );
  });

  it("separates different messages and different top frames", async () => {
    const { fingerprintError } = await load();
    expect(fingerprintError("boom", STACK_A)).not.toBe(fingerprintError("bang", STACK_A));
    expect(fingerprintError("boom", STACK_A)).not.toBe(fingerprintError("boom", STACK_B));
  });
});

describe("recordError", () => {
  beforeEach(() => vi.resetModules());

  it("upserts by fingerprint, bumping the count and reopening", async () => {
    const { recordError, fingerprintError, prisma } = await load();
    await recordError({ source: "server", message: "boom", stack: STACK_A, route: "GET /boards" });
    const arg = prisma.errorEvent.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ fingerprint: fingerprintError("boom", STACK_A) });
    expect(arg.create).toMatchObject({ source: "server", message: "boom", route: "GET /boards" });
    expect(arg.update).toMatchObject({ count: { increment: 1 }, status: "open" });
  });

  it("truncates long fields", async () => {
    const { recordError, prisma } = await load();
    await recordError({ source: "client", message: "m".repeat(900), stack: "s".repeat(9000) });
    const { create } = prisma.errorEvent.upsert.mock.calls[0][0];
    expect(create.message).toHaveLength(500);
    expect(create.stack).toHaveLength(4000);
  });

  it("never throws when the database fails", async () => {
    const { recordError, prisma } = await load();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    prisma.errorEvent.upsert.mockRejectedValue(new Error("db down"));
    await expect(recordError({ source: "server", message: "boom" })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
});
