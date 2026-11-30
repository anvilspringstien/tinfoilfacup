# Stage 3 isolated release delivery

For Headquarters review. Public in this runbook means the Public **preview**
origin. Production DNS, Pages and Worker routes are outside this exercise.

## Reconciled source

The accepted facts and source remain at
`cd6824f1f0fc7034a12c77ef11f360fab41a03ed`. PR #767 was based on `15fba4a`.
The only intervening change at the first merge gate was #766's Construction
Law and roadmap documentation. #768 was based on `cd6824f`, and all twelve
head checks passed. It was squash-merged first as `fa43bd6`. The merged
tree equalled the reviewed head tree. Both #767 head checks passed, and a
local combined-tree check against `fa43bd6` found only its exact cron line.
#767 then merged as `5d23e16` at **13:54:10 GMT, 30 November 2026**.
Scheduled-run evidence and the six-hour escalation are tracked separately.

The [preview policy](public-preview-policy.json) names the full revisions
and pins both accepted Stage 2 JSON digests. These intervening changes do
not change the approved factual tables.

## How delivery resolves a request

| Preview input | Resolution |
|---|---|
| Public application | The Public listener reads the local active receipt once per request, checks its inventory hash, then serves only the exact inventoried file and checksum. Missing or damaged approved files stop the request. |
| Shed application | The other listener reads website blobs from an independently selected Git commit. Restart with another Shed ref to test a new Shed revision. |
| Factual scope | Public uses the Stage 2 locks, including 651 origins, 423 website keys, 338 linked origins, provisional inherited entries and the Trafford and Heacham holds. Forest Green remains separate. Shed may have a different working table. See the [manifest](public-stage-2.json) for unresolved provenance. |
| Competition and check status | Both listeners use one canonical file and one existing status file. Neither file enters a release slot. Shed's former compatibility feeds resolve to the same canonical bytes. Public's offline fallback stays the verified Stage 2 derivative. |
| External services | Existing URLs and app identities stay in the assigned bundle. The preview restricts external fetches and writes. The Boot Room path displays an anonymous fixture. Real hosted authentication is a separate gate. |
| Selection | Listener plus local pointer select the release. A query, cookie, different Host header or missing route cannot select Shed on the Public origin. Both PWA identity paths, Campaign storage keys and existing URLs stay in the generated Public tree. |

Each HTTP response reads one pointer snapshot. Activation or rollback checks
the expected slot under a lock and atomically replaces the current/previous
receipt pair. In-flight requests and open documents can finish on the earlier
release. After a switch, reload the same origin to fetch the selected release.
Preview responses are set to no-store. The browser keeps the same Campaign
data in the same keys.

## Start a private preview

Run from this PR checkout on Linux or WSL with Git and Python 3.11+.

```sh
state="$(mktemp -d)"
python -m updater.preview_release_delivery --state "$state" stage approved
python -m updater.preview_release_delivery --state "$state" activate approved --expect -
python -m updater.preview_release_delivery --state "$state" serve \
  --shed-ref 5d23e168e60d26a72be8a631155091acf1d24f02
```

Big Boy can use the two printed loopback URLs. Use a dedicated test profile.
For iPhone and iPad, use the private LAN listener only with existing trusted
TLS for the chosen LAN IP. The CLI accepts `--bind` for one explicit private
IP, with `--cert`, `--key` and an owner-only `--password-file`. Set the
password file to mode 0600 and use a fresh random preview-only ASCII password
of at least 24 characters. Authenticate as `preview` on your own devices.
Keep the URLs on the private LAN. Stop the server after acceptance. If trusted
private TLS is unavailable, record the physical preview as blocked.

The preview retains the existing service URLs and uses local fixtures. For
hands-on testing, start the server with `--device-fixture --allow-postcodes`.
In an empty disposable preview profile visit `/__preview__/test-campaign`,
choose **Prepare test Campaign**, and open Public preview. This opt-in setup
page uses a synthetic Newton Aycliffe Campaign and does not overwrite existing
preview progress. It is outside the application inventory and returns 404
unless explicitly enabled. The optional postcode setting enables the existing
Postcodes.io lookup only. Counter, feedback and other external app fetches
stay blocked. Use the live site separately for authorised hosted Boot Room.

The existing Keep manual backup upload rejected the valid synthetic file
because its UI passes the validated payload back to the backup validator.
The accepted asset is unchanged. The setup page avoids depending on that
separate maintenance item. The cookie-only install handover has its own test.

## Headquarters device checklist

