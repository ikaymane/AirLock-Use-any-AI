# Airlock on independent PII datasets

What this measures: does a value that the dataset's authors labelled as personal still appear in the
text Airlock would send to the cloud? Rules tier only (no Gemini Nano), default policy (amounts stay
readable). Numbers are aggregates; no dataset rows or values are reproduced here.

## Data

5,541 documents from five public datasets, labelled by their authors, not by us. They are not in this
repository; `python -I scripts/fetch-eval-data.py .eval-data` downloads them, and
`EVAL_SPLIT=heldout npx vitest run src/redteam/eval.test.ts` scores them.

| Dataset | Docs | Languages | Licence |
|---|---|---|---|
| gretelai/synthetic_pii_finance_multilingual (test) | 1,500 | EN FR DE NL ES IT SV | Apache-2.0 |
| gretelai/gretel-pii-masking-en-v1 (test) | 600 | EN | Apache-2.0 |
| nvidia/Nemotron-PII (test) | 1,000 | EN | CC BY 4.0 |
| ai4privacy/pii-masking-300k (validation, FR+EN sample) | 841 | FR EN | custom, evaluation only |
| Babelscape/wikineural (test, person names) | 1,600 | FR EN, real Wikipedia text | CC BY-NC-SA, evaluation only |

**Anti-overfitting rule.** Each dataset is split 50/50 by a hash of the document id. Detector work
looked only at misses in the *tune* half. The numbers below are the *held-out* half, which was never
inspected. Every fix is a general rule (a label vocabulary, a shape, a street type), never a value
from the data. One slip was caught and undone: a handful of rare first names copied from tune misses
were removed from the name list before any held-out run counted.

**Must-protect** = names, usernames, contact details, government IDs, financial and account numbers,
secrets, medical/customer/employee/device IDs, plates, IPs, street addresses, dates of birth, GPS.
Companies and special categories (religion, politics, health status words…) are reported apart.

## Held-out results, before → after

| Dataset | Must-protect recall | False positives / 1k words | Round-trip errors |
|---|---|---|---|
| ai4privacy | 40.1% → **81.7%** | 4.2 → 5.7 | 17 → 0 |
| gretel_en | 55.1% → **93.0%** | 6.3 → 8.0 | 7 → 0 |
| gretel_finance | 50.2% → **73.3%** | 4.1 → 8.4 | 123 → 3 |
| nemotron | 48.7% → **88.4%** | 4.4 → 3.4 | 44 → 0 |
| wikineural (real text) | 31.1% → **64.9%** | 1.9 → 2.7 | 0 → 0 |
| **All, 2,843 held-out docs** | **47.6% → 81.8%** | 4.1 → 6.5 | 191 → 3 |

The tune half moved the same way (46.1% → 81.1%), so the gains carry over to unseen documents.

*Round-trip error*: sealing then restoring does not give back exactly the user's text. The "before"
counts include documents that differ only inside a URL; the "after" counts do not: 97 held-out
documents still differ there, because restore never writes real values into a link, so a link the
AI writes cannot leak them (exfiltration guard). That is by design and now counted apart.

## What changed

1. **Exact round trip.** A value cut out of a word is widened to the whole word; edge punctuation
   stays outside identifiers; each other case or layout of a known value gets its own variant of the
   fake, so restore is exact; fake pools can no longer run out (two real values never share a fake);
   a name part never takes a fake that is a word of the user's text.
2. **Labelled fields.** `Label: value`, `key = value`, JSON, XML and attributes, in English, French,
   Spanish, Italian, German, Dutch, Nordic and Portuguese labels. The label types the value.
3. **Identifier shapes.** Record numbers, long digit runs, card-shaped groups, UUIDs, MAC addresses,
   GPS pairs, handles, French ordinal dates.
4. **Names.** ~1,500 common first names across regions, word-by-word lookup; ambiguous names need a
   surname; form words and Title Case headings are never names.
5. **Streets.** USPS/UK/India street types, Nordic and Dutch compound streets, Romance street words,
   unit lines.
6. **Tables.** CSV/TSV/markdown headers type their columns; key/value tables are read row by row.
7. **Security.** Two quadratic regex shapes (`\s*[:#]?\s*` and `\s*(?:No|#)?\s*`) made a pasted line
   of spaces take seconds (NHS + 100k spaces: 10 s). Rewritten linear, with DoS bombs for every new
   rule. The gate now knows the fake variants, and a name hit is excused only when what sticks out of
   a fake is a form word, never an unknown word that could be a real surname.

## Honest limits

- **Names in free text without a cue or a known first name** are the main miss (real Wikipedia names:
  65%). Gemini Nano, when Chrome has it, is the tier meant to close this gap; it is not measured here.
- **gretel_finance "name" labels** include headings, placeholders and nouns, so part of its gap is
  label noise rather than a miss.
- **Companies** (~20–53%) and **special categories** (~9%) are weak in the rules tier.
- **False positives rose** from 4.1 to 6.5 per 1,000 words. Sampling them, most are real identifiers
  the datasets did not label (transaction ids, policy numbers, placeholder accounts); a sealed one
  costs readability, not privacy, and restores exactly.
- The gate blocked 51 of 2,843 held-out documents (1.8%) before anything left; the user then reviews.
