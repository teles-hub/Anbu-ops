"""
detect.py - painel de cinco checagens de "cara de máquina" para texto pt-BR.

O que é: cinco heurísticas locais modeladas nos sinais que detectores públicos
medem - variação de tamanho de frase, concretude, vocabulário batido, impressão
tipográfica e voz. Tudo é calculado na máquina do usuário; nada é enviado.

O que NÃO é: GPTZero, Originality, Copyleaks, Winston ou Turnitin. Não chama
API deles e não promete o veredito deles. Corrigir o que medem tende a mexer
nesses números também, mas a única afirmação honesta é a desta linha.

Cada checagem devolve uma nota HUMANA de 0 a 100. Quanto maior, melhor.

Uso:
  node career-tools/run-python.mjs .claude/skills/li-human/detect.py draft.txt
  node career-tools/run-python.mjs .claude/skills/li-human/detect.py - --json
  node career-tools/run-python.mjs .claude/skills/li-human/detect.py before.txt after.txt
  node career-tools/run-python.mjs .claude/skills/li-human/detect.py cv.txt --cv --json
"""

import argparse
import json
import os
import re
import statistics
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
LEX = os.path.join(HERE, "slop.json")

SENT_RE = re.compile(r"[^.!?\n]+[.!?]*")
WORD_RE = re.compile(r"[A-Za-zÀ-ÿ']+")
PRONOUNS = re.compile(
    r"\b(?:eu|me|mim|meu|minha|meus|minhas|comigo|"
    r"nós|nos|nosso|nossa|nossos|nossas|a\s+gente|"
    r"você|vocês|seu|sua|seus|suas|tu|te|ti|contigo)\b",
    re.IGNORECASE,
)
# Verbos comuns de relato em 1ª pessoa (sujeito oculto). Lista fechada, sem sufixo -i/-ei
# para não capturar "lei", "rei" ou "aqui".
REPORT_VERBS = re.compile(
    r"\b(?:testei|fiz|usei|criei|mudei|ajustei|notei|aprendi|vi|sei|achei|optei|prefiro|mantenho|decidi)\b",
    re.IGNORECASE,
)
# Marcadores coloquiais são preferência OPCIONAL (voice.md); nunca obrigatórios.
INFORMAL = re.compile(r"\b(?:pra|tá|tô|cê|tava|tô|a\s+gente)\b", re.IGNORECASE)
NUMBERS = re.compile(r"\b\d[\d.,]*%?\b|R\$\s?\d|\$\d")
PROPER = re.compile(r"(?<![.!?]\s)(?<!^)\b[A-ZÀ-Ý][a-zà-ÿ]{2,}\b", re.MULTILINE)
SLOP_CACHE = {}

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")
    except Exception:
        pass


def clamp(n):
    return max(0.0, min(100.0, float(n)))


def scale(value, human, machine):
    if human == machine:
        return 50.0
    return clamp((value - machine) / (human - machine) * 100.0)


def sentences(text):
    return [s.strip() for s in SENT_RE.findall(text) if len(s.split()) > 2]


def words(text):
    return WORD_RE.findall(text)


def slop_pattern(term):
    if term not in SLOP_CACHE:
        SLOP_CACHE[term] = re.compile(r"\b" + re.escape(term).replace(r"\ ", r"\s+") + r"\b", re.IGNORECASE)
    return SLOP_CACHE[term]


def check_burstiness(text, lex):
    lens = [len(s.split()) for s in sentences(text)]
    if len(lens) < 4:
        return {"score": 50.0, "detail": "frases de menos para julgar (menos de 4)"}
    mean = sum(lens) / len(lens)
    cv = statistics.pstdev(lens) / mean if mean else 0.0
    return {
        "score": scale(cv, 0.70, 0.22),
        "detail": "variação %.2f em %d frases (quer 0.55+)" % (cv, len(lens)),
    }


def check_specificity(text, lex):
    w = words(text)
    if len(w) < 25:
        return {"score": 50.0, "detail": "texto curto demais para julgar concretude"}
    hits = len(NUMBERS.findall(text)) + len(set(PROPER.findall(text)))
    density = hits * (100.0 / len(w))
    return {
        "score": scale(density, 6.0, 0.5),
        "detail": "%d marcadores concretos, %.1f por 100 palavras (quer 4+)" % (hits, density),
    }


