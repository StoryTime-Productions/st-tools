import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

export type ErrorSource = "server" | "client";

const MAX_MESSAGE = 500;
const MAX_STACK = 4000;
const MAX_ROUTE = 200;

/** Numbers, UUIDs and hex ids change per request, so they are masked before fingerprinting. */
function normalizeMessage(message: string): string {
  return message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/\d+/g, "<n>");
}

/** First stack frame (not the message line), minus its line and column numbers. */
function topFrame(stack: string | undefined): string {
  const frame = stack?.split("\n").find((line) => line.trim().startsWith("at "));
  return frame ? frame.replace(/:\d+:\d+\)?$/, "").trim() : "";
}

/** Same bug, same fingerprint: the normalized message plus the top stack frame. */
export function fingerprintError(message: string, stack?: string): string {
  return createHash("sha256")
    .update(`${normalizeMessage(message)}|${topFrame(stack)}`)
    .digest("hex")
    .slice(0, 16);
}

export type ErrorReport = {
  source: ErrorSource;
  message: string;
  stack?: string;
  route?: string;
};

/**
 * Stores one error, or bumps the count of the row with the same fingerprint (and reopens it if it
 * was resolved, since it just happened again). Never throws: tracking must not cause an error.
 */
export async function recordError(report: ErrorReport): Promise<void> {
  try {
    const message = report.message.slice(0, MAX_MESSAGE);
    const stack = report.stack?.slice(0, MAX_STACK);
    const route = report.route?.slice(0, MAX_ROUTE);
    const fingerprint = fingerprintError(message, stack);
    await prisma.errorEvent.upsert({
      where: { fingerprint },
      create: { fingerprint, source: report.source, route, message, stack },
      update: { count: { increment: 1 }, lastSeenAt: new Date(), status: "open" },
    });
  } catch (error) {
    console.error("error tracking failed", error);
  }
}
