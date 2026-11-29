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

Run again on 29 Nov 2026 after the last fixes (names beside a twin, Arabic names, HTML files, amounts): 81.9%
(6,762 of 8,254) and 1,608 false positives, both the same as just before them. The table is the
older run. Twins are drawn at random, so one or two values and the gate count move from run to run.

The tune half moved the same way (46.1% → 81.1%), so the gains carry over to unseen documents.

*Round-trip error*: sealing then restoring does not give back exactly the user's text. The "before"
counts include documents that differ only inside a URL; the "after" counts do not: 97 held-out
documents still differ there, because restore never writes real values into a link, so a link the
AI writes cannot leak them (exfiltration guard). That is by design and now counted apart.

## Rules + Gemini Nano (Chrome)

Nano runs only inside Chrome, about 2 to 5 seconds per document, so this is a **sample**, not the whole
held-out half: 180 held-out documents spread evenly (100 wikineural, 20 of each other set), 376
must-protect values, 9,003 words. Same scoring as above. Each document is sent to Nano once, with the
app's own prompt, schema and time limits (`scripts/nano-eval.js`); both columns use the same answers.

| Dataset | Docs | Must-protect: rules → rules + Nano | Person names only | False positives: rules → + Nano |
|---|---|---|---|---|
| wikineural (real text) | 100 | 28/51 → **49/51** | 28/51 → 49/51 | 6 → 4 |
| nemotron | 20 | 71/77 → **77/77** | 18/18 → 18/18 | 3 → 9 |
| gretel_en | 20 | 71/76 → **76/76** | 8/12 → 12/12 | 2 → 5 |
| ai4privacy | 20 | 73/101 → **86/101** | 7/18 → 13/18 | 14 → 25 |
| gretel_finance | 20 | 59/71 → **67/71** | 34/41 → 38/41 | 33 → 72 |
| **All** | **180** | **302 → 355 of 376 (80.3% → 94.4%)** | **95 → 130 of 140 (67.9% → 92.9%)** | **58 → 115 (6.4 → 12.8 /1k words)** |

- **The trade-off.** Nano adds recall and false positives together: +14 points of recall for +6.3 false
  positives per 1,000 words, two thirds of them in one financial set. They cost readability, not privacy.
  Round-trip errors in the sample: 0. No value protected by the rules alone was exposed by adding Nano.
- **Which run this is.** Measured on 29 Nov 2026 in Chrome 158, with every prompt going through Firebase AI Logic
  (`ONLY_ON_DEVICE`): 180 documents, no failed prompt, 5 answers cut short, median 2.6 s per document, no network
  request during the run. The run before it, when `models.ts` called Chrome's Prompt API directly, gave 357 of
  376 (94.9%) and 133 of 140 names; two values of difference is within what Nano changes from one run to the next.
- **A third run, and a lower one.** Run again the same evening after the last fixes: 349 of 376 (92.8%), 128 of 140
  names, 160 false positives (17.8 /1k words); one prompt timed out (Nano was starting) and 10 answers were cut short.
  The same answers scored with the code before the fixes give 349 and 162: the fixes did not move it, Nano did. Two
  small filters came after this run and are not in it (a day without a year; "List every person" taken for a name). Take
  the three runs together: **92.8% to 94.9%**. No value protected by the rules alone was exposed in any of them.
- **Cost of going through the SDK.** It opens a new Chrome session for every prompt. Measured on one short
  message (6 prompts each way): first word after 0.9 s, against 0.12 s when a warm session was cloned; about
  0.8 s more per prompt.
- **First measure.** Before answers cut short were kept, 13 of 180 prompts failed and recall was 90.2%; now
  none fails (a few answers are cut short and their items kept). Nano's answers vary from run to run, so part
  of the difference is chance. On the first run's answers, the filter (placeholders, quantities, form words,
  matches inside words) took false positives from 115 to 102 with the same recall.
- **Ordinary prompts.** The datasets hold no plain questions, and Nano often returns the request itself as
  an "other" item, which was then sealed as a company. On 40 ordinary prompts we wrote (English and French,
  nothing personal in them), 19 were altered at first, 1 now.
- **Long documents.** A 5-page document with 92 unusual names: rules alone seal none of them (the gate shows
  all 92 for confirmation), Nano seals all 92. Reading it takes Nano about 85 s, in the background from the
  moment the file is attached.
  A second file, made to be harder (92 invented names that share first names and surnames, and a message sent
  while Nano was still reading): the gate stopped and asked about 4 names, and one first name left next to a twin
  surname ("Ulbett", in a pair whose surname was already sealed), without a warning. Reading took 102 s.
  The gate now asks about an unknown capitalised word beside a one-word twin, in both orders. On the held-out half it
  newly asked about 29 of 2,843 documents: 29 real half-names caught, for 59 needless suggestions.
