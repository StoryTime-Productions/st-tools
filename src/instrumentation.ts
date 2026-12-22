import type { Instrumentation } from "next";

/** Next calls this for every uncaught server error (render, route handler, server action). */
export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordError } = await import("@/lib/error-events");
  const err = error as Error;
  await recordError({
    source: "server",
    message: err.message || String(error),
    stack: err.stack,
    route: `${request.method} ${request.path}`,
  });
};
