# Fix list: one flaky test file after review 5 (2026-11-30)

Review 5 is in and the suite is at the 10 known older failures. One thing is left, and it is in a test file only. No code changes. No scratch files, no web fetches.

test/review-kit-routes.test.js: all 20 tests pass, but about two runs in three the file then hangs forever (the cloud run had to be killed), and once it failed with

    failureType: 'hookFailed'
    error: "ENOTEMPTY: directory not empty, rmdir '/tmp/fap-review-routes-FceYk3'"

Cause: the `after` hook runs the cleanups one by one. When `fs.rm(dir, { recursive: true, force: true })` loses a race with a late write from the app, it throws ENOTEMPTY, the hook stops, and the servers of the other environments are never closed, so the process never exits. Review 5 added tests that start more environments (B1 starts five), which made the race common.

Fix, in that file only:
1. In `startEnv`, remove the folder with retries: `await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });`
2. In the `after` hook, run every cleanup even when one throws: wrap each `await fn()` in try/catch, remember the first error, and rethrow it after the loop.
3. In each cleanup, close the server first (as now), then remove the folder.

If another test file uses the same `fs.rm(dir, { recursive: true, force: true })` in a cleanup beside a server it started, give it the same `maxRetries: 10, retryDelay: 50`. Change nothing else.

Add one line to tasks.md for this list.
