"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Pencil } from "lucide-react";
import { toast } from "sonner";
import { updateMemberAction } from "@/app/actions/admin";
import { AddressField } from "@/components/address-field";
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
import type { GeocodedAddress } from "@/lib/tomtom";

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
  const [address, setAddress] = useState(member.homeAddress ?? "");
  const [picked, setPicked] = useState<GeocodedAddress | null>(null);
  const addressRef = useRef<HTMLInputElement>(null);

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setError(null);
    setAddress(member.homeAddress ?? "");
    setPicked(null);
    setOpen(next);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await updateMemberAction({
        userId: member.id,
        name: String(form.get("name")),
        homeAddress: address,
        ...(picked && { position: { lat: picked.lat, lon: picked.lon } }),
        discordId: String(form.get("discordId")),
      }).catch(() => ({ error: "Couldn't save. Try again." }));
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
      toast.success("Member updated");
    });
  }

  // the action returns one message; its wording says which field it is about
  const badField = !error
    ? null
    : /discord/i.test(error)
      ? "discordId"
      : /address/i.test(error)
        ? "homeAddress"
        : /name/i.test(error)
          ? "name"
          : null;
  // take the keyboard to the field that was refused
  useEffect(() => {
    if (badField === "homeAddress") addressRef.current?.focus();
    else if (badField) document.getElementById(`${ids}-${badField}`)?.focus();
  }, [badField, ids, error]);

  const message = (
    <p id={`${ids}-error`} role="alert" className="text-destructive flex items-start gap-2 text-sm">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {error}
    </p>
  );

  const field = (name: "name" | "discordId", text: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`${ids}-${name}`}>{text}</Label>
      <Input
        id={`${ids}-${name}`}
        name={name}
        defaultValue={member[name] ?? ""}
        required={name === "name"}
        inputMode={name === "discordId" ? "numeric" : undefined}
        autoComplete="off"
        aria-invalid={badField === name ? true : undefined}
        aria-describedby={
          [name === "discordId" && `${ids}-hint`, badField === name && `${ids}-error`]
            .filter(Boolean)
            .join(" ") || undefined
        }
        className="max-sm:h-11"
      />
      {badField === name ? message : null}
      {name === "discordId" ? (
        <p id={`${ids}-hint`} className="text-muted-foreground text-xs">
          17 to 20 digits.
        </p>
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
      <DialogContent
        onEscapeKeyDown={(event) => {
          // with address suggestions open, Escape closes those, not the dialog
          if (document.activeElement?.getAttribute("aria-expanded") === "true")
            event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="break-words">Edit {label}</DialogTitle>
          <DialogDescription className="break-all">{member.email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {field("name", "Name")}
          <div className="space-y-1.5">
            <p aria-hidden="true" className="text-sm font-medium">
              Home address (optional)
            </p>
            <AddressField
              label="Home address (optional)"
              name="homeAddress"
              inputRef={addressRef}
              value={address}
              onChange={(next, match) => {
                setAddress(next);
                setPicked(match);
              }}
              aria-invalid={badField === "homeAddress" ? true : undefined}
              aria-describedby={badField === "homeAddress" ? `${ids}-error` : undefined}
            />
            {badField === "homeAddress" ? message : null}
          </div>
          {field("discordId", "Discord ID (optional)")}
          {error && !badField ? message : null}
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
