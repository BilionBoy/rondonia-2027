"""Diarômetro: junta as fontes e grava diarometro/dados.json (só totais, sem nome de servidor).
- Pago oficial por órgão pagador: notas de empenho de diárias (elementos 33901400 e 33901500) do Portal.
- Mês a mês oficial: MSC do Siconfi (conta 622130400, Executivo = poder_orgao 101*).
- Quem viajou: a consulta de diárias do Portal, pessoa por pessoa (sem repetição), por órgão do servidor."""
import json, re, collections, datetime
from pathlib import Path
RAIZ = Path(__file__).resolve().parent.parent
F = RAIZ / "dados-fonte"
ANO = 2026
ler = lambda n: json.load(open(F / n))
def brl(s):
    s = (s or "").replace("R$", "").replace(".", "").replace(",", ".").strip()
    return float(s) if re.fullmatch(r"-?\d+(\.\d+)?", s) else 0.0
PODER = {"01": "Assembleia Legislativa", "02": "Tribunal de Contas", "03": "Tribunal de Justiça", "29": "Ministério Público", "30": "Defensoria Pública"}
ACENTOS = {"Educacao": "Educação", "Policia": "Polícia", "Transito": "Trânsito", "Protecao": "Proteção", "Justica": "Justiça", "Saude": "Saúde",
           "Agencia": "Agência", "Vigilancia": "Vigilância", "Superintendencia": "Superintendência", "Gestao": "Gestão", "Publicos": "Públicos",
           "Publico": "Público", "Publica": "Pública", "Habitacao": "Habitação", "Seguranca": "Segurança", "Rondonia": "Rondônia", "Financas": "Finanças",
           "Previdencia": "Previdência", "Servicos": "Serviços", "Regulacao": "Regulação", "Aguas": "Águas", "Assistencia": "Assistência",
           "Tecnica": "Técnica", "Extensao": "Extensão", "Fundacao": "Fundação", "Hematologia": "Hematologia", "Socioeducativo": "Socioeducativo",
           "Tecnico-Cientifica": "Técnico-Científica", "Juridico": "Jurídico", "Judiciarios": "Judiciários", "Ministerio": "Ministério",
           "Orcamento": "Orçamento", "Economico": "Econômico", "Tecnologia": "Tecnologia", "Informacao": "Informação", "Comunicacao": "Comunicação",
           "Licitacoes": "Licitações", "Patrimonio": "Patrimônio", "Regularizacao": "Regularização", "Fundiaria": "Fundiária", "Juventude": "Juventude",
           "Mulher": "Mulher", "Familia": "Família", "Sanitaria": "Sanitária", "Seguranca": "Segurança", "Prevencao": "Prevenção", "Geral": "Geral", "Indigena": "Indígena", "Pobreza": "Pobreza", "Erradicacao": "Erradicação", "Criancas": "Crianças",
           "Crianca": "Criança", "Adolescente": "Adolescente", "Idosa": "Idosa", "Hidricos": "Hídricos", "Climatica": "Climática", "Prevencao": "Prevenção",
           "Fiscalizacao": "Fiscalização", "Repressao": "Repressão", "Educacional": "Educacional", "Profissional": "Profissional", "Cientificas": "Científicas",
           "Acoes": "Ações", "Pesquisa": "Pesquisa", "Desenv.": "Desenvolvimento", "Cient.": "Científicas", "Tecnol.": "Tecnológicas", "Pesq.": "Pesquisa",
           "Est": "Estado", "Tributaria": "Tributária", "Administracao": "Administração", "Aperfeicoamento": "Aperfeiçoamento", "Defensoria": "Defensoria",
           "Reconstituicao": "Reconstituição", "Penitenciario": "Penitenciário", "Agricultura": "Agricultura", "Sanidade": "Sanidade", "Agrosilvopastoril": "Agrossilvipastoril",
           "Autarquica": "Autárquica", "Pesos": "Pesos", "Juncao": "Junção", "Previdenciario": "Previdenciário", "Garantidor": "Garantidor", "Parcerias": "Parcerias",
           "Publico-Privada": "Público-Privada", "Trabalho": "Trabalho", "Industrial": "Industrial", "Investimento": "Investimento", "Modernizacao": "Modernização",
           "Procuradoria": "Procuradoria", "Reequipamento": "Reequipamento", "Reaparelhamento": "Reaparelhamento", "Transito": "Trânsito", "Hemoterapia": "Hemoterapia",
           "Assembleia": "Assembleia", "Ambiental": "Ambiental", "Esportes": "Esportes", "Lazer": "Lazer", "Cultura": "Cultura", "Desportos": "Desportos"}
