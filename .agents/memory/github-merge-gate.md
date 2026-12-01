---
name: GitHub merge gate
description: External branch-protection requirements for the ZUS Stock Count repository.
---

# GitHub merge gate

The `main` branch of `TheTN-G/ZusStockCount` is protected and requires the `API workspace and outlet checks` status. Administrator enforcement is enabled.

**Why:** The user wants API failures to block pull-request merges rather than be bypassed. Task merges can advance Replit's local `main` while GitHub's `main` remains unchanged, so compare the actual remote refs before syncing and preserve repository-only files.

**How to apply:** Keep a backup of GitHub's current `main`, submit changes through a pull request, and merge only after the required API check passes.
