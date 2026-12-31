import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import type { DiscordLookup } from "@/lib/discord-members";

export function initials(name: string | null, email: string): string {
  return (name ?? email)
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

/** Someone's Discord account as St-tools shows it: name, tag and server role. */
export function DiscordAccount({ id, lookup }: { id: string | null; lookup: DiscordLookup }) {
  if (!id) return <p className="text-muted-foreground">Discord not connected</p>;
  const account = lookup.get(id);
  if (account === "absent")
    return <p className="text-muted-foreground">Discord connected, not in the server</p>;
  if (!account) return <p className="text-muted-foreground">Discord details couldn&apos;t load</p>;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <Avatar className="size-12">
        <AvatarImage src={account.avatarUrl} alt={`${account.name} on Discord`} />
        <AvatarFallback>{initials(account.name, account.username)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <p className="min-w-0 font-medium break-words">{account.name}</p>
        {account.role ? (
          <div>
            <span className="sr-only">Discord role: </span>
            <Badge
              variant="secondary"
              className="max-w-full shrink rounded-md text-left break-words whitespace-normal"
            >
              {account.role}
            </Badge>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">No server roles</p>
        )}
        <p className="text-muted-foreground basis-full break-all">@{account.username}</p>
      </div>
    </div>
  );
}
