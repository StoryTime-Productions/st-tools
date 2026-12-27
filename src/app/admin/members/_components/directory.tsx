import type { User } from "@prisma/client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { getDiscordMembers, type DiscordLookup } from "@/lib/discord-members";
import { EditMember } from "./edit-member";
import { RoleSelect } from "./role-select";

function initials(name: string | null, email: string): string {
  return (name ?? email)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

const birthdayText = ({ month, day }: { month: number; day: number }) =>
  new Date(Date.UTC(2000, month - 1, day)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

function DiscordAccount({ id, lookup }: { id: string | null; lookup: DiscordLookup }) {
  if (!id) return <p className="text-muted-foreground">Discord not connected</p>;
  const account = lookup.get(id);
  if (account === "absent")
    return <p className="text-muted-foreground">Discord connected, not in the server</p>;
  if (!account) return <p className="text-muted-foreground">Discord details couldn&apos;t load</p>;
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Avatar className="size-9">
        <AvatarImage src={account.avatarUrl} alt={`${account.name} on Discord`} />
        <AvatarFallback>{initials(account.name, account.username)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 space-y-1">
        <p className="break-words">
          {account.name} <span className="text-muted-foreground">@{account.username}</span>
        </p>
        {account.role ? (
          <div className="space-y-1">
            <p className="text-muted-foreground text-xs">Discord role</p>
            <Badge
              variant="secondary"
              className="max-w-full shrink text-left break-words whitespace-normal"
            >
              {account.role}
            </Badge>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">No server roles</p>
        )}
      </div>
    </div>
  );
}

/** Everyone's account: who they are here and on Discord. */
export async function Directory({
  users,
  currentUserId,
}: {
  users: User[];
  currentUserId: string;
}) {
  const discordIds = users.flatMap((user) => user.discordId ?? []);
  const [lookup, birthdays] = await Promise.all([
    getDiscordMembers(discordIds),
    prisma.discordBirthday.findMany({ where: { discordId: { in: discordIds } } }),
  ]);
  const born = new Map(birthdays.map((entry) => [entry.discordId, entry]));

  return (
    <ul aria-label="Members" className="divide-border/60 m-0 list-none divide-y p-0">
      {users.map((user) => {
        const birthday = user.discordId ? born.get(user.discordId) : undefined;
        return (
          <li
            key={user.id}
            className="grid gap-4 px-6 py-4 text-sm md:grid-cols-2 xl:grid-cols-[1.2fr_1.3fr_1.2fr_12rem]"
          >
            <div className="flex min-w-0 items-start gap-3">
              <Avatar className="size-9 rounded-xl">
                <AvatarImage src={user.avatarUrl ?? undefined} alt="" />
                <AvatarFallback className="rounded-xl text-xs font-semibold">
                  {initials(user.name, user.email)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium break-words">
                  {user.name ?? "No name"}
                  {user.id === currentUserId ? <Badge variant="outline">You</Badge> : null}
                </p>
                <p className="text-muted-foreground text-xs break-all">{user.email}</p>
              </div>
            </div>
            <DiscordAccount id={user.discordId} lookup={lookup} />
            <dl className="m-0 grid grid-cols-[5rem_minmax(0,1fr)] content-start gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">Birthday</dt>
              <dd className="m-0">{birthday ? birthdayText(birthday) : "Not set"}</dd>
              <dt className="text-muted-foreground">Address</dt>
              <dd className="m-0 break-words">{user.homeAddress ?? "Not set"}</dd>
            </dl>
            <div className="flex items-end justify-between gap-2 xl:justify-end xl:self-start">
              <div className="space-y-1">
                <p className="text-muted-foreground text-xs">St-tools role</p>
                <RoleSelect
                  key={`${user.id}-${user.role}`}
                  userId={user.id}
                  label={user.name ?? user.email}
                  currentRole={user.role}
                  currentUserId={currentUserId}
                />
              </div>
              <EditMember
                member={{
                  id: user.id,
                  name: user.name,
                  email: user.email,
                  homeAddress: user.homeAddress,
                  discordId: user.discordId,
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
