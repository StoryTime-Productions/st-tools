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

  it("reads names, avatars and roles, and marks who left", async () => {
    const members: Record<string, Response> = {
      "1": reply(200, {
        nick: "Ace",
        avatar: "gh",
        roles: ["r1", "r2"],
        user: { username: "ace" },
      }),
      "2": reply(200, { roles: [], user: { username: "bo", global_name: "Bo", avatar: "uh" } }),
      "3": reply(200, { roles: [], user: { username: "cy" } }),
      "4": reply(404),
      "5": reply(500),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/roles"))
          return reply(200, [
            { id: "r1", name: "Low", position: 1, hoist: true },
            { id: "r2", name: "High", position: 2 },
          ]);
        const id = url.split("/").at(-1)!;
        if (id === "6") throw new Error("offline");
        return members[id];
      })
    );
    const found = await getDiscordMembers(["1", "2", "3", "4", "5", "6"]);
    expect(found.get("1")).toMatchObject({ name: "Ace", role: "Low" });
    expect(found.get("1")).toHaveProperty("avatarUrl", expect.stringContaining("/guilds/g/"));
    expect(found.get("2")).toHaveProperty("avatarUrl", expect.stringContaining("/avatars/2/uh"));
    expect(found.get("3")).toHaveProperty("name", "cy");
    expect(found.get("3")).toHaveProperty("avatarUrl", expect.stringContaining("/embed/avatars/"));
    expect(found.get("4")).toBe("absent");
    expect(found.has("5")).toBe(false);
    expect(found.has("6")).toBe(false);
  });

  it("asks nothing without a token", async () => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await getDiscordMembers(["1"])).size).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});
