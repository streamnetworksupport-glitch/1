STREAM 24 — setup
1. Upload everything in this folder to your site / GitHub repo (keep .github/workflows/).
2. config.js  ->  set kickChannel to your real Kick channel name.
3. GitHub: Actions tab -> "Update radio playlist" -> Run workflow (once). It then runs daily at 00:00 UTC.
   Until the first run, the browser builds a playlist itself from Audius charts, so music still plays.
4. KICK LIVE (listen only — there is no video anywhere on the site)
   When your Kick channel goes live the site switches from music to your live audio by itself, and back when you end.
   Kick's normal player runs in an invisible frame; a silent audio element keeps background play + lock-screen buttons alive.
   Kick does not let other websites read its API from the browser, so detecting "is live" needs a free Cloudflare Worker
   (kick-status-worker.js, setup steps are at the top of that file):
     - kick.com -> Settings -> Developer -> create an app (Client ID + Secret)
     - Cloudflare -> Workers -> create a Worker -> paste kick-status-worker.js -> add the variables
     - put the Worker URL in config.js -> kickStatusUrl
   Without it the music keeps playing and a "Listen live" button lets visitors switch to Kick by hand.
5. Optional second music source: free key at devportal.jamendo.com -> GitHub secret JAMENDO_CLIENT_ID
   (Jamendo's free use is non-commercial).

Song name / artist / "via Audius" are hidden. To show them again set showTrackInfo: true in config.js.
The logo is logo.svg (header, hero, welcome screen, favicon) — replace that one file to change it.
