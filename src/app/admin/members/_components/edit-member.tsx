"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { updateMemberAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface MemberDetails {
  id: string;
  email: string;
  name: string | null;
  homeAddress: string | null;
  discordId: string | null;
}

export function EditMember({ member }: { member: MemberDetails }) {
  const ids = useId();
  const router = useRouter();
  const label = member.name ?? member.email;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setError(null);
    setOpen(next);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await updateMemberAction({
        userId: member.id,
        name: String(form.get("name")),
        homeAddress: String(form.get("homeAddress")),
        discordId: String(form.get("discordId")),
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
      toast.success("Member updated");
    });
  }

  const field = (name: "name" | "homeAddress" | "discordId", text: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`${ids}-${name}`}>{text}</Label>
      <Input
        id={`${ids}-${name}`}
        name={name}
        defaultValue={member[name] ?? ""}
        required={name === "name"}
        inputMode={name === "discordId" ? "numeric" : undefined}
        autoComplete="off"
        className="max-sm:h-11"
      />
      {name === "discordId" ? (
        <p className="text-muted-foreground text-xs">17 to 20 digits.</p>
      ) : null}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-9 max-sm:size-11"
          aria-label={`Edit ${label}`}
          title="Edit"
        >
          <Pencil aria-hidden="true" className="size-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit member</DialogTitle>
          <DialogDescription className="break-all">{member.email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {field("name", "Name")}
          {field("homeAddress", "Home address (optional)")}
          {field("discordId", "Discord ID (optional)")}
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="max-sm:h-11"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" className="max-sm:h-11" disabled={isPending}>
              {isPending ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
