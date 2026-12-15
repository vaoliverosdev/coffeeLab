const CACHE_NAME = "coffee-lab-v18.45";

const APP_SHELL = [
    "/static/js/features/cold.js",
    "/static/icons/moka-iced.webp",
    "/",
    "/static/index.html",
    "/static/css/style.css?v=18.45",
    "/static/css/catalog.css?v=18.45",
    "/static/css/preparation.css?v=18.45",
    "/static/css/barista.css?v=18.45",
    "/static/css/components.css?v=18.45",
    "/static/css/responsive.css?v=18.45",
    "/static/js/app.js?v=18.45",
    "/static/js/features/calculator.js",
    "/static/js/shared/actions.js",
    "/static/js/features/auth.js",
    "/static/js/features/privacy.js",
    "/static/js/features/barista.js",
    "/static/js/features/beverages.js",
    "/static/js/features/coffees.js",
    "/static/js/features/dashboard.js",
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
                        .filter((cacheName) => cacheName !== CACHE_NAME)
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
    if (url.pathname.startsWith("/api/")) return;

    if (url.pathname === "/static/manifest.json" || url.pathname === "/favicon.ico") {
        event.respondWith(installationResource(request, url.pathname === "/favicon.ico"
            ? "/static/icons/coffee-bean-32.png" : url.pathname));
        return;
    }

    if (request.mode === "navigate") {
        // Avoid waiting for a sleeping backend when the installed shell is available.
        const cached = caches.open(CACHE_NAME).then(cache => cache.match("/static/index.html"));
        const online = networkFirst(request, "/static/index.html");
        event.waitUntil(online.then(() => undefined));
        const timeout = new Promise(resolve => setTimeout(resolve, 1400));
        event.respondWith(Promise.race([online, timeout.then(() => cached)]).then(r => r || online));
        return;
    }

    event.respondWith(staleWhileRevalidate(request));
});

// Push messages have no payload. Store only opted-in due times, never coffee or user data.
const reminders = '/__cold_times__';
self.addEventListener('message', event => {
    if (event.data?.type !== 'cold-times') return;
    const dates = event.data.dates.filter(date=>Number.isFinite(date) && date>Date.now());
    event.waitUntil(caches.open(CACHE_NAME).then(cache =>
        cache.put(reminders, new Response(JSON.stringify(dates)))));
});
self.addEventListener("push", event => {
    event.waitUntil((async () => {
        let cold = false;
        try {
            const cache = await caches.open(CACHE_NAME);
            const entry = await cache.match(reminders);
            const dates = entry ? await entry.json() : [];
            const future = dates.filter(date=>date>Date.now()+5000);
            cold = future.length < dates.length;
            if (cold) await cache.put(reminders, new Response(JSON.stringify(future)));
        } catch {
            // Private browsing or unavailable storage must not suppress a push.
        }
        return self.registration.showNotification(cold ? "Moka · Hora de filtrar!" : "Coffee Lab", {
            body: cold ? "Seu Cold Brew atingiu o tempo planejado." : "Há novidades na sua comunidade.",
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

async function networkFirst(request, fallbackPath) {
    const cache = await caches.open(CACHE_NAME);

    try {
        const response = await fetch(request);
        if (response && response.ok) {
            if (new URL(request.url).pathname === "/") await cache.put(fallbackPath, response.clone()).catch(() => {});
        }
        return response;
    } catch {
        return (
            (await cache.match(request)) ||
            (await cache.match(fallbackPath)) ||
            (await cache.match("/"))
        );
    }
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
