"""Diarômetro: notas de empenho de diárias (elemento 33901400 civil e 33901500 militar) de um ano, mês a mês, com
órgão, empenhado e pago, e a lista de UGs do filtro. É o valor oficial por órgão, que bate com a contabilidade.
Uso: python3 diarometro/coleta_empenhos.py 2026"""
import sys, re, html as h
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from coleta_s3 import sessao, token, post_paginado, grava, PORTAL

ano = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
op = sessao()
op.open(PORTAL + "/despesa/despesa-estadual", timeout=60).read()
form = op.open(PORTAL + "/Despesa/FormConsultaEmpenho", timeout=60).read().decode("utf-8", "replace")
u = form[form.find('name="CodUg"'):]; u = u[:u.find("</select>")]
ugs = [[v.strip(), h.unescape(n)] for v, n in re.findall(r'<option value="([^"]+)"[^>]*>([^<]*)', u) if v.strip()]
grava("s9_ugs.json", ugs, PORTAL + "/Despesa/FormConsultaEmpenho (filtro Unidade Gestora)")
tok = token(op, "/Despesa/FormConsultaEmpenho")
notas = {}
for elemento in ("33901400", "33901500"):
    for mes in range(1, 13):
        campos = {"AnoAvancado": ano, "MesInicialAvancado": mes, "MesFinalAvancado": mes, "CodElementoDespesa": elemento}
        for n in post_paginado(op, "/Despesa/FiltrarEmpenhos", tok, campos, lote=20000):
            n["elemento"] = elemento
            notas[n["linkDetalhes"] + elemento] = n
grava(f"s9_empenhos_diarias_{ano}.json", list(notas.values()), PORTAL + f"/Despesa/FiltrarEmpenhos (AnoAvancado={ano}, CodElementoDespesa=33901400 e 33901500, mês a mês)")
