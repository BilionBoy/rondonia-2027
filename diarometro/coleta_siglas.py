"""Diarômetro: a sigla que o Portal usa em cada Unidade Gestora (consulta de 1 nota por UG no ano)."""
import sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from coleta_s3 import sessao, token, grava, PORTAL
import urllib.request, urllib.parse
ano = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
ugs = json.load(open(Path(__file__).resolve().parent.parent / "dados-fonte/s9_ugs.json"))["dados"]
op = sessao(); op.open(PORTAL + "/despesa/despesa-estadual", timeout=60).read()
tok = token(op, "/Despesa/FormConsultaEmpenho")
saida = []
for codigo, nome in ugs:
    corpo = {"AnoAvancado": ano, "MesInicialAvancado": 1, "MesFinalAvancado": 12, "CodUg": codigo, "__RequestVerificationToken": tok, "draw": 1, "start": 0, "length": 1}
    j = json.loads(op.open(urllib.request.Request(PORTAL + "/Despesa/FiltrarEmpenhos", data=urllib.parse.urlencode(corpo).encode()), timeout=120).read())
    sigla = j["data"][0]["unidadeGestora"] if j["data"] else None
    saida.append([codigo, nome, sigla]); print(codigo, sigla, nome[:50])
grava("s9_ugs_siglas.json", saida, PORTAL + "/Despesa/FiltrarEmpenhos (CodUg, 1 nota por UG)")
