import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { WorkspaceShell, type WorkspaceNavKey } from "@/components/layout/workspace-shell";
import { getCurrentUser } from "@/lib/get-current-user";

/** The signed-in shell for the pages under /hub; each area highlights its own navigation entry. */
export async function HubShell({
  activeNav,
  title,
  children,
}: {
  activeNav: WorkspaceNavKey;
  title: string;
  children: ReactNode;
}) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/sign-in");
  }

  return (
    <WorkspaceShell user={user} activeNav={activeNav} title={title}>
      {children}
    </WorkspaceShell>
  );
}
