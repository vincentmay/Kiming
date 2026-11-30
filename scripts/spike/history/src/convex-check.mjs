// Quick check of the local backend: first rows and the test player's side count.
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference as f } from "convex/server";
const c = new ConvexHttpClient("http://127.0.0.1:3250");
try {
  console.log(JSON.stringify(await c.query(f("chess:counts"), {})).slice(0, 300));
  console.log("sides for test player", (await c.query(f("chess:playerAll"), { p: 34003 })).length);
} catch (e) {
  console.log("ERR", String(e).slice(0, 300));
}
