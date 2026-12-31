"use client";

import { useRouter } from "next/navigation";
import { SegmentedToggle } from "@/components/ui/segmented-toggle";

export type MembersView = "directory" | "activity";

export function ViewToggle({ value }: { value: MembersView }) {
  const router = useRouter();
  return (
    <SegmentedToggle
      label="Members view"
      value={value}
      options={[
        { value: "directory", label: "Directory" },
        { value: "activity", label: "Activity" },
      ]}
      onChange={(next) =>
        router.replace(next === "activity" ? "/admin/members?view=activity" : "/admin/members", {
          scroll: false,
        })
      }
    />
  );
}
