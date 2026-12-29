"""
humanize.py - tira a impressão de máquina de um rascunho (pt-BR).

Três passes, nesta ordem:

  1. INVISÍVEIS  apaga ou normaliza caracteres que teclado humano não produz:
                 zero-width, word joiner, soft hyphen, BOMs, tags Unicode,
                 espaços não quebráveis e finos.
  2. TIPOGRÁFICOS travessão vira vírgula, meia-risca vira hífen, aspas curvas
                 viram retas, reticências viram três pontos, marcador vira hífen.
  3. LEXICAIS    troca o léxico de vícios em slop.json por palavras simples,
                 preservando maiúsculas e sem tocar em URLs.

Estruturas delatoras (tríade, "não é só X, é Y", muro de hashtags) são
REPORTADAS, nunca reescritas automaticamente - reescrever a forma de uma frase
exige julgamento.

Uso:
  node career-tools/run-python.mjs .claude/skills/li-human/humanize.py draft.txt
  node career-tools/run-python.mjs .claude/skills/li-human/humanize.py draft.txt --report
  node career-tools/run-python.mjs .claude/skills/li-human/humanize.py - --report
  node career-tools/run-python.mjs .claude/skills/li-human/humanize.py draft.txt --json
  node career-tools/run-python.mjs .claude/skills/li-human/humanize.py draft.txt -o clean.txt
"""

import argparse
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
LEX = os.path.join(HERE, "slop.json")

URL_RE = re.compile(r"https?://\S+|www\.\S+|\S+@\S+\.\S+")
SENT_RE = re.compile(r"[^.!?\n]+[.!?]*")
URL_TOKEN = "\x00URL{}\x00"

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", newline="\n")
    except Exception:
        pass


def load_lexicon(path=LEX):
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def _cp(spec):
    if "-" in spec:
        a, b = spec.split("-", 1)
        return int(a.strip()[2:], 16), int(b.strip()[2:], 16)
    return int(spec.strip()[2:], 16)


def protect_urls(text):
    found = []

    def _stash(match):
        found.append(match.group(0))
        return URL_TOKEN.format(len(found) - 1)

    return URL_RE.sub(_stash, text), found


def restore_urls(text, found):
    for i, url in enumerate(found):
        text = text.replace(URL_TOKEN.format(i), url)
    return text


def pass_invisible(text, lex):
    hits = []
    for entry in lex["invisible"]:
        cp = _cp(entry["cp"])
        if isinstance(cp, tuple):
            pattern = "[" + chr(cp[0]) + "-" + chr(cp[1]) + "]"
        else:
            pattern = re.escape(chr(cp))
        count = len(re.findall(pattern, text))
        if not count:
            continue
        hits.append({"name": entry["cp"] + " " + entry["name"], "count": count, "action": entry["action"]})
        if entry["action"] == "delete":
            text = re.sub(pattern, "", text)
        else:
            text = re.sub(pattern, " ", text)
    other = [ch for ch in text if unicodedata.category(ch) == "Cf"]
    if other:
        hits.append({"name": "other invisible format chars", "count": len(other), "action": "delete"})
        text = "".join(ch for ch in text if unicodedata.category(ch) != "Cf")
    return text, hits


def pass_typographic(text, lex):
    hits = []
    for entry in lex["typographic"]:
        ch = entry["from"]
        count = text.count(ch)
        if not count:
            continue
        hits.append({"name": ch + " " + entry["name"], "count": count, "to": entry["to"].strip() or "(espaço)"})
        if ch == "\u2014":
            text = re.sub(r"\s*\u2014\s*", ", ", text)
        elif ch == "\u2013":
            text = re.sub(r"\s*\u2013\s*(?=\d)", "-", text)
            text = re.sub(r"\s+\u2013\s+", ", ", text)
            text = text.replace("\u2013", "-")
        else:
            text = text.replace(ch, entry["to"])
    text = re.sub(r",\s*([,.;:!?])", r"\1", text)
    text = re.sub(r",\s*\n", "\n", text)
    return text, hits


def _match_case(src, repl):
    if not repl:
        return repl
    if src.isupper() and len(src) > 1:
        return repl.upper()
    if src[:1].isupper():
        return repl[:1].upper() + repl[1:]
    return repl


def _lex_pattern(find):
    return re.compile(r"\b" + re.escape(find).replace(r"\ ", r"\s+") + r"\b", re.IGNORECASE)


