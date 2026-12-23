// A key pair for the alerts (`apps/web/convex/alerts.ts`), and the commands that put it on a
// Convex deployment. Nothing is written anywhere: the keys are printed once, to be set and then
// forgotten. A deployment keeps its pair for good, since a new one cuts off every device that
// said yes to the old one.
//
//   node scripts/make/alert-keys.mjs
//
// Run the printed commands in apps/web; add --prod to each for the production deployment.

import { generateVapidKeys } from "../../apps/web/convex/lib/alerts/push.ts";

const keys = await generateVapidKeys();
console.log(`npx convex env set KIMING_VAPID_PUBLIC_KEY ${keys.publicKey}
npx convex env set KIMING_VAPID_PRIVATE_KEY ${keys.privateKey}

# Optional: who the push services can reach about these alerts (a mailto: or https: address).
# Without it, the site's own address is given.
# npx convex env set KIMING_VAPID_SUBJECT mailto:you@example.org`);
