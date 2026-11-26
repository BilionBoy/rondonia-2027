"""Diarômetro: gera diarometro/diarometro.html (arquivo único) a partir de src/diarometro.html e dados.json, e a pasta
diarometro/publicar/ no formato do site: diarometro.html + diarometro-dados/<órgão>.json (carregados ao abrir o órgão).
Ordem completa: coleta.py ANO, coleta_empenhos.py ANO, coleta_siglas.py ANO, (coleta_s3.py msc_mensal), build_dados.py,
estatisticas.py, build_orgaos.py, build.py. Para publicar: copiar o conteúdo de publicar/ para site/."""
import json, shutil
from pathlib import Path
aqui = Path(__file__).parent
dados = json.loads((aqui / "dados.json").read_text())
html = (aqui / "src/diarometro.html").read_text().replace("/*DADOS*/", json.dumps(dados, ensure_ascii=False, separators=(",", ":")))
(aqui / "diarometro.html").write_text(html)
pub = aqui / "publicar"; shutil.rmtree(pub, ignore_errors=True); (pub / "diarometro-dados").mkdir(parents=True)
(pub / "diarometro.html").write_text(html)
for f in (aqui / "orgaos").glob("*.json"): shutil.copy(f, pub / "diarometro-dados" / f.name)
print("gravado diarometro/diarometro.html", len(html) // 1024, "KB e publicar/ com", len(list((pub / "diarometro-dados").glob("*.json"))), "órgãos")
