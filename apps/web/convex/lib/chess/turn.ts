import type { MutationCtx } from "../../_generated/server";
import { digestOf, setDigest } from "../digests";

export const QUIET = "quiet:lichess";

export const BUSY = "busy:lichess";

export async function takeTurn(ctx: MutationCtx, span: number): Promise<boolean> {
  const now = Date.now();
  const quiet = await digestOf(ctx, QUIET);
  if (Number((quiet ?? "0").split(":")[0]) > now) return false;
  if (Number((await digestOf(ctx, BUSY)) ?? 0) > now) return false;
  await setDigest(ctx, BUSY, String(now + span));
  return true;
}
