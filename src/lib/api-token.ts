import { createHash, randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** What a token may do. Routes name the scope they need; a token holds only the scopes it was made with. */
/** `hangouts:admin` is the owner at the keyboard: every hangout action, for any member. Admin owners only. */
export const API_SCOPES = ["hangouts:backfill", "hangouts:admin"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const TOKEN_PREFIX = "stt_";
export const DEFAULT_TOKEN_DAYS = 90;
const MAX_TOKEN_DAYS = 365;
/** lastUsedAt is written at most this often, so reads do not become writes. */
const TOUCH_EVERY_MS = 10 * 60 * 1000;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export interface IssuedToken {
  id: string;
  /** The plain token. It exists only here: only its hash is stored, so it cannot be shown again. */
  token: string;
  expiresAt: Date;
}

/** Makes a token for `userId`. The caller prints `token` once and drops it. */
export async function issueApiToken(input: {
  userId: string;
  name: string;
  scopes: readonly ApiScope[];
  days?: number;
  now?: Date;
}): Promise<IssuedToken> {
  const days = input.days ?? DEFAULT_TOKEN_DAYS;
  if (!Number.isInteger(days) || days < 1 || days > MAX_TOKEN_DAYS) {
    throw new Error(`Days must be a whole number from 1 to ${MAX_TOKEN_DAYS}`);
  }
  if (input.scopes.length === 0 || input.scopes.some((scope) => !API_SCOPES.includes(scope))) {
    throw new Error(`Scopes must be some of: ${API_SCOPES.join(", ")}`);
  }
  if (input.scopes.includes("hangouts:admin")) {
    const owner = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { role: true },
    });
    if (owner?.role !== "ADMIN") throw new Error("Only an admin can hold the admin scope");
  }
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date((input.now ?? new Date()).getTime() + days * 86_400_000);
  const row = await prisma.apiToken.create({
    data: {
      userId: input.userId,
      name: input.name,
      tokenHash: hashToken(token),
      prefix: token.slice(0, TOKEN_PREFIX.length + 6),
      scopes: [...input.scopes],
      expiresAt,
    },
    select: { id: true },
  });
  return { id: row.id, token, expiresAt };
}

export interface ApiCaller {
  tokenId: string;
  tokenName: string;
  userId: string;
  /** The owner, who every action in an admin call runs as. */
  user: User;
}

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

/**
 * Checks `Authorization: Bearer stt_...` against the stored hashes. A missing, unknown, revoked or
 * expired token all answer the same 401, so a caller learns nothing about which it was; a valid
 * token without the needed scope is a 403.
 */
export async function authenticateApi(
  request: Request,
  scope: ApiScope,
  now = new Date()
): Promise<{ caller: ApiCaller } | { response: NextResponse }> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token.startsWith(TOKEN_PREFIX)) return { response: unauthorized() };

  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      name: true,
      userId: true,
      scopes: true,
      expiresAt: true,
      revokedAt: true,
      lastUsedAt: true,
      user: true,
    },
  });
  if (!row || row.revokedAt || row.expiresAt <= now) return { response: unauthorized() };
  // Checked on every call, so demoting the owner switches the token off at once.
  const adminOnly = scope === "hangouts:admin" && row.user.role !== "ADMIN";
  if (!row.scopes.includes(scope) || adminOnly) {
    return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
    await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: now } });
  }
  return {
    caller: { tokenId: row.id, tokenName: row.name, userId: row.userId, user: row.user },
  };
}