def check_slop(text, lex):
    w = words(text)
    if not w:
        return {"score": 50.0, "detail": "vazio"}
    found = []
    hits = 0
    for entry in lex["words"] + lex["phrases"]:
        c = len(slop_pattern(entry["find"]).findall(text))
        if c:
            hits += c
            found.append(entry["find"])
    density = hits * 100.0 / len(w)
    detail = "%.1f acertos por 100 palavras" % density
    if found:
        detail += " (" + ", ".join(found[:4]) + ")"
    return {"score": scale(density, 0.0, 4.0), "detail": detail}


def check_fingerprint(text, lex):
    invisible = sum(1 for ch in text if unicodedata.category(ch) == "Cf")
    em = text.count("\u2014")
    curly = sum(text.count(ch) for ch in "\u2018\u2019\u201c\u201d")
    ellip = text.count("\u2026")
    nbsp = sum(text.count(ch) for ch in "\u00a0\u202f\u2009")
    total = invisible * 4 + em * 2 + curly + ellip + nbsp
    per1k = total * 1000.0 / max(len(text), 1)
    return {
        "score": scale(per1k, 0.0, 12.0),
        "detail": "invisíveis=%d travessão=%d aspas=%d reticências=%d nb=%d (%.1f por 1k)" % (
            invisible, em, curly, ellip, nbsp, per1k),
    }


# Lista fechada de termos de stack em minúsculas: tríades assim ("python, sql e git")
# são listas técnicas normais de CV, não tells. Fora da lista, continua tell.
STACK_TERMS = {
    "ansible", "apache", "aws", "bash", "css", "docker", "django", "flask",
    "git", "github", "gitlab", "graphql", "grpc", "html", "java", "javascript",
    "jest", "js", "junit", "kafka", "kotlin", "laravel", "linux", "mongodb",
    "mysql", "nginx", "node", "nodejs", "php", "postgres", "postgresql",
    "powershell", "pytest", "python", "rabbitmq", "rails", "react", "redis",
    "rest", "ruby", "sql", "sqlite", "spring", "swift", "terraform", "ts",
    "typescript", "vue",
}


def _cv_ignores_triad(match, text):
    """Triads of proper names / technical lists are normal in a CV, not a tell."""
    items = [p.strip() for p in re.split(r",|\s+e\s+", match.group(0)) if p.strip()]
    if len(items) != 3:
        return False
    # Listas técnicas minúsculas ("python, sql e git") são normais no CV.
    if all(item.lower() in STACK_TERMS for item in items):
        return True
    # Uppercase after the first letter signals acronyms, brands or tech names (NumPy, GitHub, SQL).
    if any(ch.isupper() for item in items[1:] for ch in item):
        return True
    if any(any(ch.isupper() for ch in item[1:]) for item in items):
        return True
    # A capitalized first item mid-sentence is likely a proper name too ("Redis, cache e filas").
    if items[0][:1].isupper():
        before = text[:match.start()].rstrip(" \t\r\n-*•>#")
        if before and before[-1] not in ".!?":
            return True
    return False


def check_voice(text, lex, cv=False):
    w = words(text)
    if len(w) < 25:
        return {"score": 50.0, "detail": "texto curto demais para julgar a voz"}
    per100 = 100.0 / len(w)
    person = (len(PRONOUNS.findall(text)) + len(REPORT_VERBS.findall(text))) * per100
    informal = len(INFORMAL.findall(text)) * per100
    tells = 0
    for s in lex["structures"]:
        matches = list(re.finditer(s["regex"], text, re.MULTILINE))
        if cv and s.get("id") == "triad":
            matches = [m for m in matches if not _cv_ignores_triad(m, text)]
        tells += len(matches)
    penalty = 0.0
    bullets = [l.strip("-*• ").strip() for l in text.splitlines() if l.strip().startswith(("-", "*", "•"))]
    if len(bullets) >= 3:
        blens = [len(b.split()) for b in bullets]
        if statistics.pstdev(blens) < 1.6:
            penalty = 12.0
    person_score = scale(person, 6.0, 0.5)
    tells_score = clamp(100.0 - tells * 22.0)
    if cv:
        # Technical CVs list facts; first-person voice is not required.
        score = clamp(tells_score - penalty)
        detail = "modo CV (sem exigência de 1ª pessoa), %d tell(s) estrutural(is)" % tells
    else:
        score = clamp(person_score * 0.40 + tells_score * 0.60 - penalty)
        # Sem nenhuma marca de 1ª pessoa, a nota não pode cruzar o piso de PASS (55).
        if person == 0:
            score = min(score, 54.0)
        detail = "%.1f marcadores de 1ª pessoa/100, %d tell(s) estrutural(is)" % (person, tells)
    if penalty:
        detail += ", bullets uniformes"
    detail += ", marcadores informais: %.1f/100 (opcional)" % informal
    return {"score": score, "detail": detail}


