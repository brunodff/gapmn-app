#!/usr/bin/env python3
"""
SCON/GAP-MN – Seção 4 "Itens" da aba Reajustes: valores do CONTRATO INICIAL (regra de 01/12/2026)

Problema relatado: no teste do 021/GAPMN-BAMN/2024 a seção 4 veio com os valores da última alteração do contrato
(R$ 740 mil, já reajustados) em vez dos iniciais (R$ 697 mil). Como a memória aplica todos os reajustes a partir
da seção 4, o 1º reajuste foi contado duas vezes e o valor final passou de R$ 800 mil (o certo era cerca de R$ 780 mil).

Regras:
  1. Fonte: SÓ o instrumento "Contrato" (o termo de contrato original, 1º documento do histórico no Contratos.gov.br
     / PDF do contrato no PNCP). Nunca a tabela de um Termo Aditivo, Termo de Apostilamento ou os itens "atuais"
     do Contratos.gov.br (que já trazem reajustes e acréscimos/supressões).
  2. Conferência: soma dos itens (anual) = VALOR INICIAL do contrato (Contratos.gov.br `valor_inicial`, não
     `valor_global`). Vigência inicial diferente de 12 meses → valor inicial × 12 ÷ meses.
  3. Colunas da tabela do contrato:
       - tem coluna MENSAL (valor unitário mensal, valor mensal, ou unidade "mês" com valor unitário) →
         preencher "Unitário mensal" E "Valor anual";
       - tem um valor só por item (valor unitário de uma unidade qualquer + valor total/anual) →
         preencher só "Valor anual"; "Unitário mensal" fica vazio, sem a conferência do fator 12 e sem a coluna
         de unitário na memória.
  4. A coluna "Valor na base" passa a se chamar "Valor anual" (valor de cada item em 12 meses, do contrato inicial).

Uso: python3 itens_contrato_inicial.py contrato.pdf [valor_inicial] [meses_vigencia_inicial]
     (lê as tabelas com pdfplumber; para testar sem PDF, veja testes_rev11.py)
"""
import re, sys, unicodedata


def norm(t):
    t = unicodedata.normalize("NFD", str(t or "").lower())
    return re.sub(r"\s+", " ", "".join(c for c in t if unicodedata.category(c) != "Mn")).strip()


def num(x):
    t = str(x or "").replace("R$", "").replace(" ", "").strip()
    if not re.search(r"\d", t):
        return None
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    elif t.count(".") > 1:
        t = t.replace(".", "")
    try:
        return float(t)
    except ValueError:
        return None


def classificar_colunas(cabecalho):
    """Cabeçalho da tabela de itens → {papel: índice}. Papéis: item, descricao, catser, unidade, qtd,
    unit_mensal, valor_mensal, unit, valor_anual, valor_total."""
    col = {}
    for i, h in enumerate(cabecalho):
        n = norm(h)
        if not n:
            continue
        if re.fullmatch(r"(n[ºo°.]*\s*)?(do\s*)?item|it\.?|#", n) and "item" not in col:
            col["item"] = i
        elif re.search(r"descri|especifica|objeto|servico|material", n) and "descricao" not in col:
            col["descricao"] = i
        elif re.search(r"catser|catmat|codigo|cod\.", n):
            col["catser"] = i
        elif re.search(r"unid|u\.?\s*m\.?$|medida", n) and not re.search(r"valor|preco|r\$", n):
            col["unidade"] = i
        elif re.search(r"qu?a?n?t|qtde|qtd", n) and not re.search(r"valor|preco", n):
            col["qtd"] = i
        elif re.search(r"(valor|preco).*unit.*mens|unit.*mens|mensal.*unit", n):
            col["unit_mensal"] = i
        elif re.search(r"(valor|preco).*mens|mensal", n):
            col["valor_mensal"] = i
        elif re.search(r"anual|12 meses|doze meses", n):
            col["valor_anual"] = i
        elif re.search(r"unit", n):
            col["unit"] = i
        elif re.search(r"total|global|valor", n):
            col["valor_total"] = i
    return col


