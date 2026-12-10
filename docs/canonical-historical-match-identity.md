# CCA-06A canonical historical match identity

This opt-in chronology producer reads a competition feed and writes a separate candidate feed and a reconciliation receipt. It has no network calls or dependencies beyond Python. The existing publication chain does not invoke it.

```sh
python -B updater/canonical_historical_matches.py \
  --input competition.json \
  --output /tmp/cca-06a-competition.json \
  --receipt /tmp/cca-06a-producer.json
python -B -m unittest discover -s tests -p test_canonical_historical_matches.py
```

## Historical event contract

The historical index uses a deterministic identifier over season, dated round including replay role, and oriented participant identity. Score, winner and venue do not form part of that identifier. The index retains the distinct source observations verbatim, including original labels, scores, venues and disposition evidence. The versioned evidence file can pair source spellings for a specific match in the reviewed season. It does not make those spellings interchangeable across the whole competition or in ground lookup.

A played result, voided score and administrative result have distinct observed states. Winner assertions remain source observations. The index does not issue a custody decision. Contradictory observations and conflicting venues retain all source observations in an ambiguous group, without receiving a canonical event entry. The three events touching the season’s held Hallen and Roman Glass St George disposition stay quarantined. Rows without enough information to establish an identity remain visible as unindexed observations.

The legacy feed projection supplements existing name-normalised alias histories with verified played rows from other buckets only when the entire connected alias family shares an unambiguous sourced event. It keeps source row labels and metadata, never synthesises a venue, and never removes an original observation or updates the existing `results` pointers. Match-specific evidence can deduplicate the index without applying a broad club alias. Reconciliation skips held or conflicting events and preserves the canonical fixture catalogue.

The framed and standalone engines can consume the same candidate feed with independently pinned source revisions. They still use their existing history display and custody logic. An index identity does not itself remove duplicate display cards, decide physical-flight eligibility or resolve a custody hold.

## Review and replay

The output file is a candidate. To evaluate it, record it in a disposable local Git revision, run the permanent CCA diagnostic with both engine source pins and the accepted baseline, and compare the complete forward and reverse receipts. Apply the producer to its own output to verify byte-identical regeneration and zero further history additions. Keep the input feed and each observed source row for provenance review.

Future integration into a publishing producer, consumer changes and administrative clearance require separate review.
