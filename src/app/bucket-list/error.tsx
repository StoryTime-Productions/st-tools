"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/report-client-error";

export default function BucketListError({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();

  useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-center gap-4 px-6 py-16 text-center">
      <div className="bg-muted flex size-14 items-center justify-center rounded-2xl">
        <AlertTriangle aria-hidden="true" className="text-muted-foreground size-7" />
      </div>
      <h2 className="text-xl font-semibold tracking-tight">Couldn&apos;t load Touching Grass</h2>
      <p className="text-muted-foreground max-w-md text-sm leading-6">
        Something went wrong on our side. Try again in a moment.
      </p>
      <Button
        type="button"
        // the page failed on the server: fetch it again, then drop the error
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
      >
        Try again
      </Button>
    </div>
  );
}
