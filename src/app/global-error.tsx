"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/report-client-error";

/** Last resort: replaces the whole page when the root layout itself fails, so it brings its own <html>. */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui", textAlign: "center", padding: "4rem 1.5rem" }}>
        <h2>Something went wrong</h2>
        <p>Try again in a moment.</p>
        <button type="button" onClick={reset}>
          Try again
        </button>
      </body>
    </html>
  );
}
