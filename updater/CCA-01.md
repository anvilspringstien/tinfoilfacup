# CCA-01 — Campaign Continuity Assurance (shadow)

This diagnostic executes the existing Clubfinder Campaign engine against the checked-out canonical competition snapshot. It is read-only: it writes no repository files, uses no external data service, publishes nothing and is not wired into any publishing workflow.

## Run from the repository root

```sh
node updater/campaign_continuity_shadow.js
node updater/test_campaign_continuity_shadow.js
```

The diagnostic emits JSON on stdout. The test checks the forward/reverse contract, unique origins, exception counts and source metadata. For the initial candidate pinned to the 8 December baseline only:

```sh
node updater/test_campaign_continuity_shadow.js --expect-dec8-baseline
```

Expected: 651 origins, 585 resolved, 66 unresolved (56 Notts County), 32 fixtures, 11 mapped, 21 zero-origin unclassified, zero conditional origins. These are observations, not permanent thresholds.

## Governance

- No identity correction in CCA-01. No changes to Public, Shed, canonical scores, existing workflows or Mission Control.
- Unresolved origins and zero-origin fixtures are not automatically treated as legitimate administrative exits or later entrants. They require evidence and classification in subsequent stages.
- Conditional mappings are distinct from resolved fixtures. The current Third Round snapshot has no conditional allocations; earlier/later round lifecycle cases require dedicated tests before operational integration.
- Report provenance includes the Git revision, SHA-256 input hashes and generation timestamp. Do not present stale or mismatched results as current.
- The report contract tests accounting; it does not independently establish that the official draw, results or postcode service are correct.
- The initial diagnostic is observational, not a publication gate. Automated execution, alert policy, approved identity mappings, administrative disposition governance and Mission Control presentation are separately reviewed stages.

Initial data/source baseline: b616d4a3175ee75c512d6d0fbce9b0b6dff48cf5.
