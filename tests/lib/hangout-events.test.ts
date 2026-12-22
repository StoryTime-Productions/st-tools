import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  hangoutEvent: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma }));

import {
  AVAILABILITY_MERGE_MS,
  discordMessageUrl,
  logBotPost,
  logAvailabilitySave,
  logHangoutEvent,
  personName,
} from "@/lib/hangout-events";

const H = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-20T15:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  prisma.user.findUnique.mockResolvedValue({ name: "Bob", email: "bob@x.test" });
  prisma.hangoutEvent.create.mockResolvedValue({});
  prisma.hangoutEvent.findFirst.mockResolvedValue(null);
});

describe("personName", () => {
  it("falls back to the email name", () => {
    expect(personName({ name: "Bob", email: "b@x.test" })).toBe("Bob");
    expect(personName({ name: null, email: "bob@x.test" })).toBe("bob");
  });
});

describe("logHangoutEvent", () => {
  it("writes the entry with the actor's name in the summary", async () => {
    await logHangoutEvent({
      hangoutId: H,
      actorId: U,
      kind: "plan.locked",
      summary: "{actor} locked it in",
      after: { slot: "x" },
    });
    expect(prisma.hangoutEvent.create).toHaveBeenCalledWith({
      data: {
        hangoutId: H,
        actorId: U,
        kind: "plan.locked",
        summary: "Bob locked it in",
        before: undefined,
        after: { slot: "x" },
      },
    });
  });

  it("calls a missing actor Someone and skips the lookup", async () => {
    await logHangoutEvent({
      hangoutId: H,
      actorId: null,
      kind: "origin.created",
      summary: "{actor} did",
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.hangoutEvent.create.mock.calls[0][0].data.summary).toBe("Someone did");
  });

  it("never throws when the write fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    prisma.hangoutEvent.create.mockRejectedValue(new Error("db down"));
    await expect(
      logHangoutEvent({ hangoutId: H, actorId: U, kind: "origin.created", summary: "x" })
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("logAvailabilitySave", () => {
  const slots = ["2026-10-03T10:00", "2026-10-03T10:30", "2026-10-04T10:00"];

  it("writes a summary of days and slots", async () => {
    await logAvailabilitySave({ hangoutId: H, actorId: U, before: [], after: slots, now: NOW });
    const data = prisma.hangoutEvent.create.mock.calls[0][0].data;
    expect(data.summary).toBe("Bob set availability: 2 days, 3 slots");
    expect(data.kind).toBe("availability.saved");
    expect(data.before).toEqual({ slots: [] });
    expect(data.after).toEqual({ slots });
  });

  it("says changed or cleared", async () => {
    await logAvailabilitySave({
      hangoutId: H,
      actorId: U,
      before: ["a"],
      after: slots.slice(0, 1),
    });
    expect(prisma.hangoutEvent.create.mock.calls[0][0].data.summary).toBe(
      "Bob changed availability: 1 day, 1 slot"
    );
    await logAvailabilitySave({ hangoutId: H, actorId: U, before: slots, after: [] });
    expect(prisma.hangoutEvent.create.mock.calls[1][0].data.summary).toBe(
      "Bob cleared their availability"
    );
  });

  it("looks only a merge window back for the same person", async () => {
    await logAvailabilitySave({ hangoutId: H, actorId: U, before: [], after: slots, now: NOW });
    const where = prisma.hangoutEvent.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ hangoutId: H, actorId: U, kind: "availability.saved" });
    expect(where.at.gte).toEqual(new Date(NOW.getTime() - AVAILABILITY_MERGE_MS));
  });

  it("updates the recent entry, keeping its first before", async () => {
    prisma.hangoutEvent.findFirst.mockResolvedValue({ id: "e1", before: { slots: [] } });
    await logAvailabilitySave({ hangoutId: H, actorId: U, before: ["x"], after: slots, now: NOW });
    expect(prisma.hangoutEvent.create).not.toHaveBeenCalled();
    expect(prisma.hangoutEvent.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: {
        summary: "Bob set availability: 2 days, 3 slots",
        after: { slots },
        at: NOW,
      },
    });
  });

  it("never throws when the lookup fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    prisma.hangoutEvent.findFirst.mockRejectedValue(new Error("db down"));
    await expect(
      logAvailabilitySave({ hangoutId: H, actorId: U, before: [], after: slots })
    ).resolves.toBeUndefined();
    log.mockRestore();
  });
});

describe("bot posts", () => {
  it("logs a bot post with where it lives and builds the jump link", async () => {
    await logBotPost(H, "STBot announced the cancellation", "chan1", "msg1");
    expect(prisma.hangoutEvent.create).toHaveBeenCalledWith({
      data: {
        hangoutId: H,
        actorId: null,
        kind: "discord.posted",
        summary: "STBot announced the cancellation",
        before: undefined,
        after: { discord: { channelId: "chan1", messageId: "msg1" } },
      },
    });
    expect(discordMessageUrl({ channelId: "chan1", messageId: "msg1" }, "g1")).toBe(
      "https://discord.com/channels/g1/chan1/msg1"
    );
    expect(discordMessageUrl({ channelId: "chan1", messageId: "msg1" }, undefined)).toBeNull();
  });
});
