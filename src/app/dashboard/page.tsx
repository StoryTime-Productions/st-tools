import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/get-current-user";
import { Role } from "@prisma/client";
import { Card, CardContent } from "@/components/ui/card";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { todayKey } from "@/lib/calendar";
import { deleteExpiredCountdowns, getVisibleCountdowns } from "@/lib/countdowns";
import { prisma } from "@/lib/prisma";
import { getUpcomingBirthdays } from "@/lib/discord-birthdays";
import { getDiscordStats, getVoiceNow, getWordleStreak } from "@/lib/discord-stats";
import type { DiscordStats, StatsRange } from "@/lib/discord-stats-format";
import { AutoRefresh } from "./_components/auto-refresh";
import { BirthdaysCard } from "./_components/birthdays-card";
import { CountdownsCard } from "./_components/countdowns-card";
import { CountdownsError } from "./_components/countdowns-error";
import { DiscordLeaderboards } from "./_components/discord-leaderboards";
import { LiveStats } from "./_components/live-stats";
import { LiveTimeWeather } from "./_components/live-time-weather";
import { OnlineUsersCard } from "./_components/online-users-card";
import { PlaylistWidget } from "./_components/playlist-widget";
import { RightNow } from "./_components/right-now";

export const dynamic = "force-dynamic";

async function loadDiscord() {
  try {
    const [voice, wordle, week, month, year] = await Promise.all([
      getVoiceNow(),
      getWordleStreak(),
      getDiscordStats("week"),
      getDiscordStats("month"),
      getDiscordStats("year"),
    ]);
    const stats: Record<StatsRange, DiscordStats> = { week, month, year };
    return { loaded: true as const, voice, wordle, stats };
  } catch (error) {
    console.error("Discord stats failed to load", error);
    return { loaded: false as const };
  }
}

async function loadBirthdays() {
  try {
    return await getUpcomingBirthdays();
  } catch (error) {
    console.error("Birthdays failed to load", error);
    return null;
  }
}

async function loadCountdowns(userId: string, isAdmin: boolean) {
  try {
    await deleteExpiredCountdowns();
    const [countdowns, users] = await Promise.all([
      getVisibleCountdowns(userId, new Date(), { asAdmin: isAdmin }),
      isAdmin
        ? prisma.user.findMany({
            select: { id: true, name: true, email: true },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
    ]);
    return {
      countdowns: countdowns.map((c) => ({ ...c, targetAt: c.targetAt.toISOString() })),
      members: users.map((u) => ({ id: u.id, name: u.name ?? u.email })),
    };
  } catch (error) {
    console.error("Countdowns failed to load", error);
    return null;
  }
}

export const metadata = { title: "Overview" };

export default async function DashboardPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/sign-in");
  }

  const firstName = user.name?.split(" ")[0] ?? user.email.split("@")[0] ?? "there";
  const isAdmin = user.role === Role.ADMIN;
  const [discord, birthdays, countdowns] = await Promise.all([
    loadDiscord(),
    loadBirthdays(),
    loadCountdowns(user.id, isAdmin),
  ]);

  return (
    <WorkspaceShell user={user} activeNav="overview" title="Dashboard">
      <LiveStats />
      <AutoRefresh />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card className="relative isolate overflow-hidden rounded-4xl border-0 bg-slate-950 text-white shadow-xl shadow-slate-950/10">
            <CardContent className="p-5 md:p-8">
              <LiveTimeWeather firstName={firstName} />
            </CardContent>
          </Card>

          <RightNow
            loaded={discord.loaded}
            today={todayKey()}
            voice={discord.loaded ? discord.voice : []}
            wordle={discord.loaded ? discord.wordle : null}
          />

          {discord.loaded ? <DiscordLeaderboards stats={discord.stats} /> : null}
        </div>

        <div className="min-w-0 space-y-6">
          <OnlineUsersCard
            currentUser={{
              id: user.id,
              name: user.name,
              email: user.email,
              avatarUrl: user.avatarUrl,
            }}
          />
          <PlaylistWidget discordId={user.discordId} />
          {countdowns ? (
            <CountdownsCard
              countdowns={countdowns.countdowns}
              userId={user.id}
              isAdmin={isAdmin}
              members={countdowns.members}
            />
          ) : (
            <CountdownsError />
          )}
          {birthdays ? <BirthdaysCard birthdays={birthdays} /> : null}
        </div>
      </div>
    </WorkspaceShell>
  );
}