- **Sending right after attaching.** In a visible window, one run each, time from Enter to the request: the three
  sample files with Enter about a second after attaching, 58 s at first, 27 s now; the same files and an image, as
  soon as the image is ready, 59 s at first (50 s after attaching), 24 s now (18 s after attaching); after a pause,
  1.4 s. Sending used to interrupt the reading of the files it needed and to read every file a second time; a file
  Nano has read to the end is no longer read again to be sent, as was already the case for long documents.
  What is left is Nano's first reading of each file.
- **Tried and dropped.** Taking the emails, phones and accounts the rules seal out of the text Nano reads: on 180 tune
  documents, 7% less time, but 326 of 350 values against 332. Hiding known values from the second reading: Nano lists
  the marks instead.
- **Requests sealed by mistake.** 48 short requests that hold nothing personal, in English and French (written for
  this check, half to tune on): Nano made the app swap something in 7 of 24, now 1; on the other half 4 of 24, now 3.
  On the 180 held-out documents, the same Nano answers before and after: 358 of 376 values (95.2%), 133 names and 152
  false positives, all unchanged. This fourth run of Nano found a little more than the table above, and sealed more.
- **A stand-in written in the other alphabet.** The flag compares sounds. Arabic spellings of the stand-in names from
  Wikidata, half of the names to tune on, first names with surnames, on the other half: 77.4% of whole names
  recognised, now 92.8% (1,308 of 1,409). On 1,000 Arabic WikiANN sentences with 200 stand-ins per culture, the extra
  flags where nothing was rewritten are about 1 in 25,000 pairs (264 to 288 in 600,000).
  A short name ("Léa Roux"), a translated one ("Guillaume" as وليم) and a first name alone can still pass without a flag.
- **Small sample.** With 20 documents, one document moves a row by several points: read the total
  row and the direction, not the decimals. One machine, one Chrome version. The filters were improved between
  the two runs on tune documents, ordinary prompts and our own test files, never on held-out ones.

## Documents

`src/redteam/office.test.ts` reads files written by Word, Excel and PowerPoint themselves
(`scripts/make-office-files.ps1`: .docx .doc .rtf .odt .pdf, .xlsx .ods, .pptx .odp .pdf). Everything their
reader sees must be read, and nothing planted as hidden: hidden, white, tiny and black-marked text, tracked
deletions, comments, hidden rows, columns, sheets, slides and shapes, speaker notes, off-slide text, text
under a black shape. 45 more Word files (`scripts/make-shape-files.ps1`) draw a shape over a line in nine ways,
in five formats: the covered line is never read. Only the PDF reader knows exactly what is covered; the others
leave out every paragraph the shape could cover, or refuse the file when its place cannot be known. All checks pass; mammoth, an independent reader, finds no visible word that ours
misses. PDF pages are drawn and text without ink is left out (`src/core/documents.test.ts`).

Images are read in English, French and Arabic in one pass (`src/core/image.ts`). Measured on twelve pictures drawn for
this, in a browser, English and French alone against all three: words read on the eight Latin pictures 413 and 413 of 420; Arabic
words on the other four 0 and 76 of 77; time on the eight Latin pictures 3.6 s and 4.1 s in all. A Latin word beside Arabic was misread
once ("AB123456" as "88123456"), so a page with Arabic is read a second time without it and the surer reading wins.
Printed text drawn by us, two fonts, no photographs: read it as "does not break", not as an accuracy figure.

`src/redteam/encoded.test.ts`: 30 encodings of the same personal data (entities, JSON, URL and mail escapes,
base64 in six forms, base32, hex, character codes, letter spacing). 22 left readable before, none now.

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
  65%). Gemini Nano, when Chrome has it, closes nearly all of this gap (see its section); without it, it stays.
- **gretel_finance "name" labels** include headings, placeholders and nouns, so part of its gap is
  label noise rather than a miss.
- **Companies** (~20–53%) and **special categories** (~9%) are weak in the rules tier.
- **False positives rose** from 4.1 to 6.5 per 1,000 words. Sampling them, most are real identifiers
  the datasets did not label (transaction ids, policy numbers, placeholder accounts); a sealed one
  costs readability, not privacy, and restores exactly.
- The gate blocked 51 of 2,843 held-out documents (1.8%) before anything left; the user then reviews.