def montar_itens(cabecalho, linhas, valor_inicial=None, meses_vigencia=12):
    """Linhas da tabela do CONTRATO INICIAL → (itens, info, avisos). Cada item: item, descricao, catser, qtd_inicial,
    qtd, unitario_mensal (ou None), valor_anual."""
    c = classificar_colunas(cabecalho)
    avisos, itens = [], []
    unidade_mes = False
    for ln in linhas:
        g = lambda k: ln[c[k]] if k in c and c[k] < len(ln) else None
        it = str(g("item") or "").strip()
        if not re.match(r"^\d", it):                     # linhas de total/subtotal/grupo ficam de fora
            continue
        qtd = num(g("qtd")) or 1.0
        un = norm(g("unidade"))
        mensal_unit = num(g("unit_mensal"))
        if mensal_unit is None and num(g("valor_mensal")) is not None:
            vm = num(g("valor_mensal"))
            mensal_unit = round(vm / qtd, 2) if qtd else vm
            if qtd and abs(mensal_unit * qtd - vm) >= 0.01:
                avisos.append(f"Item {it}: valor mensal {vm:.2f} ÷ qtd {qtd:g} não dá valor exato – conferir o unitário.")
        if mensal_unit is None and re.fullmatch(r"(mes|meses|mensal|mes\(es\)|m[eê]s)", un or "") and num(g("unit")) is not None:
            mensal_unit, unidade_mes = num(g("unit")), True
        anual = num(g("valor_anual"))
        if anual is None:
            tot = num(g("valor_total"))
            if tot is not None:
                anual = round(tot * 12 / meses_vigencia, 2) if meses_vigencia and meses_vigencia != 12 else tot
        if anual is None and mensal_unit is not None:
            anual = round(mensal_unit * qtd * (1 if unidade_mes else 12), 2)
        if anual is None and num(g("unit")) is not None:
            anual = round(num(g("unit")) * qtd, 2)
        itens.append({"item": int(it) if it.isdigit() else it, "descricao": str(g("descricao") or "").strip(),
                      "catser": str(g("catser") or "").strip() or None, "qtd_inicial": qtd, "qtd": qtd,
                      "unitario_mensal": mensal_unit, "valor_anual": anual})
    tem_mensal = any(i["unitario_mensal"] is not None for i in itens)
    # unidade "mês": a quantidade já são os meses (ex.: 12 meses × R$ 34.850,00); o fator do unitário é 1
    fator = 1 if unidade_mes else (12 if tem_mensal else None)
    if tem_mensal and fator:
        for i in itens:
            if i["unitario_mensal"] is not None and i["valor_anual"] is not None and \
                    abs(round(i["unitario_mensal"] * i["qtd"] * fator, 2) - i["valor_anual"]) >= 0.05:
                avisos.append(f"Item {i['item']}: unitário mensal × qtd × {fator} ≠ valor anual – conferir a tabela do contrato.")
    soma = round(sum(i["valor_anual"] or 0 for i in itens), 2)
    alvo = None
    if valor_inicial is not None:
        alvo = round(valor_inicial * 12 / meses_vigencia, 2) if meses_vigencia and meses_vigencia != 12 else valor_inicial
        if meses_vigencia and meses_vigencia != 12:
            avisos.append(f"Vigência inicial de {meses_vigencia} meses: valor anual = valor inicial × 12 ÷ {meses_vigencia}.")
        if abs(soma - alvo) >= 0.05:
            avisos.append(f"🔴 Soma dos itens ({soma:,.2f}) ≠ valor inicial anual do contrato ({alvo:,.2f}): a tabela lida "
                          "não é a do contrato inicial ou está incompleta – conferir antes de calcular.")
    info = {"colunas": c, "tem_mensal": tem_mensal, "fator_unitario": fator,
            "mostrar_unitario_na_memoria": tem_mensal, "soma_itens": soma, "valor_inicial_anual": alvo,
            "colunas_site": ["Item", "Descrição", "CATSER", "Qtd atual", "Qtd inicial"]
                            + (["Unitário mensal"] if tem_mensal else []) + ["Valor anual"]}
    return itens, info, avisos


def documento_fonte(historico):
    """Escolhe o instrumento de onde a seção 4 é lida: o 'Contrato' (tipo do 1º registro do histórico)."""
    for h in historico or []:
        t = norm(h.get("tipo") or h.get("documento"))
        if t.startswith("contrato") and "aditivo" not in t and "apostil" not in t:
            return h
    return None


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    import pdfplumber, json
    vi = num(sys.argv[2]) if len(sys.argv) > 2 else None
    meses = int(sys.argv[3]) if len(sys.argv) > 3 else 12
    with pdfplumber.open(sys.argv[1]) as pdf:
        for pg in pdf.pages:
            for t in pg.extract_tables():
                if not t or len(t) < 2:
                    continue
                c = classificar_colunas(t[0])
                if "item" in c and ("valor_anual" in c or "valor_total" in c or "unit" in c or "unit_mensal" in c):
                    itens, info, av = montar_itens(t[0], t[1:], vi, meses)
                    print(json.dumps({"itens": itens, **info}, ensure_ascii=False, indent=1))
                    for a in av:
                        print("⚠️", a)
