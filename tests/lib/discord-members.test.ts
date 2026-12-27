import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDiscordMembers } from "@/lib/discord-members";

const reply = (status: number, body: unknown = {}) =>
  ({ ok: status === 200, status, json: async () => body }) as Response;

describe("getDiscordMembers", () => {
  beforeEach(() => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "t");
    vi.stubEnv("DISCORD_GUILD_ID", "g");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const roles = [
    { id: "r1", name: "Low", position: 1, hoist: true },
    { id: "r2", name: "High", position: 2 },
  ];

  it("reads everyone in one request, and marks who is not in the server", async () => {
    const fetch = vi.fn(async (url: string) =>
      url.endsWith("/roles")
        ? reply(200, roles)
        : reply(200, [
            { nick: "Ace", avatar: "gh", roles: ["r1", "r2"], user: { id: "1", username: "ace" } },
            { roles: [], user: { id: "2", username: "bo", global_name: "Bo", avatar: "uh" } },
            { roles: [], user: { id: "3", username: "cy" } },
          ])
    );
    vi.stubGlobal("fetch", fetch);
    const found = await getDiscordMembers(["1", "2", "3", "4"]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(found.get("1")).toMatchObject({ name: "Ace", role: "Low" });
    expect(found.get("1")).toHaveProperty("avatarUrl", expect.stringContaining("/guilds/g/"));
    expect(found.get("2")).toHaveProperty("avatarUrl", expect.stringContaining("/avatars/2/uh"));
    expect(found.get("3")).toMatchObject({ name: "cy", role: null });
    expect(found.get("3")).toHaveProperty("avatarUrl", expect.stringContaining("/embed/avatars/"));
    expect(found.get("4")).toBe("absent");
  });

  it.each([
    ["refused", async () => reply(429)],
    [
      "offline",
      async () => {
        throw new Error("offline");
      },
    ],
  ])("says nothing about anyone when Discord is %s", async (_, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    expect((await getDiscordMembers(["1"])).size).toBe(0);
  });

  it("asks nothing without a token", async () => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await getDiscordMembers(["1"])).size).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});
