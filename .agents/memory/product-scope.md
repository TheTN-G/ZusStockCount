---
name: ZUS Stock Count product scope
description: User-stated scope for AI and API choices in this stock-count app.
---

# ZUS Stock Count product scope

The user wants SOPBox's screens and core workflows as the baseline, with Runbox/AI excluded and ZUS-specific outlet, stock-transfer, and storage features retained and extended. They prefer a free, suitable API if one is needed.

**Why:** The user explicitly asked for SOPBox parity without its AI features, plus additional stockroom functionality.

**How to apply:** Keep AI features out. Preserve the app's first-party REST API and managed database; add an external API only for a concrete requirement. Keep the SOPBox workflows familiar while retaining ZUS's workspace, outlet, and physical-storage model.

Categories provide the default receiving temperature range and handling SOP; a product may override its temperature range individually. Each product also has a default stock section for new stock, while its batches may remain in multiple sections.

**Why:** The user clarified that temperature limits may be individual or category-based, and asked for a product default section while allowing one product to occupy multiple sections.

**How to apply:** Keep ambient/chill/frozen condition fields out of the product model. A complete product range overrides the category range; otherwise use the category. Keep handling SOPs on categories, and use the product's default section for new stock while retaining per-batch section assignment for transfers and counts.

Password recovery must work without a connected contact channel: an authorized owner or manager can create a one-use reset link and hand it to the teammate. When email, phone, or messaging delivery is configured, recovery may be delivered by code or link through that channel.

**Why:** The user specified a manager-mediated fallback when no recovery channel is connected, then chose a one-use link to pass to the teammate rather than a temporary password.

**How to apply:** Keep link creation scoped to the active outlet and show the raw link only to an authorized manager. Add email, phone, or messaging delivery only when the corresponding channel is explicitly configured.

The Activity log should use SOPBox's unified timeline format: newest first, grouped by day, with category filters, a person filter, concise action details, time, and actor.

**Why:** The user explicitly asked for the Activity log's structure and format to match SOPBox while keeping the ZUS app's outlet-specific operations.

**How to apply:** Combine outlet-scoped delivery, order, stock/count, and authorized team/security events in one timeline. Preserve clear event summaries and accurate submitter attribution; do not expose team/security details to unauthorized roles.

The ZUS app should omit SOP, Sales, Order Records, Tasks/Jobs, and Telegram integration from its workflow; staff can create and edit purchase-order drafts, while issuing and other manager-only order decisions stay restricted to authorized management roles.

**Why:** The user asked for SOPBox parity with those modules excluded and specified that staff may draft orders but must not issue them.

**How to apply:** Do not add or retain the excluded modules or Telegram integration in parity work. Do not delete historical records when hiding/removing a module unless the user separately asks for data deletion. Enforce order issue/approval/cancellation permissions in the API as well as the interface.
