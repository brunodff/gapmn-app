#!/usr/bin/env python3
"""
SCON/GAP-MN – Período do índice de cada reajuste (aba Reajustes do gapmn.app) – regra revisada em 01/12/2026

Efeitos financeiros: sempre no dia 1º do mês de aniversário da data do orçamento (orçamento 12/2023 → 01/12/2024,
01/12/2025…). O que muda conforme o índice é QUAL janela de 12 meses é consultada:

  INCC (FGV: INCC-M, INCC-DI) – botão "Buscar na FGV"
      12 meses começando no mês SEGUINTE ao do orçamento e terminando no MESMO mês do orçamento, um ano depois.
      Orçamento 12/2023 → 1º reajuste: 01/2024 a 12/2024 → linha "dez/24" da tabela "acumulado em 12 meses"
      da FGV (INCC-M: 6,34%). Antes o site lia a linha "nov/24" (6,08%), um mês antes – errado.

  IPCA, INPC, IGP-M e demais da Calculadora do Cidadão (Banco Central) – sem mudança
      12 índices do mês do orçamento até o mês anterior ao aniversário.
      Orçamento 07/2024 → 1º reajuste: 07/2024 a 06/2025 (data inicial e final digitadas na Calculadora).

Uso: python3 periodo_indice.py INCC 12/2023 3      (índice, data do orçamento, quantos reajustes listar)
"""
import sys

FGV_MESMO_MES = ("INCC", "INCC-M", "INCC-DI", "INCC M", "INCC DI", "INCC/FGV", "INCC-M/FGV", "INCC-DI/FGV")
MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]


def _norm(indice):
    return str(indice or "").upper().replace("–", "-").strip()


def regra(indice):
    """'FGV_MESMO_MES' (INCC) ou 'DOZE_INDICES' (Calculadora do Cidadão e demais)."""
    i = _norm(indice)
    return "FGV_MESMO_MES" if i in FGV_MESMO_MES or i.startswith("INCC") else "DOZE_INDICES"


def _soma(a, m, n):
    t = a * 12 + (m - 1) + n
    return t // 12, t % 12 + 1


def periodo(indice, data_orcamento, k):
    """k-ésimo reajuste (1, 2, …) → dict com início, fim, efeitos (1º dia do aniversário), regra e a linha a ler na FGV."""
    m0, a0 = (int(x) for x in data_orcamento.split("/"))
    r = regra(indice)
    if r == "FGV_MESMO_MES":
        ini, fim = _soma(a0, m0, 12 * (k - 1) + 1), _soma(a0, m0, 12 * k)
    else:
        ini, fim = _soma(a0, m0, 12 * (k - 1)), _soma(a0, m0, 12 * k - 1)
    ef = _soma(a0, m0, 12 * k)
    out = {"ordem": k, "regra": r,
           "inicio": f"{ini[1]:02d}/{ini[0]}", "fim": f"{fim[1]:02d}/{fim[0]}",
           "periodo": f"{ini[1]:02d}/{ini[0]} a {fim[1]:02d}/{fim[0]}",
           "efeitos": f"01/{ef[1]:02d}/{ef[0]}"}
    if r == "FGV_MESMO_MES":
        serie = "incc-di" if "DI" in _norm(indice) else "incc-m"
        out["linha_fgv"] = f"{MESES[fim[1] - 1]}/{str(fim[0])[2:]}"            # ex.: dez/24
        out["pagina_fgv"] = f"https://portal.fgv.br/noticias/{serie}-{fim[0]}"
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
