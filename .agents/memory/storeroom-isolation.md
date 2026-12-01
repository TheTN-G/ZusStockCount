---
name: Workspace and outlet isolation
description: User decision for how owner workspaces and multiple outlets work in ZUS Stock Count.
---

# Workspace and outlet isolation

Each owner has one workspace and can create multiple outlets. Every outlet has separate inventory and a separate team, and the owner can switch between outlets.

**Why:** The user chose one workspace with multiple outlets and separate stock and teams per outlet.

**How to apply:** Keep product, stock, order, count, and team data scoped to the selected outlet. Validate membership on the server for every outlet-specific request; never rely on the client-side selector as authorization.

When upgrading an existing single-outlet installation, preserve its records in a main outlet and associate it with the existing owner's workspace. Later new owners get separate workspaces. The backfill must be transactional and idempotent.

**Why:** The publish flow applies schema changes but does not copy development rows into production; legacy production data therefore needs a safe, data-only association after the schema is published.

**How to apply:** Keep schema changes in the Drizzle schema and use the normal publish flow. Do not add production DDL scripts or deploy-time schema mutations.

## Outlet catalogue and physical storage

Product categories and physical storage areas are managed per outlet. Physical areas such as Chiller or Dry Store are separate from a product's ambient/chilled/frozen storage condition. Stock may move between areas in one outlet or between outlets in the same workspace; transfers retain expiry batches and record before/after balances.

**Why:** The user chose editable outlet-specific categories, physical storage areas, and both same-outlet and cross-outlet transfers.

**How to apply:** Keep product/category/section changes scoped to the selected outlet. For transfers, authorize both outlets, validate expected balances, preserve batch expiry, and keep an auditable movement record.
