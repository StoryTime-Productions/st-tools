const API = "https://discord.com/api/v10";
const CDN = "https://cdn.discordapp.com";

export interface DiscordMember {
  name: string;
  username: string;
  avatarUrl: string;
  /** The role the server lists them under: their highest one shown separately, else their highest. */
  role: string | null;
}

/** `"absent"`: not in the server. Missing from the map: Discord could not be asked. */
export type DiscordLookup = Map<string, DiscordMember | "absent">;

interface ApiMember {
  nick?: string | null;
  avatar?: string | null;
  roles: string[];
  user: { username: string; global_name?: string | null; avatar?: string | null };
}

interface ApiRole {
  id: string;
  name: string;
  position: number;
  hoist?: boolean;
}

/** What the server knows about these accounts, read with the bot token. Never throws. */
export async function getDiscordMembers(ids: string[]): Promise<DiscordLookup> {
  const token = process.env.DISCORD_BOT_TOKEN;
  const guild = process.env.DISCORD_GUILD_ID;
  const found: DiscordLookup = new Map();
  if (!token || !guild || ids.length === 0) return found;

  const get = (path: string) =>
    fetch(`${API}/guilds/${guild}${path}`, {
      headers: { Authorization: `Bot ${token}` },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });

  const roles: ApiRole[] = await get("/roles")
    .then((res) => (res.ok ? res.json() : []))
    .catch(() => []);
  roles.sort((a, b) => b.position - a.position);

  await Promise.all(
    ids.map(async (id) => {
      try {
        const res = await get(`/members/${id}`);
        if (res.status === 404) found.set(id, "absent");
        if (!res.ok) return;
        const { nick, avatar, user, roles: held }: ApiMember = await res.json();
        const mine = roles.filter((role) => held.includes(role.id));
        found.set(id, {
          name: nick ?? user.global_name ?? user.username,
          username: user.username,
          avatarUrl: avatar
            ? `${CDN}/guilds/${guild}/users/${id}/avatars/${avatar}.png?size=80`
            : user.avatar
              ? `${CDN}/avatars/${id}/${user.avatar}.png?size=80`
              : `${CDN}/embed/avatars/0.png`,
          role: (mine.find((role) => role.hoist) ?? mine[0])?.name ?? null,
        });
      } catch {
        // left out of the map: the page says it could not load
      }
    })
  );
  return found;
}
