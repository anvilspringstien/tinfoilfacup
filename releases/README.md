# Public release candidate

Stage 2 is an unpublished build contract. The approved Stage 1 report
[TFFAC-Stage-1-Public-Shed-Baseline-2026-11-30.md](https://chatgpt.com/library?file_id=libfile_994826b71ad8819189993d8b71f905d1&account_id=personal)
and commit `cd6824f1f0fc7034a12c77ef11f360fab41a03ed` establish the initial scope.
The reviewed `main` ref is recorded separately from the baseline. The manifest's
post-baseline review was empty when this candidate was prepared. A changed PR base
needs an explicit review entry even when its changes have no bearing on the candidate.

- [Release manifest](public-stage-2.json) records the immutable input paths, digests, output recipes, routes, feature authorities, exclusions, retained exceptions and existing service contracts.
- [Candidate inventory](public-stage-2.inventory.json) records the SHA-256 and byte length of every candidate file. The generated application tree is outside the checkout.
- [Builder](../updater/build_public_release.py) reads pinned Git blobs. It delegates both generated Campaign adapters to the established CLIs and validates source and output checksums.
- [Candidate regression workflow](../.github/workflows/public-release-candidate.yml) only runs on relevant pull requests. Its preview server only serves the candidate and explicitly mounted shared test inputs. There are no publishing steps or artifact deployment hooks.

## Generate and verify

Run from the repository root with Git, Python 3.11+ and the baseline commit available.

```sh
python -m updater.build_public_release --check --review-main origin/main
candidate="$(mktemp -d)/public"
python -m updater.build_public_release --output "$candidate"
TFFC_PUBLIC_CANDIDATE="$candidate" python -m unittest discover -s tests -p 'test_public_release_candidate.py'
node tests/public-release-browser.mjs "$candidate"
```

The browser regression uses Playwright 1.57.0 and Chromium. To use a local
Chromium binary, set `TFFC_CHROMIUM`. The workflow installs the browser in CI.
`--check` builds twice in separate temporary trees and checks both sorted
inventories against Git. `--inventory` prints a proposed inventory for review
after an intentional recipe update. It does not alter the lock automatically.
An absent or mismatched output lock blocks ordinary generation.

## Baseline comparison

| Surface | Stage 2 candidate |
|---|---|
| Public visuals | White-disc Splash, same geometry, dark handoff and Four Laws. `/beta/index.html` is a generated bookmark/cache bridge in the candidate, so an old Public shell sees the white-disc Splash. |
| Campaign facts | Exact Stage 1 Public literals for eligibility, ground, Law 2 and website data. Holmesdale remains the recorded Public origin. The Forest Green promotion remains separate. |
| Website counts | 651 eligible origins, 423 mapping keys and 338 linked eligible origins. Four eligible and seven alias/non-eligible inherited keys remain provisionally. 24 Shed-only keys for 12 destinations are excluded. Both Trafford aliases and Heacham have no URL. |
| Details | Direct outreach retains the read-only club story and gets websites from the Public projection. An explicitly observed fixture name can acquire a details page from the live feed without inheriting a website. A Public details exit goes to Public. |
| Competition | The only authoritative URL is `/competition.json`, mounted as a shared dependency. Public's offline fallback is derived from the pinned canonical object, with the same object in the pre-existing root HTML. Barry Air tries canonical then that derived fallback. The different old `/beta/competition.json` copy is excluded. |
| Cached navigation | Legacy filenames, bookmark query/fragment, popup routing and both PWA IDs are retained. The generated runtime disables the known Shed-only switch entry points. A release-specific key prevents reuse of cached result HTML from another release. Campaign records, identity keys, and install backups retain their existing format. |
| Unresolved provenance | Retain the established Campaign, Barry Air, Challenges, Stats, Likes, Post Office, footer and share functionality under the manifest's explicit provenance exception. Historical result and identity dispositions stay with the accepted renderer. |
| Boot Room | The Public frame uses the existing service, normal Campaign session and anonymous door check. The candidate contains no Worker bundle and implements no authentication logic. |

## Acceptance and rollback

Compare the candidate inventory and fact hashes at review. A later routing
change must show that the entire Public, installed, and direct-link chain uses
the approved manifest. Test an unpromoted Shed marker with clean and warm caches,
including old frame HTML and stale in-memory state. Repeat on physical desktop,
iPhone and iPad with an existing installation, cookie-only new installation,
native Save/Print/Share, and an authorised Boot Room session. Local browser
simulations and the Boot Room regression suites are separate from hosted signed-in
acceptance. Attest the active Worker version separately.

Stage 3 can roll back application delivery by atomically restoring the previous
approved application/factual manifest and the route pointer to that manifest,
while keeping the live canonical feed, Boot Room service and Campaign storage
intact. Keep the previous manifest and its verified artifacts available.
After rollback, confirm both install identities, direct bookmarks and cached
returns. For Stage 2 itself, deleting the local output directory discards the
candidate. No live release pointer or deployment configuration exists in this PR.

## Stage 2 verification record

The locked inventory covers 185 files. Its SHA-256 is
`ccc5a28fed05dffeddc27fda3be86f57cd256378617760bdd4e3dc8d81d3ab31`.
Two isolated builds matched the inventory byte for byte. Five candidate checks,
six Public facts tests and 58 Node checks passed. The local Chromium exercise
covered a fresh Campaign and custody, returning Campaign identity, Challenges,
Barry Air under canonical-feed failure, direct links, cached Shed HTML
isolation, and a simulated Keep installation. Stats print styling and PDF
export passed after reloading the Stats popup. A first opening of the Stats
popup can remain at Preparing PDF in the local headless browser. That behaviour
also reproduced against the unchanged Stage 1 baseline. Verify first-open Stats
on the accepted devices before publishing. Physical installation, native
Save/Print/Share and signed-in hosted Boot Room acceptance remain open.
