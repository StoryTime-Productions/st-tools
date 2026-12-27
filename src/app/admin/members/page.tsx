import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/get-current-user";
import { Role } from "@prisma/client";
import { Card } from "@/components/ui/card";
import { AccessList } from "./_components/access-list";
import { Activity } from "./_components/activity";
import { Directory } from "./_components/directory";
import { ViewToggle } from "./_components/view-toggle";

export const metadata = { title: "Members" };

// Opt out of static rendering — list must reflect latest DB state
export const dynamic = "force-dynamic";

const SHORT_DATE = { month: "short", day: "numeric", timeZone: "America/Toronto" } as const;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export default async function AdminMembersPage({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string; period?: string }>;
} = {}) {
  // the layout shows "Admins only"; nothing about members may be read for anyone else
  const currentUser = await getCurrentUser();
  if (currentUser?.role !== Role.ADMIN) return null;

  const params = await searchParams;
  const view = params?.view === "activity" ? "activity" : "directory";
  const [users, allowed] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.allowedEmail.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  const byEmail = new Map(users.map((user) => [user.email.toLowerCase(), user]));
  const pending = allowed
    .filter((entry) => !byEmail.has(entry.email.toLowerCase()))
    .map((entry) => ({
      email: entry.email,
      added: entry.createdAt.toLocaleDateString("en-US", SHORT_DATE),
      addedBy: entry.addedBy
        ? (byEmail.get(entry.addedBy.toLowerCase())?.name ?? entry.addedBy)
        : null,
    }));
  const adminCount = users.filter((user) => user.role === Role.ADMIN).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ViewToggle value={view} />
        <p className="text-muted-foreground text-sm">
          {count(users.length, "member")}, {count(adminCount, "admin")}
        </p>
      </div>
      <Card className="border-border/70 bg-background/85 gap-0 overflow-hidden rounded-3xl py-0 shadow-none">
        {view === "activity" ? (
          <Activity users={users} period={params?.period === "season" ? "season" : "all"} />
        ) : (
          <>
            <AccessList pending={pending} />
            <div className="border-border/60 border-t">
              <Directory users={users} currentUserId={currentUser.id} />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
