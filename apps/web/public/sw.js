// Kiming's service worker. It is registered only when someone switches alerts on for this device
// (src/viewer/alerts.ts), shows the alerts Convex sends (convex/alerts.ts), and opens the match on a
// tap. It keeps nothing: the app works as it does without it. It must always be served fresh,
// so it is never given a long-lived cache rule (see _headers).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = event.data ? event.data.json() : {};
  } catch {
    alert = {};
  }
  const title = typeof alert.title === "string" ? alert.title : "Kiming";
  // Only a place in the app itself is opened.
  const path = typeof alert.path === "string" && /^\/(?!\/)/.test(alert.path) ? alert.path : "/";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof alert.body === "string" ? alert.body : "",
      icon: "/icon-192.png",
      badge: "/icon-monochrome-512.png",
      lang: "en",
      // The same match keeps one notification: "is live" replaces "starts in 15 min".
      ...(typeof alert.tag === "string" ? { tag: alert.tag, renotify: true } : {}),
      data: { path },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.path ?? "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      // A tab of the app that is open already is brought forward and taken to the match.
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of open)
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url).catch(() => undefined);
          return;
        }
      await self.clients.openWindow(url);
    })(),
  );
});
