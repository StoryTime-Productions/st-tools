import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/get-current-user";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DiscordAccount } from "@/components/discord-account";
import { getDiscordMembers } from "@/lib/discord-members";
import { ProfileForm } from "./_components/profile-form";
import { AvatarForm } from "./_components/avatar-form";
import { AppearanceForm } from "./_components/appearance-form";
import { PomodoroPreferencesForm } from "./_components/pomodoro-preferences-form";
import { DiscordLink } from "./_components/discord-link";
import { HomeAddressForm } from "./_components/home-address-form";

export const metadata = { title: "Profile – Settings" };

export default async function ProfileSettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/sign-in");
  const discord = user.discordId ? await getDiscordMembers([user.discordId]) : null;

  const account = user.discordId ? discord?.get(user.discordId) : undefined;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight">Profile settings</h2>

        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Profile picture</CardTitle>
          </CardHeader>
          <CardContent>
            <AvatarForm avatarUrl={user.avatarUrl} displayName={user.name} />
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Display name</CardTitle>
          </CardHeader>
          <CardContent>
            <ProfileForm initialName={user.name} />
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Home address</CardTitle>
          </CardHeader>
          <CardContent>
            <HomeAddressForm
              initialAddress={user.homeAddress}
              initialLocated={user.homeLat !== null}
            />
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Discord</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <DiscordLink
              connected={Boolean(user.discordId)}
              status={!account ? "unknown" : account === "absent" ? "not-in-server" : "in-server"}
            >
              {discord ? <DiscordAccount id={user.discordId} lookup={discord} /> : null}
            </DiscordLink>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Appearance</CardTitle>
          </CardHeader>
          <CardContent>
            <AppearanceForm
              initialPrimaryColor={user.primaryColor}
              initialSecondaryColor={user.secondaryColor}
              initialBackgroundMode={user.backgroundMode}
              initialBackgroundColor={user.backgroundColor}
              initialBackgroundImageUrl={user.backgroundImageUrl}
              initialBackgroundImageStyle={user.backgroundImageStyle}
              initialBackgroundPatternScale={user.backgroundPatternScale}
              initialBackgroundImageOpacity={user.backgroundImageOpacity}
            />
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Pomodoro timer</CardTitle>
          </CardHeader>
          <CardContent>
            <PomodoroPreferencesForm
              initialWorkMin={user.pomodoroWorkMin}
              initialShortBreakMin={user.pomodoroShortBreakMin}
              initialLongBreakMin={user.pomodoroLongBreakMin}
            />
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Account information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Email</span>
              <span className="truncate">{user.email}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Role</span>
              <Badge variant={user.role === "ADMIN" ? "default" : "secondary"}>{user.role}</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Member since</span>
              <span>
                {user.createdAt.toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
