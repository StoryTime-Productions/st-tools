"use client";

import { useRef, useState, useTransition } from "react";
import { Role } from "@prisma/client";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { updateUserRoleAction } from "@/app/actions/admin";

interface RoleSelectProps {
  userId: string;
  /** Who the row is about, used for the accessible name and the admin confirmation */
  label: string;
  currentRole: Role;
  /** Prevent self-demotion — the currently logged-in admin's id */
  currentUserId: string;
}

export function RoleSelect({ userId, label, currentRole, currentUserId }: RoleSelectProps) {
  const [isPending, startTransition] = useTransition();
  const [role, setRole] = useState<Role>(currentRole);
  const [confirm, confirmDialog] = useConfirm();
  const trigger = useRef<HTMLButtonElement>(null);

  if (userId === currentUserId) {
    return (
      <div className="w-32 whitespace-normal">
        <p className="text-sm">{currentRole === Role.ADMIN ? "Admin" : "Member"}</p>
        <p className="text-muted-foreground text-xs">You can&apos;t change your own role</p>
      </div>
    );
  }

  async function handleChange(value: string) {
    const nextRole = value as Role;
    if (nextRole === role) {
      return;
    }

    const promoting = nextRole === Role.ADMIN;
    const confirmed = await confirm(
      promoting
        ? "Admins can change other members' roles and access."
        : "They will no longer be able to manage members or roles.",
      {
        title: promoting ? `Make ${label} an admin?` : `Remove ${label}'s admin access?`,
        confirmLabel: promoting ? "Make admin" : "Remove admin",
        destructive: !promoting,
        // focus was on an option of a list that has already closed
        returnFocusTo: () => trigger.current,
      }
    );
    if (!confirmed) {
      return;
    }

    startTransition(async () => {
      const result = await updateUserRoleAction(userId, nextRole).catch(() => ({
        error: "Couldn't change the role. Try again.",
      }));
      if ("error" in result) {
        toast.error(result.error);
      } else {
        setRole(nextRole);
        toast.success(`${label} is now ${promoting ? "an admin" : "a member"}`);
      }
    });
  }

  return (
    <>
      <Select value={role} onValueChange={handleChange} disabled={isPending}>
        <SelectTrigger ref={trigger} className="w-28 max-sm:h-11" aria-label={`Role for ${label}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={Role.ADMIN}>Admin</SelectItem>
          <SelectItem value={Role.MEMBER}>Member</SelectItem>
        </SelectContent>
      </Select>
      {confirmDialog}
    </>
  );
}
