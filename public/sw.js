// Push-only service worker: deliberately no offline caching.

// Payload from app/api/cron/reminders/route.js: { title, body, url }.
self.addEventListener("push", (event) => {
  let data = { title: "Bloom", body: "Ada pengingat baru buat kamu.", url: "/dashboard" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // Non-JSON payload: keep the defaults rather than drop the notification.
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/dashboard" },
    })
  );
});

// Focus an open Bloom tab if there is one, else open a new window.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/dashboard";
  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of allClients) {
        if (client.url.includes(targetUrl) && "focus" in client) return client.focus();
      }
      if (allClients.length > 0 && "focus" in allClients[0]) {
        await allClients[0].focus();
        return allClients[0].navigate ? allClients[0].navigate(targetUrl) : undefined;
      }
      return self.clients.openWindow(targetUrl);
    })()
  );
});
