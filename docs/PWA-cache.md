# PWA release cache

The worker caches only listed, same-origin static files under a release-specific name. It validates the Git blob identity (a content-consistency check, not an authentication mechanism) of every response before installation succeeds. Missing, mixed-version, redirected, or stale files reject the update. Older controlled windows continue their existing release until closed; the new worker takes over through the standard waiting lifecycle. Do not call skipWaiting to force an update. Unlisted routes, requests with non-navigation query strings, cross-origin resources, and non-GET requests bypass the worker; external fonts and analytics may be unavailable offline. Game saves and unrelated caches are not migrated or cleared.

After modifying any worker code or a listed asset, run:

```sh
node scripts/update-pwa-cache.cjs
node scripts/update-pwa-cache.cjs --check
node tests/pwa-cache.test.cjs
```

Add new static dependencies to the ASSETS map before running the updater. The updater computes Git blob hashes from the exact bytes of each file and derives the unique release identifier from the worker template itself, preventing same-name cache reuse across changes. A hosting layer must serve these files byte-for-byte (compression is transparent); if the host transforms them, installation safely fails rather than mixing releases. Existing controlled tabs are intentionally not forcibly refreshed. Test the deployed site's actual bytes, browser registration and two-version update on a non-production or disposable profile before release; the Node tests simulate CacheStorage and lifecycle events, not an actual browser or deployment.
