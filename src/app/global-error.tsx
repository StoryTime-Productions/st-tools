"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/report-client-error";
import "./globals.css";

/** Last resort: replaces the whole page when the root layout itself fails, so it brings its own <html>. */
export default function GlobalError({ error }: { error: Error }) {
  useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="antialiased">
        <title>Something went wrong</title>
        <main role="alert" className="flex flex-col items-center gap-4 px-6 py-16 text-center">
          <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
          <p className="text-muted-foreground text-sm leading-6">Try again in a moment.</p>
          <Button type="button" className="max-md:h-11" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </main>
      </body>
    </html>
  );
}
