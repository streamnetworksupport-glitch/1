// ====================================================================
// fetch-songs.js — daily playlist generator (Node 20+, NO dependencies, NO API key)
//   Source 1: Audius   (always)
//   Source 2: Jamendo  (only if the JAMENDO_CLIENT_ID environment variable is set)
// Output: radio-playlist.js -> const RADIO_PLAYLIST = [...];
// If nothing could be fetched the existing radio-playlist.js is left untouched.
// ====================================================================
const fs = require("fs");
const path = require("path");
const CONFIG = require("./config.js");
const Core = require("./playlist-core.js");

const OUTPUT = path.join(__dirname, "radio-playlist.js");
const TARGET_SECONDS = 93600; // 26 h buffer
const MIN_TRACKS = 40;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json", "User-Agent": "stream24-playlist-bot" } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
}

// Audius answers 404 "track audio is unavailable" for some tracks — drop them up front.
async function verifyStreams(pool) {
    const kept = [];
    let bad = 0, unknown = 0;
    for (let i = 0; i < pool.length; i += 8) {
        const batch = pool.slice(i, i + 8);
        const res = await Promise.all(batch.map(async (t) => {
            if (t.provider !== "Audius") return true;
            try {
                const r = await fetch(t.url + "&no_redirect=true", { signal: AbortSignal.timeout(10000) });
                if (r.ok) return true;
                if (r.status === 404 || r.status === 403 || r.status === 410) return false;
                return null;
            } catch (_) { return null; }
        }));
        res.forEach((r, k) => { if (r === false) bad++; else { if (r === null) unknown++; kept.push(batch[k]); } });
        await sleep(250);
    }
    console.log(`[verify] ${pool.length} checked: ${bad} unavailable, ${unknown} unknown`);
    if (unknown > pool.length * 0.5 || kept.length < MIN_TRACKS) {
        console.warn("[verify] could not verify reliably; keeping the unverified pool.");
        return pool;
    }
    return kept;
}

async function main() {
    let pool = [];

    try {
        const audius = await Core.collectAudius(CONFIG, getJson, { concurrency: 2, delayMs: 700 });
        console.log(`[audius] ${audius.length} usable songs`);
        pool = pool.concat(audius);
    } catch (e) { console.warn("[audius] failed:", e.message); }

    const jKey = process.env.JAMENDO_CLIENT_ID;
    if (jKey) {
        try {
            const j = await Core.collectJamendo(CONFIG, jKey, getJson, { concurrency: 2, delayMs: 700 });
            console.log(`[jamendo] ${j.length} usable songs`);
            pool = pool.concat(j);
        } catch (e) { console.warn("[jamendo] failed:", e.message); }
    } else {
        console.log("[jamendo] skipped (no JAMENDO_CLIENT_ID)");
    }

    pool = Core.dedupe(pool);
    if (pool.length === 0) {
        console.warn("No songs found. Keeping the existing radio-playlist.js untouched.");
        return; // exit 0 so the workflow does not fail
    }

    pool = await verifyStreams(pool);

    // Same seed for the whole UTC day => reproducible; different every day.
    const day = new Date().toISOString().slice(0, 10);
    const schedule = Core.buildSchedule(pool, {
        xf: CONFIG.crossfadeSeconds,
        target: TARGET_SECONDS,
        rng: Core.mulberry32(Core.seedFrom(day)),
    });
    fs.writeFileSync(OUTPUT, "const RADIO_PLAYLIST = " + JSON.stringify(schedule, null, 1) + ";\n", "utf8");
    console.log(`Wrote ${schedule.length} slots (${pool.length} unique songs, ${schedule[schedule.length - 1].end}s) to radio-playlist.js`);
}

main().catch((e) => { console.error("Unexpected error:", e); console.warn("Existing radio-playlist.js preserved."); });
