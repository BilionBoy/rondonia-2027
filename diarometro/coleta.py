"""Diarômetro: diárias de um ano no Portal da Transparência RO (/diarias/filtrar), mês a mês (com o ano inteiro a
paginação do Portal repete e pula linhas), e a lista de órgãos do filtro. Grava em dados-fonte/.
Uso: python3 diarometro/coleta.py 2026"""
import sys, json, time, re, html as h
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from coleta_s3 import sessao, token, post_paginado, grava, PORTAL

ano = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
op = sessao()
pag = op.open(PORTAL + "/diarias", timeout=60).read().decode()
trecho = pag[pag.find('name="Orgao"'):]; trecho = trecho[:trecho.find("</select>")]
orgaos = [[h.unescape(v), h.unescape(t)] for v, t in re.findall(r'<option value="([^"]+)"[^>]*>([^<]*)', trecho)]
grava("s3_diarias_orgaos.json", orgaos, PORTAL + "/diarias (filtro Órgão)")
tok = token(op, "/diarias")
por_mes = {}
for mes in range(1, 13):
    linhas = post_paginado(op, "/diarias/filtrar", tok, {"Exercicio": ano, "MesInicial": mes, "MesFinal": mes}, lote=20000)
    por_mes[mes] = linhas
    print("mes", mes, len(linhas))
    if not linhas and mes > time.localtime().tm_mon and ano == time.localtime().tm_year:
        break
grava(f"s3_diarias_{ano}_mensal.json", por_mes, PORTAL + f"/diarias (Exercicio={ano}, mês a mês)")
