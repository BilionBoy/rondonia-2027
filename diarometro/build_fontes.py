"""Diarômetro: a aba Empenhos e pagamentos. Junta todas as notas de empenho de diárias (elementos 33901400 e 33901500) e
as ordens bancárias de diárias (subelementos 339014xx e 339015xx, Pagamentos de fornecedores do Portal), casadas pelo
número da nota + unidade gestora. Grava orgaos/_notas.json, orgaos/_pagamentos.json e o resumo em dados.json.
Sem nome nem CPF de servidor. Uso: python3 diarometro/build_fontes.py (depois de build_orgaos.py)"""
import json, re, collections, sys
from pathlib import Path
aqui = Path(__file__).parent; F = aqui.parent / "dados-fonte"; sys.path.insert(0, str(aqui))
from limpeza import brl
dados = json.loads((aqui / "dados.json").read_text()); ANO = dados["ano"]
GENERICO = re.compile(r"DIARIA|DIVERSOS|PESSOAL|FUNDO|SECRETARIA|ESTADO|GOVERNO|BANCO|FOLHA|DPC|LTDA|S/A|INSTITUTO|ASSOC|EIRELI|\bME\b", re.I)
mascara = lambda c: c.strip() if GENERICO.search(c or "") or len((c or "").split()) < 2 else "Servidor (nome no Portal)"
ugs = {c: s for c, n, s in json.load(open(F / "s9_ugs_siglas.json"))["dados"]}
poder = {p["sigla"]: p["poder"] for p in dados["pagadores"]}
pg_meta = json.load(open(F / f"s8_pagamentos_{ANO}.json"))
pags = []
for r in pg_meta["dados"]:
    e = str(r.get("especificacaoDespesa") or "")
    if e[:6] not in ("339014", "339015"): continue
    sig = ugs.get(str(r.get("codUnidadeGestora") or "").zfill(6)) or r.get("unidadeGestora")
    pags.append([r["dataDocumento"], r["ob"], r["ne"], sig, poder.get(sig, ""), r.get("processo") or "", e, "civil" if e[:6] == "339014" else "militar", mascara(r.get("credor")), r["valor"]])
por_nota = collections.defaultdict(lambda: [0, 0.0])
for p in pags:
    k = (p[2], p[3]); por_nota[k][0] += 1; por_nota[k][1] += p[9]
notas = []
for n in json.load(open(F / f"s9_empenhos_diarias_{ANO}.json"))["dados"]:
    sig = n["unidadeGestora"]; ob = por_nota.get((n["numeroEmpenho"], sig), [0, 0.0])
    notas.append([n["dataDocumentoFormatada"], n["numeroEmpenho"], sig, poder.get(sig, ""), mascara(n["credor"]), "civil" if n["elemento"] == "33901400" else "militar",
                  brl(n["valorEmpenhado"]), brl(n["valorPago"]), ob[0], round(ob[1], 2)])
chave = lambda d: d[6:] + d[3:5] + d[:2]
notas.sort(key=lambda x: chave(x[0]), reverse=True); pags.sort(key=lambda x: chave(x[0]), reverse=True)
(aqui / "orgaos").mkdir(exist_ok=True)
(aqui / "orgaos" / "_notas.json").write_text(json.dumps(notas, ensure_ascii=False, separators=(",", ":")))
(aqui / "orgaos" / "_pagamentos.json").write_text(json.dumps(pags, ensure_ascii=False, separators=(",", ":")))
casadas = sum(1 for n in notas if n[8])
dados["fontes"] = {"notas": len(notas), "pago_notas": sum(n[7] for n in notas), "pagamentos": len(pags), "valor_pagamentos": sum(p[9] for p in pags),
                   "notas_com_ob": casadas, "pagamentos_coletado_em": pg_meta["meta"]["coletado_em"],
                   "meses": sorted({int(p[0][3:5]) for p in pags if p[0]})}
(aqui / "dados.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1))
f = dados["fontes"]
print(f"notas {f['notas']} (pago R$ {f['pago_notas']:,.2f}); ordens bancárias de diárias {f['pagamentos']} (R$ {f['valor_pagamentos']:,.2f}); notas com OB {casadas}; coleta {f['pagamentos_coletado_em']}")
print("pagamentos sem nota casada:", sum(1 for p in pags if (p[2], p[3]) not in {(n[1], n[2]) for n in notas}))
print("credores:", collections.Counter(p[8] for p in pags).most_common(6))
