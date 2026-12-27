import type { ReactNode } from "react";
import { HubShell } from "@/app/hub/_components/hub-shell";

export default function HangoutLayout({ children }: { children: ReactNode }) {
  return (
    <HubShell activeNav="bucket-list" title="Touching Grass">
      {children}
    </HubShell>
  );
}
