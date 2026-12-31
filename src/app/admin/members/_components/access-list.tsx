"use client";

import { useRef, useState, useTransition } from "react";
import { AlertCircle, Link2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { addAllowedEmailAction, removeAllowedEmailAction } from "@/app/actions/allowed-emails";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface PendingInvite {
  email: string;
  /** Already formatted on the server, e.g. "Dec 3". */
  added: string;
  addedBy: string | null;
}

export function AccessList({ pending }: { pending: PendingInvite[] }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [confirm, confirmDialog] = useConfirm();
  const input = useRef<HTMLInputElement>(null);

  function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await addAllowedEmailAction(value).catch(() => ({
        error: "Couldn't add that email. Try again.",
      }));
      if ("error" in result) {
        setError(result.error);
        input.current?.focus();
        return;
      }
      toast.success(`${value.trim().toLowerCase()} can now sign up`);
      setValue("");
      input.current?.focus();
    });
  }

  async function handleCopy(email: string) {
    const url = `${window.location.origin}/auth/sign-up`;
    try {
      await navigator.clipboard.writeText(`Join us on St-tools. Sign up with ${email}: ${url}`);
      toast.success("Invite copied");
    } catch {
      toast.error(`Couldn't copy. Send them this link: ${url}`);
    }
  }

  async function handleRemove(entry: PendingInvite) {
    const ok = await confirm(`${entry.email} will no longer be able to create an account.`, {
      title: "Remove from the list",
      confirmLabel: "Remove",
      destructive: true,
      // the row that asked can be gone by the time the dialog closes
      returnFocusTo: () => input.current,
    });
    if (!ok) return;
    const result = await removeAllowedEmailAction(entry.email).catch(() => ({
      error: "Couldn't remove that email. Try again.",
    }));
    if ("error" in result) {
      toast.error(result.error);
      return;
    }
    toast.success("Removed from the list");
    // the dialog hands focus back to a row that is about to disappear; keep the keyboard user in the form
    input.current?.focus();
  }

  return (
    <>
      <section aria-labelledby="invite-heading" className="space-y-3 p-6">
        <div className="space-y-1">
          <h2 id="invite-heading" className="font-semibold">
            Invite someone
          </h2>
          <p className="text-muted-foreground text-sm">
            Only listed emails can create an account. Once someone joins, their email can&apos;t be
            removed here.
          </p>
        </div>
        <form onSubmit={handleAdd} className="space-y-2" noValidate>
          <Label htmlFor="allowed-email">Email</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="allowed-email"
              ref={input}
              type="email"
              inputMode="email"
              autoComplete="off"
              placeholder="name@example.com"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "allowed-email-error" : undefined}
              className="max-sm:h-11 sm:max-w-sm"
            />
            <Button type="submit" disabled={isPending} className="max-sm:h-11">
              {isPending ? "Adding..." : "Add email"}
            </Button>
          </div>
          {error ? (
            <p
              id="allowed-email-error"
              role="alert"
              className="text-destructive flex items-start gap-2 text-sm"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {error}
            </p>
          ) : null}
        </form>
      </section>

      {pending.length > 0 ? (
        <section
          aria-labelledby="pending-heading"
          className="border-border/60 space-y-3 border-t p-6"
        >
          <h2 id="pending-heading" className="font-semibold">
            Not joined yet ({pending.length})
          </h2>
          <ul className="space-y-2">
            {pending.map((entry) => (
              <li
                key={entry.email}
                className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2"
              >
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-sm font-medium break-all">{entry.email}</p>
                  <p className="text-muted-foreground text-xs">
                    Added {entry.added}
                    {entry.addedBy ? ` by ${entry.addedBy}` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="max-sm:h-11"
                  aria-label={`Copy invite for ${entry.email}`}
                  onClick={() => void handleCopy(entry.email)}
                >
                  <Link2 className="size-4" aria-hidden="true" />
                  Copy invite
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="max-sm:size-11"
                  aria-label={`Remove ${entry.email}`}
                  onClick={() => void handleRemove(entry)}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {confirmDialog}
    </>
  );
}
