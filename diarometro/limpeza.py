"""Diarômetro: leitura das linhas de diárias do Portal, sem repetição e com a quantidade conferida.
A quantidade do Portal tem erros de digitação (ex.: 1.101,50 diárias numa viagem de 6 dias). Regra: vale a quantidade
informada se cabe no período (dias + 1); senão, valor total ÷ valor da diária; sem valor, o período menos meia diária."""
import re, datetime
def brl(s):
    s = (s or "").replace("R$", "").replace(".", "").replace(",", ".").strip()
    return float(s) if re.fullmatch(r"-?\d+(\.\d+)?", s) else 0.0
def dias_do_periodo(p):
    m = re.match(r"(\d{2}/\d{2}/\d{4}) a (\d{2}/\d{2}/\d{4})", p or "")
    if not m: return None, None
    a, b = (datetime.datetime.strptime(x, "%d/%m/%Y").date() for x in m.groups())
    return a, (b - a).days + 1
def linhas_limpas(por_mes):
    vistos, saida = set(), []
    for mes, ls in por_mes.items():
        for r in ls:
            k = (r["solicitacao"], r["nome"], r["periodo"], r["valorTotalDiaria"], r["autorizacao"])
            if k in vistos: continue
            vistos.add(k)
            inicio, dias = dias_do_periodo(r["periodo"])
            q, total, unit = brl(r["quantidade"]), brl(r["valorTotalDiaria"]), brl(r["valorDiaria"])
            corrigida = False
            if dias is not None and (q > dias + 1 or dias > 120):
                corrigida = True
                q = round(total / unit * 2) / 2 if unit and total else max(0.5, min(dias, 120) - 0.5)
                if dias > 120: dias = None
            saida.append({**r, "_mes": int(mes), "_q": q, "_valor": total, "_unit": unit, "_inicio": inicio, "_dias": dias, "_corrigida": corrigida})
    return saida
