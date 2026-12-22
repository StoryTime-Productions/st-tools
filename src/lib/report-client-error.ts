/** Sends a browser-side error to the tracker. Fire and forget: a failed report must not break the page. */
export function reportClientError(error: Error): void {
  console.error(error);
  void fetch("/api/errors", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: error.message || String(error),
      stack: error.stack,
      route: window.location.pathname,
    }),
    keepalive: true,
  }).catch(() => {});
}
