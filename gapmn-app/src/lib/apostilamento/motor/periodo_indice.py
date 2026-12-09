#!/usr/bin/env python3
"""
SCON/GAP-MN – Período do índice e efeitos financeiros de cada reajuste (aba Reajustes do gapmn.app).
Regra revisada em 02/12/2026.

PERÍODO (12 meses) – depende do índice (regra de 01/12/2026, sem mudança):

  INCC (FGV: INCC-M, INCC-DI) – botão "Buscar na FGV"
      12 meses do mês SEGUINTE ao do orçamento até o MESMO mês do orçamento, um ano depois.
      Orçamento 12/2023 → 1º reajuste: 01/2024 a 12/2024 → linha "dez/24" da tabela "acumulado em 12 meses"
      da FGV (INCC-M: 6,34%); 2º reajuste: 01/2025 a 12/2025 → linha "dez/25".

  IPCA, INPC, IGP-M e demais da Calculadora do Cidadão (Banco Central)
      12 meses do mês do orçamento até o mês anterior ao aniversário.
      Orçamento 07/2024 → 1º reajuste: 07/2024 a 06/2025 (data inicial e final digitadas na Calculadora).

EFEITOS FINANCEIROS (regra de 02/12/2026) – para todos os índices:
      dia 1º do mês SEGUINTE ao fim do período de 12 meses.
      INCC, orçamento 12/2023 → 1º reajuste 01/2024 a 12/2024 → efeitos 01/01/2025;
                                 2º reajuste 01/2025 a 12/2025 → efeitos 01/01/2026.
      IPCA, orçamento 07/2024 → 1º reajuste 07/2024 a 06/2025 → efeitos 01/07/2025 (igual a antes).
      (Antes, o INCC saía com efeitos no próprio mês de aniversário – 01/12/2024 –, um mês antes: errado.)

Uso: python3 periodo_indice.py INCC 12/2023 3      (índice, data do orçamento, quantos reajustes listar)
"""
import sys

FGV_MESMO_MES = ("INCC", "INCC-M", "INCC-DI", "INCC M", "INCC DI", "INCC/FGV", "INCC-M/FGV", "INCC-DI/FGV")
MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
ROTULO_PERIODO = "Período (12 meses)"
PAGINA_FGV_DESDE = {"incc-m": 2025}        # 1º ano com página anual na FGV (conferido em 07/12/2026)      # título da coluna na seção 3 do site (antes: "Período (12 índices)")


def _norm(indice):
    return str(indice or "").upper().replace("–", "-").strip()


def regra(indice):
    """'FGV_MESMO_MES' (INCC) ou 'DOZE_INDICES' (Calculadora do Cidadão e demais)."""
    i = _norm(indice)
    return "FGV_MESMO_MES" if i in FGV_MESMO_MES or i.replace(" ", "").startswith("INCC") else "DOZE_INDICES"


def _soma(a, m, n):
    t = a * 12 + (m - 1) + n
    return t // 12, t % 12 + 1


def efeitos_apos(fim):
    """'12/2024' (último mês do período) → '01/01/2025' (dia 1º do mês seguinte)."""
    m, a = (int(x) for x in str(fim).strip().split("/"))
    a2, m2 = _soma(a, m, 1)
    return f"01/{m2:02d}/{a2}"


def periodo(indice, data_orcamento, k):
    """k-ésimo reajuste (1, 2, …) → dict com início, fim, efeitos (dia 1º do mês seguinte ao fim), regra e,
    no INCC, a linha a ler na tabela da FGV."""
    m0, a0 = (int(x) for x in str(data_orcamento).strip().split("/"))
    r = regra(indice)
    if r == "FGV_MESMO_MES":
        ini, fim = _soma(a0, m0, 12 * (k - 1) + 1), _soma(a0, m0, 12 * k)
    else:
        ini, fim = _soma(a0, m0, 12 * (k - 1)), _soma(a0, m0, 12 * k - 1)
    ef = _soma(fim[0], fim[1], 1)
    out = {"ordem": k, "regra": r,
           "inicio": f"{ini[1]:02d}/{ini[0]}", "fim": f"{fim[1]:02d}/{fim[0]}",
           "periodo": f"{ini[1]:02d}/{ini[0]} a {fim[1]:02d}/{fim[0]}",
           "efeitos": f"01/{ef[1]:02d}/{ef[0]}",
           "rotulo_periodo": ROTULO_PERIODO}
    if r == "FGV_MESMO_MES":
        serie = "incc-di" if "DI" in _norm(indice) else "incc-m"
        out["linha_fgv"] = f"{MESES[fim[1] - 1]}/{str(fim[0])[2:]}"            # ex.: dez/24
        # páginas anuais que existem (07/12/2026): INCC-M de 2025 em diante; cada uma traz também dezembro do ano
        # anterior (dez/24 está na de 2025). INCC-M até 2024 (exceto dez/24) e INCC-DI: sem página -> busca no Google.
        desde = PAGINA_FGV_DESDE.get(serie)
        ano_pg = (fim[0] if desde and fim[0] >= desde else
                  desde if desde and fim[1] == 12 and fim[0] == desde - 1 else None)
        out["pagina_fgv_ano"] = ano_pg
        out["pagina_fgv"] = (f"https://portal.fgv.br/noticias/{serie}-{ano_pg}" if ano_pg else
                             "https://www.google.com/search?q=" + f"índice {serie.split('-')[0].upper()} FGV {fim[0]}"
                             .replace(" ", "+"))
        out["divulgacao"] = ("fim do próprio mês (INCC-M: coleta de 21 do mês anterior a 20 do mês de referência)"
                             if serie == "incc-m" else "início do mês seguinte (INCC-DI)")
    else:
        out["calculadora"] = {"data_inicial": out["inicio"], "data_final": out["fim"]}
    return out


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__); sys.exit(1)
    n = int(sys.argv[3]) if len(sys.argv) > 3 else 3
    for k in range(1, n + 1):
        p = periodo(sys.argv[1], sys.argv[2], k)
        extra = (f"linha {p['linha_fgv']} em {p['pagina_fgv']}" if "linha_fgv" in p
                 else f"Calculadora: {p['calculadora']['data_inicial']} → {p['calculadora']['data_final']}")
        print(f"{k}º reajuste  {p['periodo']}  efeitos {p['efeitos']}  [{p['regra']}]  {extra}")
