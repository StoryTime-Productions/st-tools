"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateHomeAddressAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { AddressField } from "@/components/address-field";
import type { GeocodedAddress } from "@/lib/tomtom";

export function HomeAddressForm({
  initialAddress,
  initialLocated,
}: {
  initialAddress: string | null;
  initialLocated: boolean;
}) {
  const [value, setValue] = useState(initialAddress ?? "");
  const [saved, setSaved] = useState({ address: initialAddress, located: initialLocated });
  const [picked, setPicked] = useState<GeocodedAddress | null>(null);
  const [isPending, startTransition] = useTransition();
  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await updateHomeAddressAction(
        value,
        picked ? { lat: picked.lat, lon: picked.lon } : undefined
      ).catch(() => ({ error: "Couldn't save the address. Try again." }));
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      setSaved(result);
      setValue(result.address ?? "");
      setPicked(null);
      toast.success(result.address ? "Home address saved" : "Home address cleared");
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-2">
        <AddressField
          label="Home address"
          value={value}
          onChange={(next, match) => {
            setValue(next);
            setPicked(match);
          }}
        />
        {picked ? <p className="text-sm break-words">Selected: {picked.address}</p> : null}
        <p className="text-muted-foreground text-xs">
          Visible to the team for hangout carpools. Leave empty to remove it.
        </p>
      </div>
      {saved.address ? (
        <p className="text-sm">
          Saved as: {saved.address}
          {saved.located ? null : (
            <span className="text-muted-foreground">
              {" "}
              · couldn&apos;t locate it on the map, so drive times can&apos;t be computed for it
            </span>
          )}
        </p>
      ) : null}
      <Button type="submit" disabled={isPending}>
        {isPending ? "Saving…" : "Save address"}
      </Button>
    </form>
  );
}