def bonito(nome):
    t = " ".join(ACENTOS.get(p, p) for p in nome.title().split())
    for a, b in ((" Do ", " do "), (" De ", " de "), (" Da ", " da "), (" E ", " e "), (" Dos ", " dos "), (" Das ", " das "), (" Ao ", " ao "), (" Em ", " em "), (" Sob ", " sob "), (" A ", " a ")):
        t = t.replace(a, b)
    return t
ugs = {s: (c, n) for c, n, s in ler("s9_ugs_siglas.json")["dados"] if s}
emp = ler(f"s9_empenhos_diarias_{ANO}.json")
pagadores = collections.defaultdict(lambda: {"pago": 0.0, "empenhado": 0.0, "notas": 0, "civil": 0.0, "militar": 0.0})
fora = 0.0
for n in emp["dados"]:
    codigo, nome = ugs.get(n["unidadeGestora"], ("??", n["unidadeGestora"]))
    p = pagadores[n["unidadeGestora"]]
    p["poder"] = PODER.get(codigo[:2], "Executivo")
    p.update(codigo=codigo, nome=bonito(nome))
    p["pago"] += brl(n["valorPago"]); p["empenhado"] += brl(n["valorEmpenhado"]); p["notas"] += 1
    p["civil" if n["elemento"] == "33901400" else "militar"] += brl(n["valorPago"])
pagadores = sorted(({"sigla": k, **v} for k, v in pagadores.items()), key=lambda x: -x["pago"])
# mês a mês na contabilidade
msc = ler(f"s3_msc_diarias_{ANO}.json")
mensal, antes = [], {"339014": 0.0, "339015": 0.0}
for mes in sorted(msc["dados"], key=int):
    acum = {"339014": 0.0, "339015": 0.0}
    for x in msc["dados"][mes]:
        if x["poder_orgao"].startswith("101") and x["conta_contabil"] == "622130400":
            acum[x["natureza_despesa"][:6]] += (1 if x["natureza_conta"] == "C" else -1) * x["valor"]
    mensal.append({"mes": int(mes), "civil": acum["339014"] - antes["339014"], "militar": acum["339015"] - antes["339015"]})
    antes = acum
contab_ate = {"mes": int(max(msc["dados"], key=int)), "civil": antes["339014"], "militar": antes["339015"]}
# quem viajou (Portal, pessoa por pessoa)
ALIAS = {"CBMRO": "CBM", "CC": "CASA CIVIL", "GABGOV": "GOVERNADORIA", "GOVERNADORIA ": "GOVERNADORIA", "PMRO": "PM", "PCRO": "PC", "CM": "CASA MILITAR"}
NOMES = {"PM": "Polícia Militar", "PC": "Polícia Civil", "CBM": "Corpo de Bombeiros Militar", "IESPRO": "Instituto Estadual de Educação em Saúde Pública", "COOREG": "Coordenadoria de Regionalização", "CONEPOD": "Conselho Estadual de Políticas sobre Drogas", "GOVERNADORIA": "Governadoria", "CASA CIVIL": "Casa Civil", "CASA MILITAR": "Casa Militar", "CERIMONIAL": "Cerimonial", "SECOM": "Secretaria de Estado de Comunicação", "SESAU": "Secretaria de Estado da Saúde"}
nomes_portal = {c.strip(): n for c, n in ler("s3_diarias_orgaos.json")["dados"]}
lista = ler(f"s3_diarias_{ANO}_mensal.json")
from limpeza import linhas_limpas
vistos, viajou = set(), collections.defaultdict(lambda: {"valor": 0.0, "diarias": 0.0, "viagens": set(), "pessoas": set(), "linhas": 0, "sem_onus": 0})
por_mes_portal = collections.defaultdict(float)
for r in linhas_limpas(lista["dados"]):
        vistos.add((None, r["nome"]))
        mes = r["_mes"]
        org = ALIAS.get(r["orgao"], r["orgao"]).strip()
        v = viajou[org]; valor = brl(r["valorTotalDiaria"])
        v["valor"] += valor; v["diarias"] += r["_q"]; v["viagens"].add(r["solicitacao"]); v["pessoas"].add(r["nome"]); v["linhas"] += 1
        v["sem_onus"] += "ônus" in (r["valorTotalDiaria"] or "")
        por_mes_portal[int(mes)] += valor
