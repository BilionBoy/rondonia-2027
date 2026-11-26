"""Diarômetro: estatísticas sem nome de servidor (distribuição por pessoa, duração das viagens, dia da semana, projeção do
ano e probabilidade). Lê dados-fonte e dados.json; grava a chave "estatisticas" em dados.json."""
import json, re, math, statistics, collections, datetime
from pathlib import Path
aqui = Path(__file__).parent; F = aqui.parent / "dados-fonte"
dados = json.loads((aqui / "dados.json").read_text())
ANO = dados["ano"]
def brl(s):
    s = (s or "").replace("R$", "").replace(".", "").replace(",", ".").strip()
    return float(s) if re.fullmatch(r"-?\d+(\.\d+)?", s) else 0.0
lista = json.load(open(F / f"s3_diarias_{ANO}_mensal.json"))["dados"]
import sys; sys.path.insert(0, str(aqui))
from limpeza import linhas_limpas
linhas = linhas_limpas(lista)
# por pessoa (o nome só serve de chave aqui e não sai do script)
pessoa = collections.defaultdict(lambda: [0.0, 0.0, 0])
for r in linhas:
    p = pessoa[r["nome"]]; p[0] += brl(r["valorTotalDiaria"]); p[1] += r["_q"]; p[2] += 1
valores = sorted(v[0] for v in pessoa.values()); dias = sorted(v[1] for v in pessoa.values())
n = len(valores); tot = sum(valores)
gini = sum((2 * (i + 1) - n - 1) * x for i, x in enumerate(valores)) / (n * tot)
fatia = lambda p: sum(valores[int(n * (1 - p)):]) / tot
pct = lambda xs, q: xs[min(len(xs) - 1, int(q * len(xs)))]
faixas_dias = [(0, 5, "até 5"), (5, 15, "5 a 15"), (15, 30, "15 a 30"), (30, 60, "30 a 60"), (60, 100, "60 a 100"), (100, 1e9, "mais de 100")]
por_faixa = [{"faixa": r, "pessoas": sum(1 for d in dias if a < d <= b) + (sum(1 for d in dias if d == 0) if a == 0 else 0)} for a, b, r in faixas_dias]
# lorenz em 20 pontos
lorenz = [[round(100 * i / 20), round(100 * sum(valores[: int(n * i / 20)]) / tot, 1)] for i in range(21)]
# viagens: duração e dia da semana do início
dur, semana, unit = collections.Counter(), collections.Counter(), collections.Counter()
calor = collections.Counter()
for r in linhas:
    if r["_dias"] is None: continue
    a, d = r["_inicio"], r["_dias"]
    dur["1 dia" if d <= 1 else "2 a 3 dias" if d <= 3 else "4 a 7 dias" if d <= 7 else "8 a 15 dias" if d <= 15 else "mais de 15 dias"] += 1
    semana[a.weekday()] += 1
    if a.year == ANO: calor[(a.weekday(), a.month)] += 1
    u = brl(r["valorDiaria"])
    if u: unit[round(u)] += 1
