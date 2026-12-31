"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ProjectCover } from "@/app/hub/_components/project-cover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ViewMenu } from "@/app/hub/_components/view-menu";
import { SegmentedToggle } from "@/components/ui/segmented-toggle";
import { Button } from "@/components/ui/button";
import type { ProjectSummary } from "@/lib/hub";
import {
  groupByInitiative,
  groupByQuarter,
  projectInitials,
  sortByLatestEnd,
  sortBySoonestEnd,
  type ProjectGroup,
} from "@/lib/hub-format";
import { linkIcon, linkLabel } from "@/lib/hub-links";

const VIEWS = [
  { value: "list", label: "List" },
  { value: "quarter", label: "By quarter" },
  { value: "initiative", label: "By initiative" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const MAX_AVATARS = 5;

function persisted<T extends string>(key: string, values: readonly T[], fallback: T) {
  const listeners = new Set<() => void>();
  let memory = fallback;
  return {
    fallback,
    read(): T {
      try {
        const saved = localStorage.getItem(key);
        if (values.includes(saved as T)) return saved as T;
      } catch {}
      return memory;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    choose(next: T) {
      memory = next;
      try {
        localStorage.setItem(key, next);
      } catch {}
      listeners.forEach((listener) => listener());
    },
  };
}

type Store<T extends string> = ReturnType<typeof persisted<T>>;

const viewStore = persisted<View>(
  "hub-overview-view",
  VIEWS.map((option) => option.value),
  "list"
);
function usePersisted<T extends string>(store: Store<T>) {
  return useSyncExternalStore(store.subscribe, store.read, () => store.fallback);
}

function groupItems(
  items: ProjectSummary[],
  view: View,
  undatedLabel: string,
  newestFirst: boolean
): ProjectGroup<ProjectSummary>[] {
  if (view === "quarter") return groupByQuarter(items, undatedLabel, { newestFirst });
  if (view === "initiative") return groupByInitiative(items, { newestFirst });
  return [{ label: "", projects: (newestFirst ? sortByLatestEnd : sortBySoonestEnd)(items) }];
}

export function ProjectOverview({ projects }: { projects: ProjectSummary[] }) {
  const view = usePersisted(viewStore);
  const [showPast, setShowPast] = useState(false);
  const shown = projects.filter((project) => project.finished === showPast);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 md:flex-wrap">
        <ViewMenu
          groups={[
            {
              label: "Group by",
              options: VIEWS,
              value: view,
              onChange: (next) => viewStore.choose(next as View),
            },
          ]}
        />
        <div className="hidden md:flex md:flex-wrap md:items-center md:gap-2">
          <SegmentedToggle label="View" options={VIEWS} value={view} onChange={viewStore.choose} />
        </div>
        <Button
          type="button"
          size="sm"
          className="md:ml-auto"
          variant={showPast ? "default" : "outline"}
          aria-pressed={showPast}
          onClick={() => setShowPast((current) => !current)}
        >
          {showPast ? <Check aria-hidden="true" className="size-3.5" /> : null}
          Past
        </Button>
      </div>

      <ItemGroups
        groups={groupItems(shown, view, "No quarter", showPast)}
        empty={
          showPast
            ? "No finished projects yet."
            : "No active projects. Finished ones are under Past."
        }
      />
    </div>
  );
}

function ItemGroups({ groups, empty }: { groups: ProjectGroup<ProjectSummary>[]; empty: string }) {
  if (groups.every((group) => group.projects.length === 0)) {
    return <p className="text-muted-foreground text-sm">{empty}</p>;
  }
  return groups.map((group) => (
    <section key={group.label || "all"} aria-label={group.label || undefined} className="space-y-3">
      {group.label ? <h2 className="text-sm font-medium">{group.label}</h2> : null}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {group.projects.map((project) => (
          <li key={project.id}>
            <ProjectCard project={project} />
          </li>
        ))}
      </ul>
    </section>
  ));
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const extra = project.participants.length - MAX_AVATARS;

  return (
    <Link
      href={`/hub/projects/${project.id}`}
      className="border-border/70 bg-background/85 hover:bg-muted/40 focus-visible:ring-ring flex h-full items-start gap-4 rounded-3xl border p-5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <ProjectCover title={project.title} coverImageUrl={project.coverImageUrl} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="space-y-1">
          <p className="truncate font-medium">{project.title}</p>
          <p className="text-muted-foreground line-clamp-2 text-xs">
            {project.initiativeName ?? "No initiative"}
            {project.quarterLabel ? ` · ${project.quarterLabel}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {project.currentPhase ? <Badge variant="secondary">{project.currentPhase}</Badge> : null}
          {project.finished ? <Badge variant="outline">Finished</Badge> : null}
          {project.linkUrls.length > 0 ? (
            <span className="flex items-center gap-2">
              <span className="sr-only">
                Links: {project.linkUrls.map((url) => linkLabel(url)).join(", ")}
              </span>
              {project.linkUrls.map((url, index) => {
                const Icon = linkIcon(url);
                return (
                  <Icon
                    key={`${url}-${index}`}
                    className="text-muted-foreground size-4"
                    aria-hidden="true"
                  />
                );
              })}
            </span>
          ) : null}
        </div>
        {project.participants.length > 0 ? (
          <div
            role="img"
            className="flex items-center -space-x-2"
            aria-label={`${project.participants.length} ${project.participants.length === 1 ? "participant" : "participants"}: ${project.participants.map((participant) => participant.name).join(", ")}`}
          >
            {project.participants.slice(0, MAX_AVATARS).map((participant) => (
              <Avatar key={participant.id} className="border-background size-7 border-2">
                <AvatarImage src={participant.avatarUrl ?? undefined} alt="" />
                <AvatarFallback className="text-[10px]">
                  {projectInitials(participant.name)}
                </AvatarFallback>
              </Avatar>
            ))}
            {extra > 0 ? (
              <span className="text-muted-foreground pl-3 text-xs">+{extra}</span>
            ) : null}
          </div>
        ) : null}
      </div>
    </Link>
  );
}
