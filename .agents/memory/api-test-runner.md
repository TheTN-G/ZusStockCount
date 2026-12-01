---
name: API integration test runner
description: ESM bundling and dependency resolution for PostgreSQL-backed API integration tests.
---

# API integration test runner

The API integration test runner bundles workspace sources into an ESM test file, but PostgreSQL and some workspace-library dependencies rely on CommonJS or are installed only under their owning workspace package. Bundle those dependencies instead of leaving unresolved external imports, and provide `createRequire` in the ESM banner when bundling packages that use dynamic `require`.

**Why:** The integration suite had not been run before and exposed that externalized transitive dependencies could not resolve from the generated test directory, while bundling PostgreSQL without a `createRequire` shim failed on Node's ESM runtime.

**How to apply:** Preserve the banner and bundle/external dependency split in `artifacts/api-server/test/run-tests.mjs`; verify changes by running the suite against a dedicated empty PostgreSQL database, never the app database.
