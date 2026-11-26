"""Diarômetro: um arquivo por órgão (notas de empenho de diárias e viagens detalhadas no Portal), carregado só quando a
pessoa abre o órgão, e o índice dos órgãos em dados.json. Sem nome de servidor: credor com nome de pessoa vira
"Servidor (nome no Portal)"; nas viagens, o nome não é gravado.
Uso: python3 diarometro/build_orgaos.py (depois de build_dados.py e estatisticas.py)"""
import json, re, collections, sys
from pathlib import Path
aqui = Path(__file__).parent; F = aqui.parent / "dados-fonte"; sys.path.insert(0, str(aqui))
from limpeza import linhas_limpas, brl
dados = json.loads((aqui / "dados.json").read_text()); ANO = dados["ano"]
SAIDA = aqui / "orgaos"; SAIDA.mkdir(exist_ok=True)
for f in SAIDA.glob("*.json"): f.unlink()
GENERICO = re.compile(r"DIARIA|DIVERSOS|PESSOAL|FUNDO|SECRETARIA|ESTADO|GOVERNO|BANCO|FOLHA|DPC|LTDA|S/A|INSTITUTO|ASSOC", re.I)
# notas por UG
notas = collections.defaultdict(list)
for n in json.load(open(F / f"s9_empenhos_diarias_{ANO}.json"))["dados"]:
    cred = n["credor"].strip()
    notas[n["unidadeGestora"]].append([n["dataDocumentoFormatada"], n["numeroEmpenho"], cred if GENERICO.search(cred) or len(cred.split()) < 2 else "Servidor (nome no Portal)",
                                       "civil" if n["elemento"] == "33901400" else "militar", brl(n["valorEmpenhado"]), brl(n["valorPago"])])
# viagens por órgão do servidor
ALIAS = {"CBMRO": "CBM", "CC": "CASA CIVIL", "GABGOV": "GOVERNADORIA", "GOVERNADORIA ": "GOVERNADORIA", "PMRO": "PM", "PCRO": "PC", "CM": "CASA MILITAR"}
viagens = collections.defaultdict(list)
for r in linhas_limpas(json.load(open(F / f"s3_diarias_{ANO}_mensal.json"))["dados"]):
    org = ALIAS.get(r["orgao"], r["orgao"]).strip()
    m = re.match(r"(\d{2}/\d{2}/\d{4}) a (\d{2}/\d{2}/\d{4})", r["periodo"] or "")
    viagens[org].append([m.group(1) if m else "", m.group(2) if m else "", r["_dias"], r["_q"], r["_unit"], r["_valor"], r["autorizacao"], r["detalhes"], int(r["_corrigida"])])
# órgão pagador (nota) × órgão do servidor (viagem)
MESMO = {"CBOMB": "CBM", "FES": "SESAU", "Idaron": "IDARON", "Iperon": "IPERON", "Fapero": "FAPERO"}
viajou = {v["sigla"]: v for v in dados["viajou"]}
usados, indice = set(), []
def slug(s): return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
for p in dados["pagadores"]:
    v_sig = MESMO.get(p["sigla"], p["sigla"] if p["sigla"] in viajou else None)
    v = viajou.get(v_sig) if v_sig else None
    if v: usados.add(v_sig)
    vs = sorted(viagens.get(v_sig, []), key=lambda x: x[0][6:] + x[0][3:5] + x[0][:2], reverse=True) if v_sig else []
    ns = sorted(notas[p["sigla"]], key=lambda x: x[0][6:] + x[0][3:5] + x[0][:2], reverse=True)
    arq = slug(p["sigla"]); (SAIDA / f"{arq}.json").write_text(json.dumps({"notas": ns, "viagens": vs}, ensure_ascii=False, separators=(",", ":")))
    indice.append({"id": arq, "sigla": p["sigla"], "nome": p["nome"], "poder": p["poder"], "pago": p["pago"], "civil": p["civil"], "militar": p["militar"], "notas": p["notas"],
                   "portal": v["valor"] if v else 0, "viagens": v["viagens"] if v else 0, "pessoas": v["pessoas"] if v else 0, "diarias": v["diarias"] if v else 0,
                   "orgao_portal": v_sig, "tipo": "pagador"})
for sig, v in viajou.items():
    if sig in usados: continue
    arq = slug("v-" + sig)
    vs = sorted(viagens.get(sig, []), key=lambda x: x[0][6:] + x[0][3:5] + x[0][:2], reverse=True)
    (SAIDA / f"{arq}.json").write_text(json.dumps({"notas": [], "viagens": vs}, ensure_ascii=False, separators=(",", ":")))
    indice.append({"id": arq, "sigla": sig, "nome": v["nome"], "poder": "Executivo", "pago": 0, "civil": 0, "militar": 0, "notas": 0, "portal": v["valor"], "viagens": v["viagens"],
                   "pessoas": v["pessoas"], "diarias": v["diarias"], "orgao_portal": sig, "tipo": "so_viagens"})
dados["orgaos"] = indice
(aqui / "dados.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1))
tam = sum(f.stat().st_size for f in SAIDA.glob("*.json"))
print(f"{len(indice)} órgãos ({sum(1 for i in indice if i['tipo'] == 'so_viagens')} só com viagens); arquivos: {tam / 1e6:.1f} MB; maior: {max(f.stat().st_size for f in SAIDA.glob('*.json')) / 1e6:.1f} MB")
print("sem viagens casadas:", [i["sigla"] for i in indice if i["tipo"] == "pagador" and not i["viagens"]][:40])
print("só viagens:", [i["sigla"] for i in indice if i["tipo"] == "so_viagens"])
