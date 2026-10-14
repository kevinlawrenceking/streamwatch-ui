# StreamWatch next-ui

Next.js (App Router, TypeScript) migration of the StreamWatch podcast UI. It runs alongside the
Flutter app in this repository and is **not deployed**. First slice: sign-in and `/podcasts/daily-log`.

## Run

    npm ci
    cp .env.example .env.local      # optional; defaults match the Flutter app
    npm run build
    npm start -- -p 3000 -H 127.0.0.1

Then open http://127.0.0.1:3000/podcasts/daily-log and sign in with your StreamWatch account.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## How it talks to StreamWatch

The browser only calls this app's route handlers. They call the StreamWatch API on the server:

| Route handler | StreamWatch API |
|---|---|
| `POST /api/session` | `POST /api/v1/auth` (`x-username` / `x-password` headers) |
| `DELETE /api/session` | `POST /api/v1/logout` |
| `GET /api/podcasts/daily-log?date=YYYY-MM-DD` | `GET /api/v1/podcast-episodes` (paged), `GET /api/v1/podcasts?include_inactive=true` |
| `GET /api/podcasts/episodes/{id}` | `GET /api/v1/podcast-episodes/{id}`, `GET /api/v1/podcasts/{id}` |
| `GET /api/podcasts/episodes/{id}/headlines` | `GET .../headline-board`; if that route is absent, `GET .../headline-candidates` |

- **Token handling.** The JWT is kept in an httpOnly `sw_session` cookie and refreshed through
  `GET /api/v1/token` within 10 minutes of expiry. An upstream 401 clears the cookie and returns
  the user to sign-in.
- **Roles and permissions.** The role comes from `GET /api/v1/me`. Podcast endpoints are
  admin-only on the API, and a 403 is shown as a permission error. The nav hides the Admin
  section for non-admins.
- **Configuration.** `STREAMWATCH_API_BASE_URL` is read on the server only and never reaches the
  client bundle.
- **No fallback data.** There is no sample or fallback data. A failed request shows an error state.

## Daily log semantics

- **Columns.** Arrived is `discovered_at`, falling back to `created_at` with a `*` marker.
  Published is the feed's `published_at`. Rows are filtered to the selected Pacific day, using
  half-open bounds computed with the IANA time zone database, and sorted newest arrival first.
- **Coverage limits.** The episodes API has no discovery-time filter: it sorts by `published_at`
  DESC and caps pages at 100. The log scans up to 10 pages. For a past day it also sends
  `published_to` set to 24 h after the end of that day. The coverage banner states exactly which
  slice was checked.
- **Headline review.** `headline_status` is shown as "Headline review", the editorial approval
  state. Whether headlines exist is decided only by the headline endpoints.

## Design tokens

`src/styles/vendor/tmz-watch.css` is a verbatim copy of `shared-ui/web/tmz-watch.css`. Refresh it
with `npm run sync:shared-ui`. App styles in `src/app/app.css` use only its tokens.
