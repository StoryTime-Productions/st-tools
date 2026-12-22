/**
 * Make or revoke an API token (the plain token is printed once; only its hash is stored).
 *
 *   pnpm api-token create --email you@example.com --name "Claude" [--days 90] [--scope backfill|admin]
 *     backfill: add past hangouts only. admin: every hangout action as the owner (owner must be an admin).
 *   pnpm api-token list --email you@example.com
 *   pnpm api-token revoke --id <token id>
 *
 * DATABASE_URL comes from .env, so check which database it points at before running.
 */
import { API_SCOPES, DEFAULT_TOKEN_DAYS, issueApiToken } from "../src/lib/api-token";
import { prisma } from "../src/lib/prisma";

function flag(name: string) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
}

async function main() {
  const command = process.argv[2];
  if (command === "create") {
    const email = flag("email");
    const name = flag("name");
    if (!email || !name) throw new Error('create needs --email and --name "..."');
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new Error(`No member with email ${email}`);
    const days = flag("days") ? Number(flag("days")) : DEFAULT_TOKEN_DAYS;
    const scope = API_SCOPES.find((known) => known === `hangouts:${flag("scope") ?? "backfill"}`);
    if (!scope) throw new Error("--scope must be backfill or admin");
    const issued = await issueApiToken({ userId: user.id, name, scopes: [scope], days });
    console.log(
      `Token ${issued.id} "${name}" for ${email}, expires ${issued.expiresAt.toISOString()}`
    );
    console.log(`Scope: ${scope}. Shown once, store it now:\n`);
    console.log(issued.token);
  } else if (command === "list") {
    const email = flag("email");
    const rows = await prisma.apiToken.findMany({
      where: email ? { user: { email } } : {},
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        prefix: true,
        expiresAt: true,
        revokedAt: true,
        lastUsedAt: true,
      },
    });
    for (const row of rows) {
      const state = row.revokedAt ? "revoked" : row.expiresAt <= new Date() ? "expired" : "active";
      console.log(
        `${row.id}  ${row.prefix}…  ${state}  "${row.name}"  last used ${row.lastUsedAt?.toISOString() ?? "never"}`
      );
    }
  } else if (command === "revoke") {
    const id = flag("id");
    if (!id) throw new Error("revoke needs --id");
    await prisma.apiToken.update({ where: { id }, data: { revokedAt: new Date() } });
    console.log(`Revoked ${id}`);
  } else {
    throw new Error("Usage: api-token create|list|revoke (see the header of this file)");
  }
}

main()
  .catch((error) => {
    console.error(String(error instanceof Error ? error.message : error));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
