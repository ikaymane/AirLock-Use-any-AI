# Airlock on independent PII datasets

What this measures: does a value that the dataset's authors labelled as personal still appear in the
text Airlock would send to the cloud? Rules tier only (no Gemini Nano) unless a section says otherwise,
default policy (amounts stay readable). Numbers are aggregates; no dataset rows or values are reproduced here.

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

## Rules + Gemini Nano (Chrome)

Nano runs only inside Chrome, about 2 to 5 seconds per document, so this is a **sample**, not the whole
held-out half: 180 held-out documents spread evenly (100 wikineural, 20 of each other set), 376
must-protect values, 9,003 words. Same scoring as above. Each document is sent to Nano once, with the
app's own prompt, schema and 8 s limit (`scripts/nano-eval.js`); both columns use the same answers.

| Dataset | Docs | Must-protect: rules → rules + Nano | Person names only | False positives: rules → + Nano |
|---|---|---|---|---|
| wikineural (real text) | 100 | 28/51 → **47/51** | 28/51 → 47/51 | 6 → 7 |
| nemotron | 20 | 71/77 → **77/77** | 18/18 → 18/18 | 3 → 10 |
| gretel_en | 20 | 71/76 → **76/76** | 8/12 → 12/12 | 2 → 3 |
| ai4privacy | 20 | 73/101 → **78/101** | 7/18 → 10/18 | 14 → 34 |
| gretel_finance | 20 | 58/71 → **61/71** | 33/41 → 35/41 | 33 → 48 |
| **All** | **180** | **301 → 339 of 376 (80.1% → 90.2%)** | **94 → 122 of 140 (67.1% → 87.1%)** | **58 → 102 (6.4 → 11.3 /1k words)** |

- **The trade-off.** Nano adds recall and false positives together: +10 points of recall for +5 false
  positives per 1,000 words (of those Nano adds, about half are tagged as companies, a quarter as
  national IDs). They cost readability, not privacy. Round-trip errors in the sample: 0.
- **Nothing got worse.** No value protected by the rules alone was exposed by adding Nano.
- **Filter.** Looking only at tune documents, Nano items that protect no one are now dropped
  (placeholders, quantities and years tagged as companies, form words, matches inside other words),
  and a link tagged as a company keeps its scheme. Held-out false positives 115 → 102 (wikineural
  14 → 7), round-trip errors 1 → 0, recall unchanged (339/376).
- **Ordinary prompts.** The datasets hold no plain questions, and Nano often returns the request itself
  as an "other" item ("Traduis ce texte en anglais"), which was then sealed as a company. On 40 ordinary
  prompts we wrote (English and French, nothing personal in them; written after the rule), 19
  were altered before, 3 after. The 3 hold a capitalised word, which could be a name, so they stay protected.
- **Nano is not always there.** 13 of 180 prompts (7%) ran past 8 s; those documents count above with
  the rules tier only, as they do in the app.
- **Small sample.** With 20 documents, one document moves a row by several points: read the total
  row and the direction, not the decimals. One machine, one Chrome version.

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
  65%). Gemini Nano, when Chrome has it, closes most of this gap (see its section); without it, it stays.
- **gretel_finance "name" labels** include headings, placeholders and nouns, so part of its gap is
  label noise rather than a miss.
- **Companies** (~20–53%) and **special categories** (~9%) are weak in the rules tier.
- **False positives rose** from 4.1 to 6.5 per 1,000 words. Sampling them, most are real identifiers
  the datasets did not label (transaction ids, policy numbers, placeholder accounts); a sealed one
  costs readability, not privacy, and restores exactly.
- The gate blocked 51 of 2,843 held-out documents (1.8%) before anything left; the user then reviews.
