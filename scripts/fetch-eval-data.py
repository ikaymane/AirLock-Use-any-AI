"""Usage: python -I scripts/fetch-eval-data.py .eval-data

Fetch the approved public PII datasets (samples) into .eval-data/ as normalised JSONL:
{"id", "lang", "text", "spans": [{"start", "end", "label", "value"}]}. Data only, never executed."""
import ast, json, os, sys, time, urllib.request, urllib.parse

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
UA = {"User-Agent": "dataset-eval"}


def get(url, headers=None):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={**UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:  # rate limits / transient
            time.sleep(2 + attempt * 3)
            last = e
    raise last


def rows(ds, split, n, offset=0):
    out = []
    while len(out) < n:
        q = urllib.parse.urlencode({"dataset": ds, "config": "default", "split": split, "offset": offset + len(out), "length": min(100, n - len(out))})
        j = json.loads(get("https://datasets-server.huggingface.co/rows?" + q))
        batch = [r["row"] for r in j.get("rows", [])]
        if not batch:
            break
        out += batch
        time.sleep(2.5)  # the rows API rate-limits
    return out


def write(name, recs):
    with open(os.path.join(OUT, name + ".jsonl"), "w", encoding="utf8") as f:
        for r in recs:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(name, len(recs), "records,", sum(len(r["spans"]) for r in recs), "labelled values")


def spans_from_offsets(text, spans):
    out = []
    for s in spans:
        a, b = int(s["start"]), int(s["end"])
        out.append({"start": a, "end": b, "label": s["label"], "value": text[a:b]})
    return out


# 1) Gretel synthetic PII finance, multilingual (Apache-2.0): 1,500 test rows, grouped by language
fin = rows("gretelai/synthetic_pii_finance_multilingual", "test", 1500)
recs = []
for r in fin:
    sp = json.loads(r["pii_spans"]) if isinstance(r["pii_spans"], str) else r["pii_spans"]
    recs.append({"id": f"fin-{r['index']}", "lang": r["language"], "doc": r.get("expanded_type"), "text": r["generated_text"], "spans": spans_from_offsets(r["generated_text"], sp)})
write("gretel_finance", recs)

# 2) Gretel PII masking EN (Apache-2.0): 600 test rows; entities are strings -> locate them
en = rows("gretelai/gretel-pii-masking-en-v1", "test", 600)
recs = []
for r in en:
    ents = ast.literal_eval(r["entities"]) if isinstance(r["entities"], str) else r["entities"]
    sp = []
    for e in ents:
        v = e["entity"]
        i = r["text"].find(v)
        while i != -1:
            sp.append({"start": i, "end": i + len(v), "label": e["types"][0], "value": v})
            i = r["text"].find(v, i + 1)
    recs.append({"id": f"gen-{r['uid']}", "lang": "English", "doc": r.get("document_type"), "text": r["text"], "spans": sp})
write("gretel_en", recs)

# 3) NVIDIA Nemotron-PII (CC BY 4.0): 1,000 test rows
nem = rows("nvidia/Nemotron-PII", "test", 1000)
recs = []
for r in nem:
    sp = ast.literal_eval(r["spans"]) if isinstance(r["spans"], str) else r["spans"]
    recs.append({"id": f"nem-{r['uid']}", "lang": "English", "doc": r.get("document_type"), "text": r["text"], "spans": spans_from_offsets(r["text"], sp)})
write("nemotron", recs)

# 4) ai4privacy pii-masking-300k (custom licence, internal eval only): first ~1.5 MB of FR and EN validation
base = "https://huggingface.co/datasets/ai4privacy/pii-masking-300k/resolve/main/data/validation/"
recs = []
for fname, lang in [("french_openpii_8k.jsonl", "French"), ("1english_openpii_8k.jsonl", "English")]:
    raw = get(base + fname, {"Range": "bytes=0-1500000"}).decode("utf8", "ignore")
    for line in raw.split("\n")[:-1]:  # last line may be cut
        try:
            r = json.loads(line)
        except Exception:
            continue
        text = r.get("source_text") or r.get("text")
        mask = r.get("privacy_mask") or []
        if isinstance(mask, str):
            mask = json.loads(mask)
        sp = [{"start": m["start"], "end": m["end"], "label": m["label"], "value": m.get("value", text[m["start"]:m["end"]])} for m in mask]
        recs.append({"id": f"a4p-{r.get('id', len(recs))}", "lang": lang, "text": text, "spans": sp})
write("ai4privacy", recs)

# 5) WikiNEURAL (CC BY-NC-SA, internal eval only): real Wikipedia sentences, FR and EN, person names (PER)
recs = []
for split, lang in [("test_fr", "French"), ("test_en", "English")]:
    for k, r in enumerate(rows("Babelscape/wikineural", split, 800)):
        text, sp, pos, cur = "", [], 0, None
        for tok, tag in zip(r["tokens"], r["ner_tags"]):
            if text:
                text += " "
            start = len(text)
            text += tok
            if tag == 1:  # B-PER
                cur = {"start": start, "end": len(text), "label": "person"}
                sp.append(cur)
            elif tag == 2 and cur is not None:  # I-PER
                cur["end"] = len(text)
            else:
                cur = None
        for s in sp:
            s["value"] = text[s["start"]:s["end"]]
        recs.append({"id": f"wiki-{lang[:2]}-{k}", "lang": lang, "text": text, "spans": sp})
write("wikineural", recs)