def pass_lexical(text, lex):
    hits = []
    entries = sorted(lex["phrases"] + lex["words"], key=lambda e: len(e["find"]), reverse=True)
    for entry in entries:
        find = entry["find"]
        repl = entry.get("replace", "")
        pattern = _lex_pattern(find)
        count = len(pattern.findall(text))
        if not count:
            continue
        hits.append({"find": find, "replace": repl or "(removido)", "count": count, "family": entry.get("family", "")})
        text = pattern.sub(lambda m, r=repl: _match_case(m.group(0), r), text)
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"(?m)^[ \t]*[,.;:][ \t]*", "", text)
    text = re.sub(r"[ \t]+([,.;:!?])", r"\1", text)
    text = re.sub(r"(?m)^[ \t]+$", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    text = re.sub(
        r",\s*(também|então|ainda|basicamente|no fim)\s*,\s*",
        lambda m: ". " + m.group(1)[:1].upper() + m.group(1)[1:] + ", ",
        text,
        flags=re.IGNORECASE,
    )
    return text, hits


def scan_structures(text, lex):
    flags = []
    for s in lex["structures"]:
        count = len(re.findall(s["regex"], text, re.MULTILINE))
        if count:
            flags.append({"name": s["name"], "count": count, "fix": s["fix"]})
    sents = [s.strip() for s in SENT_RE.findall(text) if len(s.split()) > 2]
    if len(sents) >= 4:
        lens = [len(s.split()) for s in sents]
        mean = sum(lens) / len(lens)
        if mean > 0:
            var = sum((n - mean) ** 2 for n in lens) / len(lens)
            cv = (var ** 0.5) / mean
            if cv < 0.35:
                flags.append({
                    "name": "Frases com tamanho uniforme (variação %.2f)" % cv,
                    "count": 1,
                    "fix": "Misture frase curta com frase longa; corte frases que só preenchem espaço.",
                })
    return flags


def humanize(text, lex):
    text, urls = protect_urls(text)
    text, invisible = pass_invisible(text, lex)
    text, typographic = pass_typographic(text, lex)
    text, lexical = pass_lexical(text, lex)
    text = restore_urls(text, urls)
    report = {
        "invisible": invisible,
        "typographic": typographic,
        "lexical": lexical,
        "structures": scan_structures(text, lex),
    }
    return text.strip() + "\n", report


def render_report(report, out=sys.stderr):
    w = out.write
    sections = [
        ("1. CARACTERES INVISÍVEIS", report["invisible"]),
        ("2. TIPOGRAFIA", report["typographic"]),
        ("3. LÉXICO DE VÍCIOS", report["lexical"]),
    ]
    total = sum(h["count"] for _, hits in sections for h in hits)
    w("\nRELATÓRIO DO HUMANIZE\n")
    w("%d artefatos de máquina removidos, %d estruturas delatoras sinalizadas para reescrita\n\n"
      % (total, len(report["structures"])))
    for title, hits in sections:
        w(title + "\n")
        if not hits:
            w("  Nada.\n")
        for h in hits:
            if "to" in h:
                w("  - %s x%d -> %s\n" % (h["name"], h["count"], h["to"]))
            elif "replace" in h:
                w("  - \"%s\" -> \"%s\" x%d (%s)\n" % (h["find"], h["replace"], h["count"], h["family"]))
            else:
                w("  - %s x%d (%s)\n" % (h["name"], h["count"], h["action"]))
        w("\n")
    w("4. ESTRUTURAS DELATORAS (não corrigidas automaticamente - reescreva você)\n")
    if not report["structures"]:
        w("  Nada.\n")
    for s in report["structures"]:
        w("  - %s x%d\n    → %s\n" % (s["name"], s["count"], s["fix"]))
    if total == 0 and not report["structures"]:
        w("\nLIMPO - nada para tirar.\n")


def main():
    ap = argparse.ArgumentParser(description="Tira artefatos de máquina de um rascunho (pt-BR).")
    ap.add_argument("input", nargs="?", default="-")
    ap.add_argument("-o", "--out", default=None)
    ap.add_argument("--report", action="store_true")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--lexicon", default=LEX)
    args = ap.parse_args()

    lex = load_lexicon(args.lexicon)
    if args.input == "-":
        text = sys.stdin.read()
    else:
        with open(args.input, "r", encoding="utf-8") as fh:
            text = fh.read()
    clean, report = humanize(text, lex)
    if args.json:
        print(json.dumps({"text": clean, "report": report}, ensure_ascii=False, indent=2))
        return
    if args.out:
        with open(args.out, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(clean)
        sys.stderr.write("gravado %s\n" % args.out)
    else:
        sys.stdout.write(clean)
    if args.report:
        render_report(report)


if __name__ == "__main__":
    main()
