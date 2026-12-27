import type { ReactNode } from "react";
import { HubShell } from "@/app/hub/_components/hub-shell";

export default function ProjectLayout({ children }: { children: ReactNode }) {
  return (
    <HubShell activeNav="projects" title="Projects">
      {children}
    </HubShell>
  );
}