def nome_org(sigla):
    if sigla in NOMES: return NOMES[sigla]
    n = nomes_portal.get(sigla) or next((n for c, n in nomes_portal.items() if c.upper().startswith(sigla)), sigla)
    return n.split(" - ", 1)[-1].title().replace(" Do ", " do ").replace(" De ", " de ").replace(" Da ", " da ").replace(" E ", " e ").replace(" Dos ", " dos ").replace(" Ao ", " ao ").replace(" Em ", " em ").replace(" Das ", " das ")
viajou = sorted(({"sigla": k, "nome": nome_org(k), "valor": v["valor"], "diarias": v["diarias"], "viagens": len(v["viagens"]),
                  "pessoas": len(v["pessoas"]), "codigo_portal": next((c for c in nomes_portal if c.strip() == k), k)} for k, v in viajou.items()),
                key=lambda x: -x["valor"])
pago = sum(p["pago"] for p in pagadores)
poderes = collections.defaultdict(float)
for p in pagadores: poderes[p["poder"]] += p["pago"]
fora = pago - poderes["Executivo"]
coleta = emp["meta"]["coletado_em"]
dados = {
    "ano": ANO, "coletado_em": coleta,
    "pago": pago, "empenhado": sum(p["empenhado"] for p in pagadores), "civil": sum(p["civil"] for p in pagadores), "militar": sum(p["militar"] for p in pagadores),
    "executivo": poderes["Executivo"], "outros_poderes": fora, "poderes": sorted(poderes.items(), key=lambda x: -x[1]), "orgaos_pagadores": len(pagadores), "pagadores": pagadores,
    "contabilidade": {"mensal": mensal, "ate": contab_ate, "coletado_em": msc["meta"]["coletado_em"]},
    "portal": {"valor": sum(v["valor"] for v in viajou), "diarias": sum(v["diarias"] for v in viajou), "viagens": sum(v["viagens"] for v in viajou),
               "pessoas": len({k[1] for k in vistos}), "orgaos": len(viajou), "por_mes": [por_mes_portal.get(m, 0) for m in range(1, 13)],
               "coletado_em": lista["meta"]["coletado_em"]},
    "viajou": viajou,
}
# Onde o pago mais se afasta do detalhado: só órgãos em que a sigla da nota e a do Portal são o mesmo órgão.
MESMO = {"PM": "PM", "CBOMB": "CBM", "DER": "DER", "DETRAN": "DETRAN", "SEJUS": "SEJUS", "SEDUC": "SEDUC", "PC": "PC", "SESDEC": "SESDEC"}
det = {v["sigla"]: v["valor"] for v in viajou}
lac = [{"sigla": s, "nome": next(p["nome"] for p in pagadores if p["sigla"] == s), "pago": next(p["pago"] for p in pagadores if p["sigla"] == s),
        "detalhado": det.get(MESMO[s], 0.0)} for s in MESMO if any(p["sigla"] == s for p in pagadores)]
dados["lacunas"] = sorted((l for l in lac if l["pago"] - l["detalhado"] > 1e6), key=lambda l: -(l["pago"] - l["detalhado"]))
(Path(__file__).parent / "dados.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1))
print(f"pago Estado R$ {pago:,.2f} ({len(pagadores)} órgãos pagadores); por Poder: {[(k, round(v)) for k, v in dados['poderes']]}")
print(f"contabilidade até mês {contab_ate['mes']}: R$ {contab_ate['civil'] + contab_ate['militar']:,.2f}")
print(f"portal: R$ {dados['portal']['valor']:,.2f}, {dados['portal']['diarias']:,.0f} diárias, {dados['portal']['viagens']:,} viagens, {dados['portal']['pessoas']:,} pessoas, {len(viajou)} órgãos")
print([(v['sigla'], v['nome'][:40]) for v in viajou[:60]])
