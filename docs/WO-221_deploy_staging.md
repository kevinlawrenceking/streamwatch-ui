# WO-221 (WZ-EIS-UI-DEEPLINK-ENABLEMENT-001) — Deploy Staging

**CC stages; Kevin deploys.** Code is implemented + built; the steps below are STAGED, NOT run.

**Branch:** `wo221` (off `master`). **Repo:** `streamwatch-ui-legacy`.

---

## What changed (4 source files + pubspec)

1. `lib/main.dart` — `usePathUrlStrategy()` before `runApp` (clean path URLs, no hash).
2. `pubspec.yaml` — added `flutter_web_plugins: { sdk: flutter }`.
3. `lib/app.dart`:
   - `_onGenerateRoute`: parse `/episodes/detail/{id}` from the PATH (3 path segments) and
     mount `EpisodeDetailView(episodeId: id)`; the 2-segment warm path (`/episodes/detail` +
     arguments) is untouched. Missing/empty id -> default (Home), no thrown cast.
   - `_onGenerateInitialRoutes`: generate a SINGLE route for the full cold-load path (the
     framework default would split `/episodes/detail/{id}` and call `onGenerateRoute('/episodes')`
     with null arguments -> the existing `as String` cast throws). Seeds Home beneath the
     episode-detail deep link so the back button returns into the app.
   - `_checkAuth`: honor the cold-loaded route (`platformDispatcher.defaultRouteName`) instead of
     forcing `/`; `_gateToLogin` stashes a real deep link and routes to `/login`.
4. `lib/utils/pending_deep_link.dart` (NEW) — `PendingDeepLink` holder; `consume()` nulls ONLY on
   successful login (survives a failed attempt, fires on the successful retry).
5. `lib/features/login/views/login_view.dart` — on `LoginSuccess`, return to
   `PendingDeepLink.consume() ?? '/'`.

`flutter analyze` (changed files): No issues. `flutter build web --release`: Built build\web.

## Build (already run by CC)

```
flutter pub get
flutter build web --release      # -> build\web  (index.html <base href="/">, deployed==built)
```

## Deploy — KEVIN RUNS THESE

Targets (authoritative, from `aws cloudfront list-distributions`):
- S3 bucket: `streamwatch-frontend-dev-259270188737` (us-east-1)
- CloudFront distribution: `EE0PAJB58A75G` (domain `dpoqt8yacebtf.cloudfront.net`)

```bash
# 1. Upload the new bundle (from the streamwatch-ui-legacy repo root)
aws s3 sync build/web s3://streamwatch-frontend-dev-259270188737 --delete

# 2. Invalidate CloudFront so edges drop the old (hash-routed) bundle
aws cloudfront create-invalidation --distribution-id EE0PAJB58A75G --paths "/*"

# 3. Wait for the invalidation to COMPLETE before testing (note the Id from step 2)
aws cloudfront get-invalidation --distribution-id EE0PAJB58A75G --id <INVALIDATION_ID> \
  --query 'Invalidation.Status' --output text     # poll until: Completed
```

### Propagation / cache notes (run the cold-load test only AFTER this)
- CloudFront invalidation typically completes in ~1-5 min (occasionally up to ~15). Do NOT run the
  cold-load test until step 3 reports `Completed`.
- `--delete` removes objects in the bucket not present in `build/web`. This bucket serves only this
  SPA, so that is correct (clears the stale hash-era assets). Double-check the bucket has no other
  content before running.
- The app ships a service worker (`flutter_service_worker.js`); a RETURNING (non-incognito) browser
  may serve the OLD bundle from the SW cache until it updates. The Phase 4 proof uses INCOGNITO, which
  starts a fresh SW — so it sees the new bundle immediately after the invalidation completes.

## Phase 4 — Proof (Kevin, post-deploy, incognito)

Test UUID: `2d3f342e-a721-4231-b34d-da2b78e304b0`
Test URL:  `https://dpoqt8yacebtf.cloudfront.net/episodes/detail/2d3f342e-a721-4231-b34d-da2b78e304b0`

1. Logged-IN cold paste of the test URL -> lands on the EPISODE DETAIL view (NOT Home).
2. Logged-OUT cold paste -> `/login` -> after login -> RETURNS to that episode (not Home).
   (Bonus: a WRONG password first, then the correct one, still returns to the episode — the stash
   survives a failed attempt.)
3. Warm in-app nav (Podcasts -> episode list -> tap an episode) -> still opens the detail view.
4. Other routes (Home, Ingest, Collections, Scheduler, Podcasts, Watchlist, Type Control) -> still
   work; nav rail unaffected by the path-strategy switch.

Note: the URL bar now shows clean paths (no `#`). Old `#/...` bookmarks resolve to Home (hash era is
gone) — expected, internal app, no working deep links existed before.

## After verified
Set the Go-API env flag **`STREAMWATCH_DEEPLINK_LIVE=true`** on the `streamwatch-api` Lambda
(one-key read-modify-write, preserve the other 19 vars). That re-enables BOTH the Slack and email
"Open in TMZ Watch" buttons with the already-correct `.../episodes/detail/{id}` URL — **env flip only,
no further code** (WO-220 / WO-223 gate the honest "coming soon" affordance off this flag).
