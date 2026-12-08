/* ====================================================================
   kick-status-worker.js — tells your site whether your Kick channel is live.

   WHY: Kick blocks browsers on other websites from reading its API, so a plain web page can't
   tell if you are live. This tiny Cloudflare Worker asks Kick's OFFICIAL API (server-side) and
   answers your site with { live: true|false } plus CORS headers.

   SETUP (about 5 minutes, free):
   1. kick.com -> Settings -> Developer -> create an app. Copy the Client ID and Client Secret.
   2. dash.cloudflare.com -> Workers & Pages -> Create -> Worker -> paste this file -> Deploy.
   3. Worker -> Settings -> Variables and Secrets, add:
        KICK_CLIENT_ID      (secret)
        KICK_CLIENT_SECRET  (secret)
        KICK_SLUG           (text)  your channel name, e.g. mychannel
        ALLOWED_ORIGIN      (text)  your site, e.g. https://yourname.github.io   (or * while testing)
   4. Copy the Worker URL into config.js:  kickStatusUrl: "https://kick-status.yourname.workers.dev/"
   ==================================================================== */

let cachedToken = { value: "", expires: 0 };

async function getToken(env, force) {
    if (!force && cachedToken.value && Date.now() < cachedToken.expires) return cachedToken.value;
    const res = await fetch("https://id.kick.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "client_credentials",
            client_id: env.KICK_CLIENT_ID,
            client_secret: env.KICK_CLIENT_SECRET,
        }),
    });
    if (!res.ok) throw new Error("token request failed: HTTP " + res.status);
    const j = await res.json();
    cachedToken = { value: j.access_token, expires: Date.now() + Math.max(60, (j.expires_in || 3600) - 300) * 1000 };
    return cachedToken.value;
}

async function readChannel(slug, env) {
    for (let attempt = 0; attempt < 2; attempt++) {
        const token = await getToken(env, attempt > 0);
        const res = await fetch("https://api.kick.com/public/v1/channels?slug=" + encodeURIComponent(slug), {
            headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        });
        if (res.status === 401 && attempt === 0) continue; // token expired: fetch a new one and retry once
        if (!res.ok) throw new Error("channels request failed: HTTP " + res.status);
        const j = await res.json();
        return (j && j.data && j.data[0]) || {};
    }
    return {};
}

export default {
    async fetch(request, env, ctx) {
        const origin = request.headers.get("Origin") || "";
        const allowed = env.ALLOWED_ORIGIN || "*";
        const cors = {
            "Access-Control-Allow-Origin": allowed === "*" ? "*" : allowed,
            "Access-Control-Allow-Methods": "GET, OPTIONS",
            Vary: "Origin",
        };
        const send = (obj, status, extra) =>
            new Response(JSON.stringify(obj), {
                status: status || 200,
                headers: Object.assign({ "Content-Type": "application/json" }, cors, extra || {}),
            });

        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
        if (allowed !== "*" && origin && origin !== allowed) return send({ error: "origin not allowed" }, 403);

        const url = new URL(request.url);
        const slug = String(url.searchParams.get("slug") || env.KICK_SLUG || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
        if (!slug) return send({ error: "missing slug" }, 400);

        // 15-second edge cache: many visitors, one Kick request
        const cache = caches.default;
        const key = new Request("https://kick-status.invalid/" + slug);
        const hit = await cache.match(key);
        if (hit) return new Response(hit.body, { status: hit.status, headers: Object.assign({}, Object.fromEntries(hit.headers), cors) });

        try {
            const ch = await readChannel(slug, env);
            const live = !!((ch.stream && ch.stream.is_live) || ch.is_live);

            const resp = send({ live, title: ch.stream_title || "" }, 200, { "Cache-Control": "public, max-age=15" });
            ctx.waitUntil(cache.put(key, resp.clone()));
            return resp;
        } catch (e) {
            return send({ error: String((e && e.message) || e) }, 502);
        }
    },
};
