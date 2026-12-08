// ====================================================================
// STREAM 24 — SETTINGS (used by the browser AND by fetch-songs.js)
// ====================================================================
const RADIO_CONFIG = {
    stationName: "STREAM 24",

    // Your Kick channel (username or full URL). When it goes live the site switches to the
    // live video automatically, and back to music when it ends.
    // >>> CHANGE THIS <<<
    kickChannel: "streamnetwork24",
    liveCheckIntervalSeconds: 30,

    // RECOMMENDED: URL of your own Kick status Worker (kick-status-worker.js, setup in README).
    // Kick blocks browsers from reading its API directly, so this is what makes the automatic
    // switch to live work reliably. Leave "" to skip.  Example: "https://kick-status.yourname.workers.dev/"
    kickStatusUrl: "",

    // Kick sits behind Cloudflare and may refuse direct browser requests. If live detection
    // never works, point this at a small proxy you control (e.g. a Cloudflare Worker).
    // Use "{url}" for the encoded Kick API URL, or leave a "?url=" style prefix.
    kickApiProxies: [],

    // ---- Full songs only ----------------------------------------------
    minDurationSeconds: 150, // 2.5 min
    maxDurationSeconds: 480, // 8 min
    excludeTitleWords: [
        "teaser", "trailer", "shorts", "#short", "preview", "snippet", "sneak peek", "promo",
        "reaction", "karaoke", "tutorial", "behind the scenes", "slowed", "reverb", "sped up",
        "nightcore", "1 hour", "one hour", "hours", "hour mix", "dj mix", "megamix", "mixtape",
        "compilation", "playlist", "jukebox", "full album", "non stop", "nonstop", "live stream",
    ],

    // ---- Live-DJ crossfade ------------------------------------------------
    crossfadeSeconds: 3, // overlap between songs (also baked into radio-playlist.js)
    preCueSeconds: 6,    // next song is silently buffered this early

    // ---- Music source: AUDIUS (free, no API key, full songs, no ads) -------
    // https://docs.audius.co/api — please keep artist credit visible (the site does).
    audius: {
        appName: "STREAM24",
        hosts: ["https://api.audius.co", "https://discoveryprovider.audius.co"],
        // trending charts per genre ...
        genres: [
            "Electronic", "Pop", "Hip-Hop/Rap", "Rock", "Alternative", "R&B/Soul", "Latin", "World",
            "Reggae", "Funk", "Jazz", "Lo-Fi", "House", "Techno", "Ambient", "Folk", "Acoustic",
            "Country", "Blues", "Disco", "Soundtrack",
        ],
        timeRanges: ["week", "allTime"],
        // ... plus worldwide searches
        searches: [
            "afrobeats", "reggaeton", "k-pop", "bollywood", "sinhala", "j-pop",
            "french pop", "brazilian funk", "arabic pop", "amapiano",
        ],
        blockedGenres: ["Podcasts", "Audiobooks", "Spoken Word", "Comedy", "Kids"],
    },

    // ---- OPTIONAL second source: JAMENDO (free key from devportal.jamendo.com) ----
    // Put the key in the GitHub secret JAMENDO_CLIENT_ID (never in this file).
    // Check Jamendo's API terms: free use is for non-commercial projects.
    jamendo: {
        tags: ["pop", "electronic", "rock", "hiphop", "jazz", "world", "reggae", "lounge"],
    },

    // Show the song title + artist (and the "via Audius" credit) on the page and on the lock screen?
    // false = hidden. Audius asks apps to credit artists, so set true if you want it back.
    showTrackInfo: false,

    // When radio-playlist.js is empty (first deploy), the browser builds a playlist itself from
    // Audius charts so music plays right away. Seconds of schedule to build:
    localPlaylistSeconds: 36000,
};

if (typeof module !== "undefined" && module.exports) module.exports = RADIO_CONFIG;
if (typeof window !== "undefined") window.RADIO_CONFIG = RADIO_CONFIG;
