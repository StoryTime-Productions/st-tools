import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({ hangoutEvent: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma }));

import {
  detailLines,
  discordPostOf,
  entryDetail,
  readableSlots,
  timelineFamily,
} from "@/lib/hangout-timeline-core";
import { getItemTimeline } from "@/lib/hangout-timeline";

describe("timeline core", () => {
  it("groups kinds into families", () => {
    expect(timelineFamily("availability.saved")).toBe("Availability");
    expect(timelineFamily("plan.stop-edited")).toBe("Plan");
    expect(timelineFamily("rides.car-added")).toBe("Rides");
    expect(timelineFamily("costs.edited")).toBe("Costs");
    expect(timelineFamily("discord.posted")).toBe("Discord");
    expect(timelineFamily("lifecycle.done")).toBe("Hangout");
    expect(timelineFamily("import.album")).toBe("Hangout");
  });

  it("reads before and after JSON as lines", () => {
    expect(detailLines(["2026-03-07T14:00", "2026-03-07T15:00"])).toEqual([
      "Sat, Mar 7, 2:00 p.m.",
      "Sat, Mar 7, 3:00 p.m.",
    ]);
    expect(detailLines({ title: "Dinner", amountCents: 21240, seats: 4 })).toEqual([
      "Title: Dinner",
      "Amount: $212.40",
      "Seats: 4",
    ]);
    expect(detailLines({ discord: { channelId: "c", messageId: "m" }, riderId: "u" })).toEqual([]);
    expect(detailLines(null)).toEqual([]);
    expect(detailLines(Array.from({ length: 50 }, (_, i) => String(i)))).toHaveLength(20);
  });

  it("rewrites slot stamps as readable Toronto times", () => {
    expect(readableSlots("Test locked in 2026-12-12 18:00")).toBe(
      "Test locked in Sat, Dec 12, 6:00 p.m."
    );
    expect(detailLines({ startSlot: "2026-12-12T18:00" })).toEqual([
      "Start slot: Sat, Dec 12, 6:00 p.m.",
    ]);
    expect(readableSlots("Edited Dinner")).toBe("Edited Dinner");
  });

  it("returns no detail when neither side has lines", () => {
    expect(entryDetail(null, { discord: { channelId: "c", messageId: "m" } })).toBeNull();
    expect(entryDetail({ title: "A" }, { title: "B" })).toEqual({
      before: ["Title: A"],
      after: ["Title: B"],
    });
  });

  it("finds the Discord reference only when it is complete", () => {
    expect(discordPostOf({ discord: { channelId: "c", messageId: "m" } })).toEqual({
      channelId: "c",
      messageId: "m",
    });
    expect(discordPostOf({ discord: { channelId: "c" } })).toBeNull();
    expect(discordPostOf(null)).toBeNull();
  });
});

describe("getItemTimeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DISCORD_GUILD_ID", "g1");
  });

  it("maps events to entries with the actor, the link and the detail", async () => {
    prisma.hangoutEvent.findMany.mockResolvedValue([
      {
        id: "e1",
        at: new Date("2026-12-20T15:00:00Z"),
        kind: "discord.posted",
        summary: "STBot announced the locked-in time",
        before: null,
        after: { discord: { channelId: "c1", messageId: "m1" } },
        actor: null,
      },
      {
        id: "e2",
        at: new Date("2026-12-20T14:00:00Z"),
        kind: "costs.edited",
        summary: "{actor} edited Dinner",
        before: { title: "Dinner", amountCents: 18000 },
        after: { title: "Dinner", amountCents: 21240 },
        actor: { id: "u1", name: null, email: "bob@x.test", avatarUrl: "https://x.test/a.png" },
      },
    ]);

    const entries = await getItemTimeline("item1");
    expect(prisma.hangoutEvent.findMany.mock.calls[0][0].where).toEqual({
      hangout: { bucketItemId: "item1" },
      kind: { not: "rides.recomputed" },
    });
    expect(entries[0]).toMatchObject({
      family: "Discord",
      actor: null,
      discordUrl: "https://discord.com/channels/g1/c1/m1",
      detail: null,
    });
    expect(entries[1]).toMatchObject({
      summary: "bob edited Dinner",
      family: "Costs",
      actor: { id: "u1", name: "bob", avatarUrl: "https://x.test/a.png" },
      discordUrl: null,
      detail: {
        before: ["Title: Dinner", "Amount: $180.00"],
        after: ["Title: Dinner", "Amount: $212.40"],
      },
    });
  });
});
