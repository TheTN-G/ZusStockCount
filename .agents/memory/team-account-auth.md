---
name: Team-account sign-in transition
description: Authentication rules for the ZUS Stock Count owner and outlet teams.
---

Use username and password for new accounts; owners and managers create teammate accounts with a temporary password, and email is optional. Do not send Gmail invitations. Keep existing Clerk identities, memberships, and history intact; legacy users can migrate their same account to username/password.

Staff access is managed per outlet membership with three levels for each operating section: no access, view only, and edit + add. Treat edit + add as excluding deletion; deletion remains manager-controlled.

**Why:** The user chose SOPBox-style username/password accounts while retaining existing project data and removing email invitations, and requested outlet-specific staff permissions using those three access levels.

**How to apply:** Preserve the legacy sign-in path for accounts that have not migrated. After an account adds username/password, route future sign-ins through the local account flow without replacing its user identity or workspace data. Keep permissions on outlet memberships and enforce them in both navigation and API requests.
