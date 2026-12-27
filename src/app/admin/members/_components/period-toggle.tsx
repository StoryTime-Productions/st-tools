"use client";

import { useRouter } from "next/navigation";
import { SegmentedToggle } from "@/components/ui/segmented-toggle";
import type { StatsPeriod } from "@/lib/member-stats-core";

export function PeriodToggle({ value }: { value: StatsPeriod }) {
  const router = useRouter();
  return (
    <SegmentedToggle
      label="Activity period"
      value={value}
      options={[
        { value: "all", label: "All time" },
        { value: "season", label: "This season" },
      ]}
      onChange={(next) =>
        router.replace(
          next === "season"
            ? "/admin/members?view=activity&period=season"
            : "/admin/members?view=activity",
          {
            scroll: false,
          }
        )
      }
    />
  );
}