Record each row independently on Big Boy, iPhone and iPad. Repeat on iPad
portrait and landscape. Record device, browser or installed mode, preview
slot, canonical update timestamp, old or new profile, outcome and evidence
reference. Keep personal Campaign and authentication details out of evidence.

| Gate | Owner action and expected result |
|---|---|
| Existing installation continuity | In the existing production app, record current route, Campaign, Call Sign and install behaviour as a read-only baseline. Separately start with an installation of the approved **preview** on the same private origin. Switch and roll back, relaunch, and confirm the same Campaign, Pigeon name, Challenges and manifest identity. A private origin cannot prove an existing production icon will migrate. Repeat production continuity following a separately authorised cutover. |
| Fresh native installation | From a clean preview browser profile, open Keep the Magic and perform native installation. Launch the new icon. Repeat with a disposable preview Campaign and verify cookie-only handover and the existing backup format without allocating a fresh Counter identity. |
| First-open Stats PDF | From a newly opened Campaign, open Stats once. Start a timer and observe PDF readiness. Attempt Save, Print and Share without refreshing. Record failures and whether one reload recovers. In headless testing Preparing PDF persisted on first open on both Stage 1 and Stage 2. Export passed after reload. Keep this as an explicit investigation item. |
| Native Save, Print and Share | Save and inspect a PDF for club, Call Sign and pages. Open system print preview to verify content without sending a print job. Open the native share sheet and inspect the attachment. Check Share and Keep return to the same Campaign. |
| Authenticated hosted Boot Room | Use the existing hosted service and an authorised test identity. Verify the legitimate session and expected private state, then sign out through the normal control in that test profile. Separately verify isolated candidate entry and return against the anonymous fixture. Joint candidate-to-Worker authenticated acceptance needs an approved private same-origin authenticated route or a separately authorised cutover. |
| Clean and warm isolation | Open both previews in clean profiles and repeat from an existing preview install and previously visited tab. Check refresh, back and forward and reload after a switch. Confirm an approved Public receipt and white-disc crest. Confirm Shed can show its Astral Splash independently. |
| Bookmarks and direct links | Open `/clubfinder.html` with a query and fragment, `/clubfinder.html?stats=1`, `/beta/index.html`, `/beta/club-details.html?club=Trafford` and the Keep entry. Verify approved Public framing, query/hash retention and Trafford's no-link state. Check Stats, Challenges and Barry Air returns on the same origin. |
| Unpromoted marker | Use a private Shed Git revision with a test marker in its Splash launch script. Confirm it renders in Shed. Probe Public cold and warm routes and verify that it never renders or is requested. The automated fixture creates this revision in a separate local clone. |
| Canonical competition continuity | Compare the bytes and timestamp at `/competition.json` on both origins before and after a pointer switch. The application and factual rollback must leave the canonical feed alone. Use only a synthetic update to test advancement. |
| Atomic rollback | In disposable state, activate a second slot after saving a disposable Campaign in the first. Keep the origin while rolling back and reloading. Verify the former receipt, same Campaign and Call Sign, unchanged canonical feed and independent Shed. |

To rehearse the pointer using the accepted artifact in both local slots, keep
the server running and use a second terminal with the same state path.

```sh
python -m updater.preview_release_delivery --state "$state" stage rehearsal
python -m updater.preview_release_delivery --state "$state" activate rehearsal --expect approved
python -m updater.preview_release_delivery --state "$state" rollback --expect rehearsal
python -m updater.preview_release_delivery --state "$state" status
```

Those owner slots contain identical approved application bytes. Their distinct
receipts demonstrate the pointer transition. The automated rehearsal uses two
distinguishable artifacts and issues HTTP requests across the atomic switch
to verify that the actual content matches each receipt.

## Evidence record

| Evidence type | Status |
|---|---|
| Automated build and HTTP | 185 approved files regenerated twice, pinned approval, two Shed revisions, fail-closed Public serving, matching canonical feed with a simulated update, and concurrent reads across rollback. |
| Simulated browser | Actual preview listeners, a rendered Shed marker absent from Public cold and warm routes, direct bookmarks, Trafford, isolated Boot Room fixture, rollback preserving the saved Campaign, and cookie-only installed handover. Stage 2 PDF/print and service contract checks are retained. |
| Physical owner | Pending, including first-open Stats, native installation and sharing, live authenticated Boot Room, and production installed continuity after a separately authorised cutover. |

Stop at Headquarters review. A production delivery process requires a separate
route change and cutover decision. This preview uses no additional paid service.