CHECKS = [
    ("BURSTINESS", check_burstiness),
    ("SPECIFICITY", check_specificity),
    ("SLOP DENSITY", check_slop),
    ("FINGERPRINT", check_fingerprint),
    ("VOICE", check_voice),
]


def run(text, lex, cv=False):
    results = {}
    for name, fn in CHECKS:
        results[name] = fn(text, lex, cv) if name == "VOICE" else fn(text, lex)
    scores = [r["score"] for r in results.values()]
    overall = (sum(scores) / len(scores)) * 0.6 + min(scores) * 0.4
    if overall >= 70.0 and min(scores) >= 55.0:
        verdict = "PASS"
    elif overall >= 50.0:
        verdict = "REVIEW"
    else:
        verdict = "FLAGGED"
    return results, overall, verdict


def bar(score, width=24):
    filled = int(round(score / 100.0 * width))
    filled = max(0, min(width, filled))
    return "#" * filled + "." * (width - filled)


def render(results, overall, verdict, label, out=sys.stdout):
    w = out.write
    w("\nPAINEL DE DETECÇÃO  -  %s\n" % label)
    for name, result in results.items():
        w("  %-13s [%s] %5.1f\n" % (name, bar(result["score"]), result["score"]))
        w("      %s\n" % result["detail"])
    w("  NOTA HUMANA   %5.1f   %s\n" % (overall, verdict))
    if verdict != "PASS":
        weakest = min(results.items(), key=lambda kv: kv[1]["score"])[0]
        w("  Sinal mais fraco: %s. Corrija esse primeiro.\n" % weakest)


def build_payload(source, results, overall, verdict):
    return {
        "source": source,
        "checks": {k: {"score": round(v["score"], 1), "detail": v["detail"]} for k, v in results.items()},
        "human_score": round(overall, 1),
        "verdict": verdict,
    }


def main():
    ap = argparse.ArgumentParser(description="Pontua cinco sinais de texto gerado por máquina (pt-BR).")
    ap.add_argument("input", nargs="?", default="-")
    ap.add_argument("compare", nargs="?", default=None)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--cv", action="store_true", help="modo currículo: não exige 1ª pessoa e ignora tríades técnicas")
    ap.add_argument("--lexicon", default=LEX)
    args = ap.parse_args()

    with open(args.lexicon, "r", encoding="utf-8") as fh:
        lex = json.load(fh)

    def read(src):
        if src == "-":
            return sys.stdin.read()
        with open(src, "r", encoding="utf-8") as fh:
            return fh.read()

    inputs = [args.input] + ([args.compare] if args.compare else [])
    runs = []
    for src in inputs:
        text = read(src)
        results, overall, verdict = run(text, lex, args.cv)
        runs.append((src, results, overall, verdict))

    payload = build_payload_safe(runs)
    if args.json:
        print(json.dumps(payload if args.compare else payload[0], ensure_ascii=False, indent=2))
    else:
        for (src, results, overall, verdict), item in zip(runs, payload):
            render(results, overall, verdict, src)
        if len(runs) == 2:
            a, b = payload[0], payload[1]
            delta = b["human_score"] - a["human_score"]
            print("\n%s %s -> %s %s (%+.1f)" % (a["source"], a["verdict"], b["source"], b["verdict"], delta))

    sys.exit(0 if runs[-1][3] == "PASS" else 1)


def build_payload_safe(runs):
    return [build_payload(src, results, overall, verdict) for src, results, overall, verdict in runs]


if __name__ == "__main__":
    main()
