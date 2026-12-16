const CACHE_NAME = "coffee-lab-v18.53";

const APP_SHELL = [
    "/static/js/features/cold.js",
    "/static/icons/moka-iced.webp",
    "/",
    "/static/index.html",
    "/static/css/style.css?v=18.53",
    "/static/css/catalog.css?v=18.53",
    "/static/css/preparation.css?v=18.53",
    "/static/css/barista.css?v=18.53",
    "/static/css/components.css?v=18.53",
    "/static/css/responsive.css?v=18.53",
    "/static/css/design-system.css?v=18.53",
    "/static/js/app.js?v=18.53",
    "/static/js/features/calculator.js",
    "/static/js/shared/actions.js",
    "/static/js/features/auth.js",
    "/static/js/features/privacy.js",
    "/static/js/features/barista.js",
    "/static/js/features/moka.js",
    "/static/js/features/beverages.js",
    "/static/js/features/coffees.js",
    "/static/js/features/dashboard.js",
    "/static/js/features/onboarding.js",
    "/static/icons/moka-poses.png",
    "/static/js/features/extractions.js",
    "/static/js/features/guided.js",
    "/static/js/features/brew-steps.js",
    "/static/js/features/studio.js",
    "/static/js/features/community.js",
    "/static/js/features/discover.js",
    "/static/js/features/scan.js",
    "/static/js/features/label.js",
    "/static/js/features/label-table.js",
    "/static/js/shared/vendor.js",
    "/static/js/features/notifications.js",
    "/static/js/features/profile.js",
    "/static/js/features/recipes.js",
    "/static/js/features/sensory.js",
    "/static/js/features/session.js",
    "/static/js/features/share.js",
    "/static/js/features/stats.js",
    "/static/js/features/stock.js",
    "/static/js/features/theme.js",
    "/static/js/offline/cache.js",
    "/static/js/offline/offline.js",
    "/static/js/offline/pwa.js",
    "/static/js/offline/queue.js",
    "/static/js/router.js",
    "/static/js/shared/api.js",
    "/static/js/shared/photos.js",
    "/static/js/shared/state.js",
    "/static/js/shared/ui.js",
    "/static/manifest.json",
    "/static/icons/coffee-bean-32.png",
    "/static/icons/coffee-bean-180.png",
    "/static/icons/coffee-bean-192.png",
    "/static/icons/coffee-bean-512.png",
    "/static/icons/coffee-bean-maskable-512.png"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((cacheNames) =>
                Promise.all(
                    cacheNames
                        .filter(name => name.startsWith("coffee-lab-v") && name !== CACHE_NAME)
                        .map((cacheName) => caches.delete(cacheName))
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;

    if (request.method !== "GET") return;

    const url = new URL(request.url);

    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/health/")) return;

    if (url.pathname === "/static/manifest.json" || url.pathname === "/favicon.ico") {
        event.respondWith(installationResource(request, url.pathname === "/favicon.ico"
            ? "/static/icons/coffee-bean-32.png" : url.pathname));
        return;
    }

    if (request.mode === "navigate") {
        event.respondWith(installedAsset(request, "/static/index.html"));
        return;
    }
    if (APP_SHELL.includes(url.pathname + url.search)) {
        event.respondWith(installedAsset(request, request));
        return;
    }
    if (!url.pathname.startsWith("/static/")) return;
    event.respondWith(staleWhileRevalidate(request));
});

// Push messages have no payload. Store only opted-in due times, never coffee or user data.
function normalizeReminder(value) {
    return typeof value === "number" ? {time:value,due:value} : value;
}
const reminders = '/__cold_times__';
self.addEventListener('message', event => {
    if (event.data?.type !== 'cold-times') return;
    const dates = event.data.dates.map(normalizeReminder).filter(d=>Number.isFinite(d.time) && d.time>Date.now());
    event.waitUntil(caches.open('cold-reminders').then(cache =>
        cache.put(reminders, new Response(JSON.stringify(dates)))));
});
self.addEventListener("push", event => {
    event.waitUntil((async () => {
        let cold = false;
        let title = "Coffee Lab", body = "Há novidades na sua comunidade.";
        try {
            const cache = await caches.open('cold-reminders');
            const entry = await cache.match(reminders);
            const dates = entry ? (await entry.json()).map(normalizeReminder) : [];
            const now = Date.now();
            const pending = dates.filter(d=>d.time<=now+5000 && d.time>=now-300000);
            const future = dates.filter(d=>d.time>now+5000);
            if (future.length !== dates.length) await cache.put(reminders,new Response(JSON.stringify(future)));
            const final = pending.filter(d=>d.time===d.due);
            cold = pending.length>0;
            if (final.length) {
                title = "Moka · Hora de filtrar!";
                body = final.length===1 ? "Seu Cold Brew atingiu o tempo planejado." : final.length+" infusões prontas para filtrar.";
            } else if (cold) {
                title = "Moka · Cold Brew em infusão";
                body = pending.map(d=>{
                    const pct = Math.max(0,Math.min(99,Math.floor(100*(now-d.started)/(d.due-d.started))));
                    const mins = Math.max(1,Math.ceil((d.due-now)/60000));
                    return pct+'% · faltam '+Math.floor(mins/60)+'h '+(mins%60)+'min';
                }).join(' • ');
            }
        } catch {
            // Storage may be unavailable.
        }
        return self.registration.showNotification(title, {
            body,
            icon: cold ? "/static/icons/moka-iced.webp" : "/static/icons/coffee-bean-192.png",
            data: { action_url: cold ? "#/dashboard" : "#/inbox" },
            tag: cold ? "coffee-lab-cold" : "coffee-lab-community"
        });
    })());
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const actionUrl = event.notification.data?.action_url || "#/dashboard";
    const targetUrl = new URL("/", self.location.origin);
    targetUrl.hash = actionUrl.startsWith("#") ? actionUrl.slice(1) : actionUrl;

    event.waitUntil(
        clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if ("focus" in client) {
                    client.navigate(targetUrl.href);
                    return client.focus();
                }
            }
            return clients.openWindow(targetUrl.href);
        })
    );
});

self.addEventListener("message", (event) => {
    if (event.data?.type === "SKIP_WAITING") {
        self.skipWaiting();
    }
});

// Installation metadata must never fall back to the SPA document.
async function installationResource(request, fallbackPath) {
    const cache = await caches.open(CACHE_NAME);
    try {
        const response = await fetch(request, { cache: "no-cache" });
        if (response.ok) {
            await cache.put(fallbackPath, response.clone()).catch(() => {});
            return response;
        }
        return (await cache.match(fallbackPath)) || response;
    } catch {
        return (await cache.match(fallbackPath)) || Response.error();
    }
}

// The install step versions HTML and modules together. Never overwrite a
// working shell with a hosting provider's temporary startup document.
async function installedAsset(request, key) {
    try {
        const cache = await caches.open(CACHE_NAME);
        const hit = await cache.match(key);
        if (hit) return hit;
    } catch { /* Storage may be unavailable in private browsing. */ }
    return fetch(request);
}

async function staleWhileRevalidate(request) {
    const cache = await caches.open(CACHE_NAME);
    const cachedResponse = await cache.match(request);

    const networkResponsePromise = fetch(request)
        .then((response) => {
            if (response && response.ok && response.type === "basic") {
                cache.put(request, response.clone());
            }
            return response;
        })
        .catch(() => null);

    return cachedResponse || (await networkResponsePromise) || new Response(
        "Conteudo indisponivel offline.",
        {
            status: 503,
            headers: {
                "Content-Type": "text/plain; charset=utf-8"
            }
        }
    );
}
