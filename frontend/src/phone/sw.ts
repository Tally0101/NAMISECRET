// Service worker for the phone page: shows NAMI's notifications (phone_push.py on the PC).
// Built to dist/phone-sw.js and served by the phone server at /phone-sw.js (scope "/").
// It caches nothing and fetches nothing: it only turns a push into a notification, and a tap on
// the notification into the open chat. Every push shows a notification (Safari revokes push
// permission from pages that receive pushes without showing one).

import { parsePush } from "./swPayload";

interface SwClient { url: string; focus(): Promise<unknown> }
interface SwScope {
  registration: { showNotification(title: string, options: Record<string, unknown>): Promise<void> };
  clients: { matchAll(o: { type: string; includeUncontrolled: boolean }): Promise<SwClient[]>; openWindow(url: string): Promise<unknown>; claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: string, cb: (e: any) => void): void; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const sw = self as unknown as SwScope;

sw.addEventListener("install", () => { void sw.skipWaiting(); });
sw.addEventListener("activate", (e) => { e.waitUntil(sw.clients.claim()); });

sw.addEventListener("push", (e) => {
  const p = parsePush(e.data ? e.data.text() : null);
  e.waitUntil(sw.registration.showNotification(p.title, {
    body: p.body, tag: p.tag, icon: "/phone-icon.svg", badge: "/phone-icon.svg", data: { url: p.url },
  }));
});

sw.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url: string = e.notification.data?.url ?? "/";
  e.waitUntil(sw.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => new URL(c.url).pathname === "/");
    return open ? open.focus() : sw.clients.openWindow(url);
  }));
});
