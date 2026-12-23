import { clerkKey } from "~/data/backend";

/**
 * Accounts: optional, through Clerk, with follows kept in Convex. The app is fully usable
 * without one; then follows stay on the device. Signing in adds sync and is never a wall.
 *
 * Whether accounts exist at all is decided when the app is built (a Clerk key and a Convex
 * address are both configured), so each hook below is chosen once, here, and not on every call.
 */
export const accounts = clerkKey !== null;
