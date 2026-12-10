# Campaign Continuity Assurance

CCA-05A is a read-only diagnostic. It reads Git blobs, injects the same pinned canonical competition feed into both engines and prints JSON to standard output. It never starts a website, contacts a feed, writes competition state or decides whether to publish.

## Run

Use the repository's existing Node and Git tooling.

```sh
node --test tests/campaign-continuity-assurance.test.js
node updater/campaign_continuity_assurance.js \
  --revision 35141bf13615a3fde9da40c8e7a00e48244d52c0 \
  --baseline 044df3dcabd22da78fcf54eaa0bebd7a565e3069 \
  --generated-at 2026-12-10T11:00:00Z > /tmp/cca.json
```

Pass a reviewed common baseline with `--baseline` to distinguish continuity from changes. Omit it for a single-revision census. Optional `--standalone` and `--framed` refs select the two source revisions independently. They still consume the canonical competition bytes from `--revision`. This permits separate Public and Shed source revisions without duplicating the reporting logic.

Pass a fixed `--generated-at` and run from the same committed diagnostic revision for reproducible receipt metadata. The standard run records its actual UTC start time. The receipt hashes both diagnostic scripts and records a commit, path and SHA-256 for each engine source. The competition entry identifies the canonical input by commit, hash, season, round and update timestamp.

## Read the receipt

- Each engine provides a forward record for every eligible origin. It preserves the engine’s origin label and records a comparison identity. The two 2026–27 Holmesdale labels are paired only when the canonical entry corroborates the approved CCA-03E identity. Each record includes the ordered breadcrumb rows, current carrier, expected round, allocation, side and diagnostic evidence. The reverse index records definite and conditional allocations by side, including fixtures with zero pinned origins.
- A Campaign is resolved, conditional or unresolved. When one of the two named 2026–27 administrative cases is unresolved, an evidence hold is attached to its row. A hold leaves the classification and reported path intact.
- Cross-engine differences identify the fields that disagree. They remain visible even when an evidence hold applies or a difference predates the candidate.
- Baseline comparison treats an unchanged competition feed with altered output as an engine regression. An ordered extension supported by sourced canonical results can qualify as progression. A new allocation to a changed canonical catalogue can qualify as an evidenced draw or fixture update. Loss of an allocation, contradictory custody, rewritten results or ambiguous evidence needs review. A historical correction can be legitimate and still requires that review.
- The roster count and parity are required. Round totals, allocation counts and today’s reference results are observations. Neither a report nor a program exit code grants publication authority. A zero exit code means the diagnostic produced a valid receipt.

The shared runner executes trusted application JavaScript taken from pinned repository commits. Its browser stubs supply the canonical fetch locally. Use trusted engine revisions in a normal isolated checkout. The diagnostic verifies engine computation. Browser presentation remains a separate acceptance check.

## Integration and cost

No package dependencies, credentials, Cloudflare resources, paid services or new Actions runs are needed. Local work scales with the two engine censuses and, when requested, the baseline. For a future gate, pin the actual proposed tree and source revisions, retain the JSON as evidence, explicitly review historical corrections and compare unexpected differences to a reviewed baseline. Mission Control can consume the schema version, source pins, summaries and differences from that receipt. Gate policy, scheduling and UI integration each require separate authority.

The [version 1 JSON Schema](campaign-continuity-assurance.schema.json) describes the
receipt. Run `node tests/check-campaign-continuity-receipt.js /tmp/cca.json` to
verify its roster and forward/reverse allocation contract. Consumers should join
engine records by `origin_id` and retain the source `origin` for display.

The pull-request-only contract job runs for diagnostic changes. It checks the
report structure and accounting without judging whether observed differences may
publish. It creates no schedule and grants no write permissions.