DIAS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]
# projeção do Executivo pela contabilidade (fev em diante, janeiro é atípico)
meses = [m["civil"] + m["militar"] for m in dados["contabilidade"]["mensal"]]
base = meses[1:]; media = statistics.mean(base); dp = statistics.stdev(base)
faltam = 12 - len(meses); ate = sum(meses)
proj = ate + faltam * media; erro = 1.96 * dp * math.sqrt(faltam)
prob = lambda x: 0.5 * math.erfc((x - proj) / (dp * math.sqrt(faltam) * math.sqrt(2))) if faltam else float(ate > x)
limites = [round(proj / 1e7) * 1e7 + d for d in (-1e7, 0, 1e7)]
dados["estatisticas"] = {
    "pessoas": n, "gini": round(gini, 3), "top1": round(100 * fatia(.01), 1), "top10": round(100 * fatia(.10), 1), "metade_de_baixo": round(100 * (1 - fatia(.5)), 1),
    "mediana_valor": round(pct(valores, .5)), "p90_valor": round(pct(valores, .9)), "max_valor": round(valores[-1]),
    "mediana_dias": pct(dias, .5), "p90_dias": pct(dias, .9), "max_dias": dias[-1], "mais_de_100_dias": sum(1 for d in dias if d > 100),
    "mais_de_60_dias": sum(1 for d in dias if d > 60), "faixas_dias": por_faixa, "lorenz": lorenz,
    "duracao": [[k, dur[k]] for k in ["1 dia", "2 a 3 dias", "4 a 7 dias", "8 a 15 dias", "mais de 15 dias"]],
    "semana": [[DIAS[i], semana[i]] for i in range(7)], "fim_de_semana": round(100 * (semana[5] + semana[6]) / sum(semana.values()), 1),
    "valores_diaria": [[k, v] for k, v in unit.most_common(8)],
    "calor": [[m - 1, d, calor[(d, m)]] for d in range(7) for m in range(1, 13)],
    "corrigidas": sum(1 for r in linhas if r["_corrigida"]),
    "sem_onus": sum(1 for r in linhas if "ônus" in (r["valorTotalDiaria"] or "")),
    "projecao": {"ate": ate, "meses": len(meses), "media": media, "dp": dp, "proj": proj, "min": proj - erro, "max": proj + erro,
                 "probabilidades": [[x, round(100 * prob(x))] for x in limites]},
}
(aqui / "dados.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1))
e = dados["estatisticas"]
print(f"Gini {e['gini']} · top1% {e['top1']}% · top10% {e['top10']}% · metade de baixo {e['metade_de_baixo']}% · mediana R$ {e['mediana_valor']} · p90 R$ {e['p90_valor']} · max R$ {e['max_valor']}")
print(f"dias: mediana {e['mediana_dias']} p90 {e['p90_dias']} max {e['max_dias']} · >100 dias: {e['mais_de_100_dias']} · >60: {e['mais_de_60_dias']}")
print("duração", e["duracao"], "semana", e["semana"], "fim de semana", e["fim_de_semana"], "%")
print("valores de diária", e["valores_diaria"])
p = e["projecao"]; print(f"projeção Executivo 2026: R$ {p['proj']/1e6:.1f} mi ({p['min']/1e6:.1f} a {p['max']/1e6:.1f}); média {p['media']/1e6:.1f} dp {p['dp']/1e6:.1f}; prob {p['probabilidades']}")

# Diárias com valor unitário fora do padrão: o detalhe público de cada uma (cargo, itinerário, motivo), sem nome.
import urllib.request, html as h
def detalhe(r):
    url = "https://transparencia.ro.gov.br/diarias/detalhes" + r["detalhes"]
    try:
        t = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=40).read().decode("utf-8", "replace")
    except Exception:
        return {"link": url}
    t = h.unescape(re.sub(r"\s+", " ", re.sub(r"<script.*?</script>|<style.*?</style>", "", t, flags=re.S)))
    t = re.sub(r"(\s*\|\s*)+", " | ", re.sub(r"<[^>]+>", " | ", t))
    campo = lambda nome: (re.search(nome + r" \| ([^|]+)", t) or [None, ""])[1].strip()
    return {"link": url, "cargo": campo("Cargo").capitalize(), "itinerario": campo("Intinerário") or campo("Itinerário"), "motivo": campo("Motivo")[:220]}
fora = sorted((r for r in linhas if r["_unit"] > 5000), key=lambda r: -r["_valor"])
dados["estatisticas"]["fora_do_padrao"] = [{"orgao": r["orgao"], "periodo": r["periodo"], "diarias": r["_q"], "valor_diaria": r["_unit"], "total": r["_valor"],
                                           "erro_de_digitacao": r["_unit"] * r["_q"] > 3 * max(r["_valor"], 1), **detalhe(r)} for r in fora]
(aqui / "dados.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1))
print("fora do padrão:", [(x["orgao"], x.get("cargo"), x["valor_diaria"], x["total"], x["erro_de_digitacao"]) for x in dados["estatisticas"]["fora_do_padrao"]])
