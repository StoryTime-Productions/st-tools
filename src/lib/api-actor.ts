import { AsyncLocalStorage } from "node:async_hooks";
import type { User } from "@prisma/client";

/**
 * Who the current request acts as when it came in through an API token instead of a browser
 * session. Only the admin API routes set it, after the token passed its checks; a browser request
 * never has a store, so `getCurrentUser` falls through to the session as before.
 */
interface Acting {
  user: User;
  /** Shown on every timeline entry the call writes, e.g. `API token "Claude"`. */
  via: string;
}

const store = new AsyncLocalStorage<Acting>();

/** Runs `fn` with every server action inside it acting as `user`. */
export const runAs = <T>(user: User, via: string, fn: () => Promise<T>) =>
  store.run({ user, via }, fn);

export const actingAs = () => store.getStore();
