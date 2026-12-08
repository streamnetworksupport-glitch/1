/* ====================================================================
   playlist-core.js — shared by fetch-songs.js (Node) and the browser.
   Collects full-length songs from Audius (and optionally Jamendo),
   filters them, and builds the overlapping UTC schedule.
   ==================================================================== */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.PlaylistCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    /* ---------- small helpers ---------- */
    function seedFrom(str) {
        var h = 1779033703 ^ str.length;
        for (var i = 0; i < str.length; i++) {
            h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
            h = (h << 13) | (h >>> 19);
        }
        return h >>> 0;
    }

    function mulberry32(a) {
        return function () {
            a |= 0; a = (a + 0x6d2b79f5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function shuffle(arr, rng) {
        var a = arr.slice();
        for (var i = a.length - 1; i > 0; i--) {
            var j = Math.floor((rng || Math.random)() * (i + 1));
            var t = a[i]; a[i] = a[j]; a[j] = t;
        }
        return a;
    }

    function escapeRe(w) {
        return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function excludeRegex(words) {
        var w = (words || []).map(function (x) { return escapeRe(String(x).trim()); }).filter(Boolean);
        if (!w.length) return null;
        return new RegExp("(?:^|[^\\w])(?:" + w.join("|") + ")(?:$|[^\\w])", "i");
    }

    function limits(cfg) {
        return {
            min: Number(cfg.minDurationSeconds) || 150,
            max: Number(cfg.maxDurationSeconds) || 480,
            bad: excludeRegex(cfg.excludeTitleWords),
        };
    }

    /* ---------- Audius ---------- */
    // Docs: GET {host}/v1/tracks/trending?genre=&time=week|month|year|allTime&limit=
    //       GET {host}/v1/tracks/search?query=
    //       GET {host}/v1/tracks/{id}/stream?app_name=   (302 -> mp3, supports Range)
    function audiusUrl(host, job, appName, limit) {
        var base = host.replace(/\/+$/, "") + "/v1/tracks/";
        var app = "&app_name=" + encodeURIComponent(appName || "STREAM24");
        if (job.type === "search") return base + "search?query=" + encodeURIComponent(job.query) + "&limit=" + (limit || 50) + app;
        return base + "trending?time=" + encodeURIComponent(job.time || "week") +
            (job.genre ? "&genre=" + encodeURIComponent(job.genre) : "") + "&limit=" + (limit || 100) + app;
    }

    function normalizeAudius(t, cfg, host) {
        if (!t || !t.id) return null;
        var L = limits(cfg), a = cfg.audius || {};
        // gated / premium / removed / not streamable -> skip
        if (t.is_streamable === false || t.stream_conditions || t.is_delete || t.is_unlisted) return null;
        if (t.access && t.access.stream === false) return null;
        var blocked = (a.blockedGenres || []).map(function (g) { return String(g).toLowerCase(); });
        if (t.genre && blocked.indexOf(String(t.genre).toLowerCase()) > -1) return null;
        var d = Number(t.duration);
        if (!(d >= L.min && d <= L.max)) return null;
        var title = String(t.title || "").trim();
        if (!title || (L.bad && L.bad.test(title))) return null;
        var art = (t.artwork && (t.artwork["480x480"] || t.artwork["1000x1000"] || t.artwork["150x150"])) || "";
        return {
            id: "audius_" + t.id,
            provider: "Audius",
            title: title,
            artist: (t.user && (t.user.name || t.user.handle)) || "Unknown artist",
            duration: Math.round(d),
            art: art,
            link: t.permalink ? "https://audius.co" + t.permalink : "",
            url: host.replace(/\/+$/, "") + "/v1/tracks/" + encodeURIComponent(t.id) + "/stream?app_name=" + encodeURIComponent(a.appName || "STREAM24"),
        };
    }

    /* ---------- Jamendo (optional; needs a free client_id) ---------- */
    function jamendoUrl(clientId, tag, limit) {
        return "https://api.jamendo.com/v3.0/tracks/?client_id=" + encodeURIComponent(clientId) +
            "&format=json&limit=" + (limit || 100) + "&order=popularity_week&audioformat=mp31&include=musicinfo" +
            (tag ? "&tags=" + encodeURIComponent(tag) : "");
    }

    function normalizeJamendo(t, cfg) {
        if (!t || !t.id || !t.audio) return null;
        var L = limits(cfg);
        var d = Number(t.duration);
        if (!(d >= L.min && d <= L.max)) return null;
        var title = String(t.name || "").trim();
        if (!title || (L.bad && L.bad.test(title))) return null;
        return {
            id: "jamendo_" + t.id,
            provider: "Jamendo",
            title: title,
            artist: t.artist_name || "Unknown artist",
            duration: Math.round(d),
            art: t.image || t.album_image || "",
            link: t.shareurl || "",
            url: t.audio,
        };
    }

    /* ---------- collectors ---------- */
    // getJson(url) -> Promise<object>. Runs in batches so a browser can be fast and Node can be polite.
    async function inBatches(jobs, size, delayMs, fn) {
        var out = [];
        for (var i = 0; i < jobs.length; i += size) {
            var part = await Promise.all(jobs.slice(i, i + size).map(fn));
            part.forEach(function (p) { out = out.concat(p); });
            if (delayMs && i + size < jobs.length) await new Promise(function (r) { setTimeout(r, delayMs); });
        }
        return out;
    }

    async function collectAudius(cfg, getJson, opt) {
        opt = opt || {};
        var a = cfg.audius || {};
        var hosts = a.hosts && a.hosts.length ? a.hosts : ["https://api.audius.co"];
        var jobs = [];
        (opt.genres || a.genres || []).forEach(function (g) {
            (opt.times || a.timeRanges || ["week"]).forEach(function (t) { jobs.push({ type: "trending", genre: g, time: t }); });
        });
        (opt.searches || a.searches || []).forEach(function (q) { jobs.push({ type: "search", query: q }); });
        var hostIdx = 0;
        return inBatches(jobs, opt.concurrency || 1, opt.delayMs || 0, async function (job) {
            for (var k = 0; k < hosts.length; k++) {
                var host = hosts[(hostIdx + k) % hosts.length];
                try {
                    var res = await getJson(audiusUrl(host, job, a.appName, job.type === "search" ? 50 : 100));
                    var list = res && res.data;
                    if (Array.isArray(list)) {
                        hostIdx = (hostIdx + k) % hosts.length;
                        return list.map(function (t) { return normalizeAudius(t, cfg, host); }).filter(Boolean);
                    }
                } catch (e) { /* try the next host */ }
            }
            return [];
        });
    }

    async function collectJamendo(cfg, clientId, getJson, opt) {
        if (!clientId) return [];
        opt = opt || {};
        var tags = opt.tags || (cfg.jamendo && cfg.jamendo.tags) || [""];
        return inBatches(tags, opt.concurrency || 1, opt.delayMs || 0, async function (tag) {
            try {
                var res = await getJson(jamendoUrl(clientId, tag, 100));
                return ((res && res.results) || []).map(function (t) { return normalizeJamendo(t, cfg); }).filter(Boolean);
            } catch (e) { return []; }
        });
    }

    function dedupe(list) {
        var seen = {}, out = [];
        list.forEach(function (t) {
            if (!t || seen[t.id]) return;
            seen[t.id] = 1;
            out.push(t);
        });
        return out;
    }

    /* ---------- schedule with Live-DJ overlap ---------- */
    // Each song starts `xf` seconds before the previous one ends. The browser crossfades in
    // exactly that window, so every listener stays on the same UTC clock.
    function buildSchedule(pool, opt) {
        opt = opt || {};
        var xf = Math.max(0, Number(opt.xf) || 0), target = opt.target || 93600, rng = opt.rng || Math.random;
        if (!pool.length) return [];
        var out = [], order = shuffle(pool, rng), end = 0, guard = 0;
        // balance providers/artists a little: never play the same artist twice in a row
        while (end < target && guard++ < 100000) {
            if (!order.length) order = shuffle(pool, rng);
            var pick = 0;
            if (out.length && order.length > 1) {
                var last = out[out.length - 1].artist;
                for (var i = 0; i < Math.min(order.length, 8); i++) { if (order[i].artist !== last) { pick = i; break; } }
            }
            var s = order.splice(pick, 1)[0];
            var start = out.length ? Math.max(0, end - xf) : 0;
            end = start + s.duration;
            out.push({ id: s.id, provider: s.provider, title: s.title, artist: s.artist, duration: s.duration, art: s.art, link: s.link, url: s.url, start: start, end: end });
        }
        return out;
    }

    return {
        seedFrom: seedFrom,
        mulberry32: mulberry32,
        shuffle: shuffle,
        excludeRegex: excludeRegex,
        audiusUrl: audiusUrl,
        normalizeAudius: normalizeAudius,
        normalizeJamendo: normalizeJamendo,
        collectAudius: collectAudius,
        collectJamendo: collectJamendo,
        dedupe: dedupe,
        buildSchedule: buildSchedule,
    };
});
