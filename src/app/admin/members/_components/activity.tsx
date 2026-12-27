import type { User } from "@prisma/client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getMemberStats } from "@/lib/member-stats";
import { statsSeason, type StatsPeriod } from "@/lib/member-stats-core";
import { MemberDetails } from "./member-details";
import { PeriodToggle } from "./period-toggle";

const fullDay = (date: Date, timeZone = "America/Toronto") =>
  date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone });

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What each member takes part in, most frequent first. */
export async function Activity({ users, period }: { users: User[]; period: StatsPeriod }) {
  const { total, byUser } = await getMemberStats(
    users.map((user) => user.id),
    period
  );
  const season = statsSeason(
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" })
  );
  const periodLabel = period === "season" ? season : "all time";
  const rows = users
    .map((user) => ({ user, name: user.name ?? "No name", stats: byUser.get(user.id)! }))
    .sort(
      (a, b) => b.stats.attended.length - a.stats.attended.length || a.name.localeCompare(b.name)
    );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <p className="text-muted-foreground text-sm">
          {count(total, "past hangout")}, {periodLabel}
        </p>
        <PeriodToggle value={period} />
      </div>
      <Table aria-label={`Member activity, ${periodLabel}`} className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-6">Member</TableHead>
            <TableHead className="w-28">Hangouts</TableHead>
            <TableHead className="hidden w-20 md:table-cell">Drove</TableHead>
            <TableHead className="hidden w-20 md:table-cell">Ideas</TableHead>
            <TableHead className="hidden w-24 md:table-cell">Projects</TableHead>
            <TableHead className="hidden w-32 pr-6 sm:table-cell">Last hangout</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ user, name, stats }) => {
            const last = stats.attended[0]
              ? fullDay(new Date(`${stats.attended[0].day}T12:00:00Z`), "UTC")
              : "None yet";
            return (
              <TableRow key={user.id}>
                <TableCell className="pl-6 whitespace-normal">
                  <MemberDetails
                    name={name}
                    since={fullDay(user.createdAt)}
                    periodLabel={periodLabel}
                    total={total}
                    stats={stats}
                  />
                  <p className="text-muted-foreground text-xs md:hidden">
                    drove {stats.drove} · {count(stats.suggested.length, "idea")} ·{" "}
                    {count(stats.projects.length, "project")}
                  </p>
                </TableCell>
                <TableCell>
                  {stats.attended.length} of {total}
                  {total > 0 ? (
                    <span className="text-muted-foreground block text-xs">
                      {Math.round((stats.attended.length / total) * 100)}%
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="hidden md:table-cell">{stats.drove}</TableCell>
                <TableCell className="hidden md:table-cell">{stats.suggested.length}</TableCell>
                <TableCell className="hidden md:table-cell">{stats.projects.length}</TableCell>
                <TableCell className="hidden pr-6 sm:table-cell">{last}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}
