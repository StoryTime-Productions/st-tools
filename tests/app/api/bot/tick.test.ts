import { beforeEach, describe, expect, it, vi } from "vitest";

async function load() {
  const sendNudges = vi.fn().mockResolvedValue(1);
  const flushUpdates = vi.fn().mockResolvedValue(2);
  const sendPaymentReminders = vi.fn().mockResolvedValue(3);
  vi.doMock("@/lib/bot-tick", () => ({ sendNudges, flushUpdates, sendPaymentReminders }));
  const remindMissedDeadlines = vi.fn().mockResolvedValue(4);
  const finishDueHangouts = vi.fn().mockResolvedValue(5);
  const announcePhotoFolders = vi.fn().mockResolvedValue(6);
  const pollNewPhotos = vi.fn().mockResolvedValue(7);
  const ensureEventFolders = vi.fn().mockResolvedValue(8);
  const syncDoneSeasons = vi.fn().mockResolvedValue(9);
  vi.doMock("@/lib/hangout-done", () => ({
    remindMissedDeadlines,
    finishDueHangouts,
    announcePhotoFolders,
    pollNewPhotos,
    ensureEventFolders,
    syncDoneSeasons,
  }));
  vi.doMock("@/lib/hangout-discord", () => ({ siteUrl: async () => "https://tools.test" }));
  const route = await import("@/app/api/bot/tick/route");
  return {
    route,
    sendNudges,
    flushUpdates,
    sendPaymentReminders,
    remindMissedDeadlines,
    finishDueHangouts,
    announcePhotoFolders,
    ensureEventFolders,
    syncDoneSeasons,
  };
}

const tick = (auth: string | null) =>
  new Request("https://tools.test/api/bot/tick", {
    method: "POST",
    headers: auth ? { authorization: auth } : {},
  });

describe("POST /api/bot/tick", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.stubEnv("BOT_API_SECRET", "s3cret");
  });

  it("rejects callers without the secret before running any rule", async () => {
    const mod = await load();

    expect((await mod.route.POST(tick(null))).status).toBe(401);
    expect((await mod.route.POST(tick("Bearer nope"))).status).toBe(401);
    expect(mod.sendNudges).not.toHaveBeenCalled();
    expect(mod.flushUpdates).not.toHaveBeenCalled();
    expect(mod.sendPaymentReminders).not.toHaveBeenCalled();
    expect(mod.finishDueHangouts).not.toHaveBeenCalled();
  });

  it("runs every rule and reports how many each handled", async () => {
    const mod = await load();

    const res = await mod.route.POST(tick("Bearer s3cret"));

    expect(await res.json()).toEqual({
      ok: true,
      nudges: 1,
      updates: 2,
      reminders: 3,
      missedDeadlines: 4,
      finished: 5,
      folders: 8,
      seasons: 9,
      photoFolders: 6,
      newPhotos: 7,
    });
    // every Done event gets a folder and a date-based season without anyone setting them
    expect(mod.ensureEventFolders).toHaveBeenCalled();
    expect(mod.syncDoneSeasons).toHaveBeenCalled();
    expect(mod.remindMissedDeadlines).toHaveBeenCalledWith("https://tools.test");
    expect(mod.sendNudges).toHaveBeenCalledWith("https://tools.test");
    expect(mod.flushUpdates).toHaveBeenCalledWith("https://tools.test");
    expect(mod.sendPaymentReminders).toHaveBeenCalledWith("https://tools.test");
  });
});
