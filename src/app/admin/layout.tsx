import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getCurrentUser } from "@/lib/get-current-user";
import { Role } from "@prisma/client";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();

  if (!user) {
    notFound();
  }

  // a page under here still runs when its layout leaves it out, so each one checks the role too
  const admin = user.role === Role.ADMIN;

  return (
    <WorkspaceShell user={user} activeNav="members" title={admin ? "Members" : "Admins only"}>
      {admin ? (
        children
      ) : (
        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardContent className="flex flex-col items-center gap-4 px-6 py-12 text-center">
            <p className="max-w-sm text-sm leading-6">
              Only admins can manage members. Ask an admin if you need something changed.
            </p>
            <Button asChild className="max-sm:h-11">
              <Link href="/">Back to Overview</Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </WorkspaceShell>
  );
}
