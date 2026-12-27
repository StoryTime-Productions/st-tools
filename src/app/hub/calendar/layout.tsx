import type { ReactNode } from "react";
import { HubShell } from "@/app/hub/_components/hub-shell";

export default function CalendarLayout({ children }: { children: ReactNode }) {
  return (
    <HubShell activeNav="calendar" title="Calendar">
      {children}
    </HubShell>
  );
}
