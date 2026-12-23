import { rowsOf } from "@bearing/domain/leaguepedia";
import { AGENT } from "../agent";
import { pause } from "../wait";

const WIKI = "https://lol.fandom.com/api.php";

/** The cookies of a signed-in session, kept while the backend's process lives. */
let session: { cookie: string; until: number } | undefined;

/** `a=1; b=2` out of an answer's Set-Cookie headers. */
function cookiesOf(response: Response, before = ""): string {
  const jar = new Map(
    before
      .split("; ")
      .filter(Boolean)
      .map((c) => [c.split("=")[0]!, c] as const),
  );
  // Where a runtime has no `getSetCookie`, the joined header is split at each cookie's start.
  const lines =
    response.headers.getSetCookie?.() ??
    (response.headers.get("set-cookie") ?? "").split(/,(?=\s*[^;,=\s]+=)/);
  for (const line of lines.filter(Boolean)) {
    const pair = line.split(";")[0]!;
    jar.set(pair.split("=")[0]!, pair);
  }
  return [...jar.values()].join("; ");
}

/**
 * Leaguepedia's own advice: Fandom limits Cargo questions from visitors who are not signed in
 * until they are all but impossible, so the jobs sign in with the bot password made for Kiming
 * (`LEAGUEPEDIA_BOT_USER`, `LEAGUEPEDIA_BOT_PASSWORD`; a read-only grant). Without them, or
 * when signing in fails, questions go out as before, without an account.
 */
async function signedIn(): Promise<string> {
  const user = process.env.LEAGUEPEDIA_BOT_USER;
  const password = process.env.LEAGUEPEDIA_BOT_PASSWORD;
  if (!user || !password) return "";
  if (session && session.until > Date.now()) return session.cookie;
  try {
    const first = await fetch(`${WIKI}?action=query&meta=tokens&type=login&format=json`, {
      headers: AGENT,
    });
    let cookie = cookiesOf(first);
    const token = ((await first.json()) as { query?: { tokens?: { logintoken?: string } } }).query
      ?.tokens?.logintoken;
    if (!token) return "";
    const login = await fetch(`${WIKI}?action=login&format=json`, {
      method: "POST",
      headers: { ...AGENT, Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ lgname: user, lgpassword: password, lgtoken: token }),
    });
    cookie = cookiesOf(login, cookie);
    const result = ((await login.json()) as { login?: { result?: string } }).login?.result;
    if (result !== "Success") return "";
    session = { cookie, until: Date.now() + 30 * 60_000 };
    return cookie;
  } catch {
    return "";
  }
}

/**
 * The rows of an answer; null when the wiki failed, which ends the run. Signed in where Kiming
 * has an account; told to wait all the same, this waits and asks again, longer each time.
 */
export async function ask<T>(url: string): Promise<T[] | null> {
  const cookie = await signedIn();
  const headers = cookie ? { ...AGENT, Cookie: cookie } : AGENT;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(url, { headers }).catch(() => null);
    if (!response?.ok) return null;
    const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    if (!body) return null;
    if (!body.error) return rowsOf<T>(body);
    if (body.error.code !== "ratelimited") return null;
    await pause(attempt * 6000);
  }
  return null;
}
