# PWA release cache

The worker caches only listed, same-origin static files under a release-specific name. It validates the Git blob identity (a content-consistency check, not an authentication mechanism) of every response before installation succeeds. Missing, mixed-version, redirected, or stale files reject the update. From v6 onward, a controlled page uses its own verified release's assets until the standard browser waiting lifecycle activates an update. Legacy v5 controlled pages are not guaranteed coherent during transition: v5 used network-first navigation and background static refresh. v6 does not force activation and does not repair legacy behavior while v5 still controls a tab. Do not call skipWaiting to force an update. Unlisted routes, requests with non-navigation query strings, cross-origin resources, and non-GET requests bypass the worker; external fonts and analytics may be unavailable offline. v6 does not migrate or clear game saves or unrelated caches. The legacy v5 worker previously deleted every other cache on its activation; this PR cannot restore data that was already removed.

If a verified-release cache entry was evicted, an online request can refill it only when the canonical response URL, status and content hash exactly match the current release; stale/error/redirected bytes cannot be stored or served as a replacement. Offline navigation falls back to the release's offline page when present; unfillable assets fail without mixing releases. A same-name reinstall reuses a complete verified cache or rejects without modifying it. Do not reuse a release name: run the updater on every asset or worker logic change. If a same-name cache is incomplete, the installer rejects rather than deleting an active cache; use a distinct generated revision for a new release, leaving existing storage intact.

After modifying any worker code or a listed asset, run:

```sh
node scripts/update-pwa-cache.cjs
node scripts/update-pwa-cache.cjs --check
node tests/pwa-cache.test.cjs
```

Add new static dependencies to the ASSETS map before running the updater. The updater computes Git blob hashes from the exact bytes of each file and derives the unique release identifier from the worker template itself, preventing same-name cache reuse across changes. A hosting layer must serve these files byte-for-byte (compression is transparent); if the host transforms them, installation safely fails rather than mixing releases. Existing controlled tabs are intentionally not forcibly refreshed. Test the deployed site's actual bytes, browser registration and two-version update on a non-production or disposable profile before release; the Node tests simulate CacheStorage and lifecycle events, not an actual browser or deployment.

## Migration evidence and remaining acceptance

The regression suite includes the exact legacy v5 worker fixture from main commit [5c7c857](https://github.com/ABOAO/ABOAO.github.io/blob/5c7c857d4f27e46a454657f9cf9c3bb652a9f473/service-worker.js). It seeds an unrelated test cache **after** v5 activation, verifies that interrupted v6 installation leaves the old offline cache and unrelated data intact, and then exercises v6 activation and offline reads. It also covers subsequent v6→v6 version isolation, same-name reinstall protection and exact-byte cache refill. These are mock lifecycle calls, not proof of real browser waiting, legacy v5 coherence online, or actual game-save retention. Actual Chromium on an isolated origin/profile, interrupted and successful real update, dummy localStorage/IndexedDB preservation and Pages staging bytes remain release acceptance checks; do not use a real user's stored data or force activation.

## Real Chromium test

The review-branch PR check uses the exact legacy worker and baseline home from pinned main, actual HTTP responses on a disposable loopback origin, and a fresh Chromium context. It rejects stale installation, waits for two old controlled tabs to close naturally, checks unrelated cache and synthetic localStorage/IndexedDB, and exercises the real home-to-article link and return offline. The homepage article link is now root-relative so the click stays on the current user-site origin; canonical article metadata stays absolute. Third-party DNS and page requests are blocked; fallback fonts/icons are acceptable. No Pages deployment, paid runner, production origin, or actual user saves are involved. A passed Chromium check is distinct from acceptance of deployed Pages bytes or iPhone/Safari behavior.
