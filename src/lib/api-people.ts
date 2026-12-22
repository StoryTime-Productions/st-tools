export interface Member {
  id: string;
  name: string | null;
  email: string;
  discordId: string | null;
}

export interface Problem {
  path: string;
  message: string;
  candidates?: string[];
}

const squash = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One member for a reference (display name, email, Discord id or member id), or a problem naming
 * the likely members. Never a guess: two matches or none is a problem.
 */
export function resolveMember(ref: string, members: Member[], path: string): string | Problem {
  const key = squash(ref);
  const hits = members.filter((member) =>
    UUID.test(key)
      ? member.id === key
      : /^\d{15,32}$/.test(key)
        ? member.discordId === key
        : key.includes("@")
          ? member.email.toLowerCase() === key
          : member.name !== null && squash(member.name) === key
  );
  if (hits.length === 1) return hits[0].id;
  const near = members
    .filter((member) => member.name && squash(member.name).includes(key.split(" ")[0]))
    .map((member) => member.name as string);
  return {
    path,
    message: hits.length > 1 ? `More than one member matches "${ref}"` : `No member "${ref}"`,
    candidates: hits.length > 1 ? hits.map((member) => member.name ?? member.email) : near,
  };
}
