---
name: Clerk SDK compatibility
description: Avoid stale Clerk React examples and incompatible shared-package combinations.
---

# Clerk SDK compatibility

The Clerk React instructions and examples can lag behind the SDK installed in the workspace. Check the installed package exports and types before choosing auth components or internal helpers, keep related Clerk packages on compatible versions, and verify a production build rather than relying on type-checking alone.

**Why:** A stale Clerk API example type-checked differently from the current SDK, while the initial package combination failed during Vite bundling.

**How to apply:** Before changing authentication, inspect the installed `@clerk/react` declarations and its `@clerk/shared` dependency, then run both frontend type-check and production build.
