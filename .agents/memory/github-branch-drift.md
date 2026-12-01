---
name: Replit and GitHub branch drift
description: Safe handling of file differences between the Replit workspace and connected GitHub branches.
---

When updating an existing GitHub pull request from the Replit workspace, first compare the remote branch with the local file and apply only the intended changes. Do not replace a full remote file with a local copy unless their surrounding code and exports match.

**Why:** The Replit workspace and GitHub default branch can be at different revisions; copying a whole local test file into an older remote branch introduced imports that branch did not export.

**How to apply:** Read the target branch's file through the GitHub connection, patch the specific hunk, and confirm the PR's final diff and required checks.
