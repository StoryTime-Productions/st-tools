import { describe, expect, it, vi } from "vitest";

const member = { id: "u2", name: "Sam Member", email: "s@x.test", role: "MEMBER" };

describe("acting as an API caller", () => {
  it("getCurrentUser returns the acting user without touching the session", async () => {
    vi.resetModules();
    const createClient = vi.fn();
    vi.doMock("@/lib/supabase/server", () => ({ createClient }));
    vi.doMock("@/lib/prisma", () => ({ prisma: { user: { upsert: vi.fn() } } }));
    const { runAs } = await import("@/lib/api-actor");
    const { getCurrentUser } = await import("@/lib/get-current-user");

    const seen = await runAs(member as never, 'API token "Claude"', async () => {
      await Promise.resolve();
      return getCurrentUser();
    });

    expect(seen).toBe(member);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("does not leak past the call: the next request uses the session again", async () => {
    vi.resetModules();
    const getUser = vi.fn().mockResolvedValue({ data: { user: null } });
    vi.doMock("@/lib/supabase/server", () => ({
      createClient: async () => ({ auth: { getUser } }),
    }));
    vi.doMock("@/lib/prisma", () => ({ prisma: { user: { upsert: vi.fn() } } }));
    const { runAs, actingAs } = await import("@/lib/api-actor");
    const { getCurrentUser } = await import("@/lib/get-current-user");

    await runAs(member as never, "via", async () => undefined);

    expect(actingAs()).toBeUndefined();
    expect(await getCurrentUser()).toBeNull();
    expect(getUser).toHaveBeenCalledOnce();
  });

  it("the timeline says an entry was made through the token", async () => {
    vi.resetModules();
    const create = vi.fn().mockResolvedValue({});
    vi.doMock("@/lib/prisma", () => ({
      prisma: {
        hangoutEvent: { create },
        user: {
          findUnique: vi.fn().mockResolvedValue({ name: "Sam Member", email: "s@x.test" }),
        },
      },
    }));
    const { runAs } = await import("@/lib/api-actor");
    const { logHangoutEvent } = await import("@/lib/hangout-events");
    const input = {
      hangoutId: "h1",
      actorId: "u2",
      kind: "attendance.changed" as const,
      summary: "{actor} is going",
    };

    await runAs(member as never, 'API token "Claude"', () => logHangoutEvent(input));
    await logHangoutEvent(input);

    expect(create.mock.calls[0][0].data.summary).toBe(
      'Sam Member is going (via API token "Claude")'
    );
    expect(create.mock.calls[1][0].data.summary).toBe("Sam Member is going");
  });
});
