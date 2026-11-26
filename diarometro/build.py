"""Diarômetro: gera diarometro/diarometro.html (arquivo único) a partir de src/diarometro.html e dados.json.
Ordem completa: coleta.py ANO, coleta_empenhos.py ANO, coleta_siglas.py ANO, (coleta_s3.py msc_mensal), build_dados.py, build.py."""
import json
from pathlib import Path
aqui = Path(__file__).parent
dados = json.loads((aqui / "dados.json").read_text())
html = (aqui / "src/diarometro.html").read_text().replace("/*DADOS*/", json.dumps(dados, ensure_ascii=False))
(aqui / "diarometro.html").write_text(html)
print("gravado diarometro/diarometro.html", len(html) // 1024, "KB")
