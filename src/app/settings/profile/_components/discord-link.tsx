"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { connectDiscordAction, disconnectDiscordAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";

export function DiscordLink({
  connected,
  status = "in-server",
  children,
}: {
  connected: boolean;
  /** What the server lookup said; "unknown" when it couldn't load. */
  status?: "in-server" | "not-in-server" | "unknown";
  /** The connected account, shown beside the button. */
  children?: React.ReactNode;
}) {
  const [isPending, startTransition] = useTransition();

  function run(action: typeof connectDiscordAction, message?: string) {
    startTransition(async () => {
      const result = await action();
      if ("error" in result) {
        toast.error(result.error);
      } else if (message) {
        toast.success(message);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {connected ? (
          <>
            {children}
            <Button
              type="button"
              variant="outline"
              className="ml-auto max-sm:h-11"
              disabled={isPending}
              onClick={() => run(disconnectDiscordAction, "Discord disconnected")}
            >
              Disconnect
            </Button>
          </>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              Connect your Discord account so st-bot can message you.
            </p>
            <Button
              type="button"
              className="max-sm:h-11"
              disabled={isPending}
              onClick={() => run(connectDiscordAction)}
            >
              Connect Discord
            </Button>
          </>
        )}
      </div>
      {connected && status !== "unknown" ? (
        <p className="border-border/60 text-muted-foreground flex items-center gap-2 border-t pt-3 text-xs">
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${status === "in-server" ? "bg-emerald-500" : "bg-amber-500"}`}
          />
          {status === "in-server"
            ? "Connected. st-bot can message you on Discord."
            : "Join the Discord server so st-bot can message you."}
        </p>
      ) : null}
    </div>
  );
}
