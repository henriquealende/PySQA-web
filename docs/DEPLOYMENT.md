# PySQA Web: server, limits and deployment

For whoever hosts or runs the server. The user-facing description is the [README](../README.md).

---

## Hosted deployment: resource limits

On a small container (the project runs on the Render Standard plan, 2 GiB and 1 CPU) the server protects itself instead of
running out of memory. The limits switch on automatically when a memory limit is detected (the
container's cgroup limit, `PYSQA_MEMORY_MB`, or the `RENDER` variable) and stay off on a local
machine. `GET /api/health` reports the limits in force.

| Variable | Hosted default (512 MiB; ×4 on 2 GiB) | Meaning |
|----------|--------------------------|---------|
| `PYSQA_MEMORY_MB` | detected | Memory budget of the process |
| `PYSQA_MAX_UPLOAD_MB` | 30 | Largest upload |
| `PYSQA_MAX_AUDIO_SECONDS` | 60 | Longest file |
| `PYSQA_MAX_FILES_PER_SESSION` | 20 | Uploads plus processed copies in one session |
| `PYSQA_MAX_AUDIO_RAM_MB` | 120 | audio held in RAM across all sessions (float32: about 10 min of mono 48 kHz audio per 110 MB) |
| `PYSQA_SESSION_IDLE_MIN` | 30 | Minutes without activity before a session is dropped |
| `PYSQA_HEAVY_WAIT_S` | 120 | How long a heavy calculation waits for its turn |
| `PYSQA_MAX_EXPORT_CELLS` | 100000 | Largest Excel table the server builds (CSV is made in the browser) |
| `PYSQA_TMP_DIR` | `backend/tmp_sessions` | Where session files are kept |

`PYSQA_MAX_COMPUTE_S` (75) is the longest one calculation may be expected to take: the slow analyses (Tonality, Loudness and Roughness
ECMA, Loudness ISO, Roughness D&W, Fluctuation) have a measured time model and are refused, with the length that does fit, when it
would hold the only compute slot for longer. `/api/health` also reports `peak_rss_mb`, the highest memory since the server started.

Set a limit to `0` to disable it alone; larger containers get proportionally larger defaults.
Only one heavy calculation runs at a time, and a calculation whose estimated memory does not fit is
refused up front with a message instead of crashing the process.

On the 2 GiB Standard plan the limits are 120 MB per upload, 240 s per file, 80 files per session, 480 MB of audio in RAM and
400000 Excel cells. The longest mono 48 kHz audio each calculation accepts depends on memory or on the 75 s compute time
(values of the cost model in `backend/utils/limits.py`, with about 2 GB free; the live ones are at `GET /api/limits/table`):

| Calculation | Longest audio, about |
|---|---|
| Loudness ECMA-418-2 | 25 s |
| Tonality ECMA-418-2 | 26 s |
| Loudness ISO 532-1, Roughness Daniel & Weber | 30 s |
| Fluctuation Strength ECMA-418-2 | 32 s |
| Roughness ECMA-418-2 | 60 s |
| Spectra, levels, sharpness and the other metrics | the file limit (240 s) |

The app says what fits before computing.

On Linux the server also tunes the memory allocator when the limits are on: it answers each request in
its own thread, and without this the memory freed by one calculation stayed in that thread's arena, so the
free memory shrank after every heavy calculation (a 512 MiB container ended up refusing a 3 s section).
`GET /api/health` shows `allocator_tuned`; setting `MALLOC_ARENA_MAX` or `MALLOC_MMAP_THRESHOLD_` yourself
leaves it alone.

A longer file can still be analysed in pieces: select a section (drag on the waveform in the Normal view, or
type the limits in the Section bar). Every analysis (spectrum, spectrogram, 1/3-octave, envelope, metrics,
batch) then runs on that part only, and the memory check is made on the length of the section. The API takes
the same `t0` / `t1` (seconds) on the view endpoints and in the body of `/metrics`, and `sections`
(`audio_id` -> `[t0, t1]`) in the body of `/batch`.

---

## Accounts database (optional)

User accounts (#377) need a Postgres database, reached through the environment variable `DATABASE_URL`. It is the only
switch: **without it the accounts are off and the app behaves as before** (the usual local installation). The database
holds accounts, sign-in sessions (only a hash of the token), the accepted privacy-policy versions and saved items (Batch
models, processing flows, preferences). It never holds audio, results, passwords or IP addresses.

The database alone shows nothing: without a sign-in provider `GET /api/auth/providers` answers `enabled: false` and the site
has no sign-in. With Google connected (below), a few advanced tools (Batch flow, modal analysis, Vold-Kalman) ask for a free
account to compute on the person's own file; while there is no provider, no database, the database or Google is not answering, or
the request comes through another address, they are open to everyone (`backend/accounts/gating.py`).

**On Render** (the web service is configured in the dashboard, not from `render.yaml`, which only records the intent, so
editing that file changes nothing):

1. *New → Postgres*. Choose the **same region as the web service** (Oregon), so the two talk over the private network, and
   an instance type that keeps the data (some have an expiry date) and has backups.
2. When it is available, copy its **Internal Database URL** (*Info* tab of the database). The external URL is only for
   tools outside Render.
3. In the web service: *Environment → Add Environment Variable*, key `DATABASE_URL`, value the URL; save and deploy.
4. Check `GET /api/health`: `"accounts": {"configured": true, "state": "ready"}`. The log says `[accounts] applied
   migrations [...]` the first time.

The URL contains the password: it belongs only in the dashboard, never in the repository, an issue or a log. Use a
database of its own for PySQA (the tables have general names such as `users`). Another Postgres provider works too: give
its connection string (with `sslmode=require`); connection poolers in transaction mode are supported.

**How it behaves**

- The server connects in the background after it starts. The numbered SQL files of `backend/accounts/migrations/` are
  applied once each, under a Postgres advisory lock, each in its own transaction, and recorded in `schema_migrations`.
- With the database down, slow or unreachable, analyses work as usual, `/api/health` still answers `ok` (it never queries
  the database: `state` is the last known one) and the server keeps retrying (every 30 s at most); pending migrations are
  applied when it returns.
- At most 4 connections; none is kept idle for more than a minute.
- Rolling back a deploy does not roll back the database; the older code ignores migrations it does not know.
- A sign-in lasts 30 days, in an HttpOnly, Secure cookie; the database keeps only the hash of its token. Expired sessions
  are deleted at the next sign-in of anyone.
- Requests that change an account are accepted only from the address they are sent to (`Origin` equal to `Host`, over
  https), so the proxy in front of the app must pass the `Host` header through, as Render does. `PYSQA_CORS_ORIGINS` does
  not apply to them.
- Sign-in attempts are limited to 30 per address in ten minutes (the address as `PYSQA_TRUSTED_PROXY_HOPS` says), counted
  in memory only.

To try it locally, set `DATABASE_URL` (for instance `postgresql://postgres:secret@localhost:5432/pysqa`) before starting
the backend. To sign in without a provider, on your own machine only, start the backend with
`python ../dev-tests/dev_accounts_server.py` from `backend/` (a simulated provider that no published server has). The tests
use another variable, `PYSQA_TEST_DATABASE_URL` (see `dev-tests/README.md`).

---

## Sign-in with Google (optional)

Needs the accounts database above. **Before setting the keys, publish the version of the privacy policy that describes the
accounts and Google**: the keys are the switch. Google's "Testing" status does *not* keep other people out here, because for the
basic scopes (name, e-mail, profile) Google does not limit sign-in to the list of test users.

In the [Google Auth Platform](https://console.cloud.google.com/auth/overview) (names of the screens may change):

1. *Branding*: application name (PySQA Web), support e-mail (a project address, not a personal one), home page
   `https://pysqa.com`, privacy policy `https://pysqa.com/docs/privacidade`, authorized domain `pysqa.com`, developer contact.
2. *Audience*: user type *External*. While in *Testing*, add your own account as a test user.
3. *Data access*: only `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`.
4. *Clients → Create client*: type *Web application*; authorized redirect URI exactly
   `https://pysqa.com/api/auth/google/callback`. No JavaScript origins are needed. Copy the client ID and the client secret
   (the secret may be shown only once). For development on your own machine, create a **separate** client with
   `http://localhost:8000/api/auth/google/callback` (sign in from the address the backend sees).
5. In Render, web service → *Environment*: `DATABASE_URL` (already set), `PYSQA_GOOGLE_CLIENT_ID`,
   `PYSQA_GOOGLE_CLIENT_SECRET`. `PYSQA_CANONICAL_HOST` only if the public address is not `pysqa.com`. Save and deploy. The log
   says `[accounts] Google sign-in is offered on https://pysqa.com`. Never put the values in the repository, an issue or a chat.
6. Check (next section), then sign in once on https://pysqa.com, sign out, and delete the test account in *My account*.
7. *Audience → Publish app*, then *Branding → verify* if the name and logo should show on Google's screen (Google may ask to
   prove the domain in Search Console and takes a few working days).

**To switch it off**: delete `PYSQA_GOOGLE_CLIENT_SECRET` (or the ID) in Render and deploy. The sign-in disappears, every tool
is open again, and the accounts stay in the database (the signed-in browsers can still read and delete their account until their
session ends). To rotate the secret: add a new one in *Clients*, put it in Render, deploy, then disable the old one.

**Only the canonical address offers sign-in.** `pysqa-web.onrender.com` serves the same app, but Google would refuse its callback,
so there the site shows no sign-in and every tool is open. That also means a person can use the advanced tools without an account
through the old address, as long as it stays up.

**If it fails**, the person returns to the page with "Sign-in failed" and the log has one line `[accounts] google: ...`:
`invalid_client` (wrong ID or secret), `redirect_uri_mismatch` (the callback in the client differs), `invalid_grant` (code used or
expired), `no answer` (Google did not reply; tools are open for five minutes).

### Checking the proxy in production

Nothing here shows anything private. From any computer:

1. The `Host` header arrives as typed: `curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Origin: https://pysqa.com'
   https://pysqa.com/api/auth/logout` answers `204`. A `403` means the proxy changes `Host`, and no account change would work.
   `curl -s https://pysqa.com/api/auth/providers` says `"enabled":true` (same conclusion, once the keys are set).
2. The limit (30 attempts in 10 minutes) counts the visitor's address and ignores forged ones. The attempts must share **one
   connection**: some networks send each new connection from another address, and then nothing is ever limited. This makes 33
   attempts, each with another forged address:

   ```bash
   for i in $(seq 33); do [ $i -gt 1 ] && echo next; printf 'url = "https://pysqa.com/api/auth/google/login?policy_version=check"\noutput = "/dev/null"\nsilent\nheader = "X-Forwarded-For: 10.0.0.%s"\nwrite-out = "%%{redirect_url}\\n"\n' $i; done | curl -K - | uniq -c
   ```

   The answer must be `policy_required` 30 times and then `rate_limited`. If it never says `rate_limited`, repeat without the
   `header` line: limited now means `PYSQA_TRUSTED_PROXY_HOPS` is too high (the limit reads what the client wrote); still not
   limited means it is too low (the limit reads an address of the proxy, which varies).
3. Right after, **from another network** (a phone on mobile data), open
   `https://pysqa.com/api/auth/google/login?policy_version=check` in the browser: the address bar must end in `policy_required`.
   `rate_limited` means the limit sees one address for everybody: raise `PYSQA_TRUSTED_PROXY_HOPS` by one, deploy and repeat
   from step 2.

On Render the value is **2** (measured on 2026-12-31: 1 never limited, 3 let forged addresses through).

---

## Bug reports

Every page has a **Report a bug** button at the bottom of the left column. The report (text, optional contact, page, open file, view and browser, and the event log while its box is checked; never the audio) is appended to `backend/feedback/reports.jsonl` and, when configured, forwarded so it reaches you even though the hosted disk is temporary:

| Variable | Effect |
|---|---|
| `PYSQA_FEEDBACK_WEBHOOK` | URL of a Slack / Discord incoming webhook; each report is posted there |
| `PYSQA_FEEDBACK_EMAIL_TO` | e-mail that receives each report; needs `PYSQA_SMTP_HOST` (and `PYSQA_SMTP_PORT`, `PYSQA_SMTP_USER`, `PYSQA_SMTP_PASSWORD`, `PYSQA_SMTP_FROM`) |
| `PYSQA_FEEDBACK_TOKEN` | secret that opens `GET /api/feedback` (header `X-Feedback-Token`), which lists the reports kept on the server |
| `PYSQA_FEEDBACK_DIR` | folder of the JSON-lines file (default `backend/feedback`) |

A sender can file 5 reports per 10 minutes.

## Session recovery

The server keeps uploaded files in memory and on a temporary disk, so a restart, a deploy or an
out-of-memory kill wipes every session. To make that invisible, the browser keeps what is needed to
rebuild its session in its own IndexedDB: a copy of each uploaded WAV and the processing steps applied
to it (nothing is sent anywhere else). The browser also chooses the id of every file it uploads or
creates, so a restored file comes back under the same id and nothing on screen changes.

- After a page reload the file list, selection and microphone calibrations come back.
- When the server answers 404 for a file it forgot, the missing files are re-uploaded and the processing
  steps replayed (parents first), then the request is repeated; a banner shows the progress.
- A request that stays pending while `/api/health` does not answer shows a "server is not responding" banner.
- Copies of sessions untouched for 7 days are deleted; **Clear & re-upload** forgets the current session's copy.
- Recordings made in Data Acquisition are copied the same way once they are sent to Post-Processing.

---

## Deployment

Hosted on Render (`render.yaml`): one web service, Standard plan (2 GiB, 1 CPU). The build installs the backend,
builds the frontend and FastAPI serves it; `/api/health` is the health check and `main` deploys automatically once the
GitHub checks pass. Each new version is tagged and released on GitHub with its `CHANGELOG.md` notes. How issues, pull requests,
versions and deploys are recorded: [`CONTRIBUTING.md`](../CONTRIBUTING.md).
The disk is ephemeral, so the browser keeps a copy of the uploaded files and restores them after a restart.
