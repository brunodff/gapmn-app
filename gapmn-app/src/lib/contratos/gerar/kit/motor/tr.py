"""Leitura do Termo de Referência (modelo "TR digital" do Compras.gov / AGU) - sem IA."""
import re

from .texto import ITEM_RE, PAG_RE, limpar, num_br, uma_linha

SECAO_RE = re.compile(r"^\s*(\d{1,2})\.\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-ZÁÉÍÓÚÂÊÔÃÕÇ ,/–\-]{4,})\s*$")


def _linhas(txt):
    return limpar(txt).split("\n")


def secoes(linhas):
    """{'MODELO DE EXECUÇÃO DO OBJETO': '6', ...}"""
    out = {}
    for l in linhas:
        m = SECAO_RE.match(l)
        if m:
            out.setdefault(re.sub(r"\s+", " ", m.group(2)).strip(), m.group(1))
    return out


def secao_num(secs, *chaves):
    for titulo, n in secs.items():
        if all(k in titulo for k in chaves):
            return n
    return None


def _eh_titulo(linhas, i):
    """Subtítulo do TR digital: linha curta, sem número, seguida de um item numerado."""
    l = linhas[i].strip()
    if not l or ITEM_RE.match(l) or SECAO_RE.match(linhas[i]) or len(l) > 70 or l.endswith((".", ";", ":", ",")):
        return False
    if not re.match(r"^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]", l):
        return False
    vistos = 0
    for j in range(i + 1, min(i + 40, len(linhas))):
        if not linhas[j].strip():
            continue
        vistos += 1
        if ITEM_RE.match(linhas[j]):
            return True
        if vistos >= 2:
            return False
    return False


def faixa(linhas, titulo_re):
    """Primeiro e último item (nível x.y) sob o subtítulo que casa com titulo_re."""
    rx = re.compile(titulo_re, re.I)
    for i, l in enumerate(linhas):
        if rx.fullmatch(l.strip()) and _eh_titulo(linhas, i):
            itens = []
            for j in range(i + 1, len(linhas)):
                if SECAO_RE.match(linhas[j]) or (j > i + 1 and _eh_titulo(linhas, j)):
                    break
                m = ITEM_RE.match(linhas[j])
                if m and m.group(1).count(".") == 1:
                    itens.append(m.group(1))
            if itens:
                return itens[0], itens[-1]
    return None


def ref_faixa(fx):
    if not fx:
        return None
    a, b = fx
    sec = a.split(".")[0]
    return f"item {sec}, subitem {a}" if a == b else f"item {sec}, subitens {a} a {b}"


CAB_TABELA = ("ITEM", "GRUPO", "LOTE", "ESPECIFICA", "DESCRI", "CATSER", "CATMAT", "CÓDIGO", "CODIGO", "UNIDADE", "UND",
              "UNID", "QUANT", "QTD", "VALOR", "MEDIDA", "MESES", "TOTAL", "PREÇO", "PRECO")


def _inicio_tabela(l):
    """A linha já é a tabela de itens? (cabeçalho com nomes de coluna, ou linha em colunas largas).
    Texto corrido do item (mesmo com "valor", "item" ou "R$") não conta: tem espaçamento simples."""
    t = l.strip()
    largos = len(re.findall(r"\S {3,}(?=\S)", t))           # colunas separadas por 3+ espaços
    up = _sem_acento_up(t)
    chaves = sum(1 for k in CAB_TABELA if re.search(r"\b" + _sem_acento_up(k), up))
    maiusculas = sum(ch.isupper() for ch in t) >= 0.6 * max(1, sum(ch.isalpha() for ch in t))
    if chaves >= 3 and (maiusculas or largos >= 2):
        return True                                          # cabeçalho da tabela
    if largos >= 3:
        return True                                          # linha da tabela (4+ colunas)
    if largos >= 2 and (re.search(r"R\$\s*\d", t) or re.match(r"\d{1,3}\s{3,}", t)):
        return True                                          # linha com valores / nº do item
    if len(re.findall(r"R\$\s*\d", t)) >= 2 or re.match(r"\d{1,3}\s+\S.*R\$\s*\d", t):
        return True                                          # linha da tabela com espaçamento simples (pdfplumber)
    return False


def _sem_acento_up(t):
    import unicodedata
    return "".join(ch for ch in unicodedata.normalize("NFD", t.upper()) if unicodedata.category(ch) != "Mn")


def item_texto(linhas, numero, ate_tabela=True):
    """Texto do item numerado, como está no documento: para no próximo item/subtítulo e, se
    ate_tabela, antes da tabela que vem logo depois (o texto acaba no fim do parágrafo)."""
    for i, l in enumerate(linhas):
        m = ITEM_RE.match(l)
        if m and m.group(1) == numero:
            partes = [m.group(2)]
            for j in range(i + 1, len(linhas)):
                lj = linhas[j]
                if ITEM_RE.match(lj) or SECAO_RE.match(lj) or _eh_titulo(linhas, j):
                    break
                if ate_tabela and lj.strip() and _inicio_tabela(lj):
                    break
                if ate_tabela and not lj.strip() and re.search(r"[.:;]\s*$", partes[-1]):
                    break  # fim do parágrafo (frase terminada + linha em branco)
                partes.append(lj)
            return uma_linha("\n".join(partes))
    return None


def ler_tr(txt, tabelas=None):
    linhas = _linhas(txt)
    corrido = uma_linha("\n".join(linhas))
    secs = secoes(linhas)
    r = {"_secoes": secs}

    # PAG (Processo Administrativo) e nº da contratação, no quadro "Outras informações"
    m = re.search(r"Processo Administrativo[\s\S]{0,600}?" + PAG_RE.pattern, "\n".join(linhas[:60]))
    r["pag"] = m.group(1) if m else (PAG_RE.search(corrido).group(1) if PAG_RE.search(corrido) else None)

    # Objeto (1.1)
    # texto IGUAL ao item 1.1 do TR (sem a tabela, que vai no item 1.2 do contrato)
    r["objeto"] = item_texto(linhas, "1.1")

    # Vigência
    m = re.search(r"O prazo de vig[êe]ncia da contrata[çc][ãa]o [ée] de (\d+\s*\([^)]+\)\s*(?:meses|dias|anos))(.*?)(?:,\s*na forma|\.\s)", corrido, re.I)
    if m:
        r["vigencia_prazo"] = m.group(1)
        termo = m.group(2).strip(" ,")
        termo = re.sub(r"^contad[oa]s?\s+", "", termo, flags=re.I)
        r["vigencia_termo_inicial"] = termo or None
        n = re.match(r"(\d+)", m.group(1))
        unidade = "meses" if "mes" in m.group(1) else ("anos" if "ano" in m.group(1) else "dias")
        r["vigencia_meses"] = int(n.group(1)) * (12 if unidade == "anos" else 1) if unidade != "dias" else None
    else:
        r["vigencia_prazo"] = r["vigencia_termo_inicial"] = r["vigencia_meses"] = None

    # Natureza da contratação
    if re.search(r"art\.?\s*75,?\s*(?:inciso\s*)?VIII", corrido, re.I):
        r["natureza"] = "emergencial"
    elif re.search(r"servi[çc]os? cont[íi]nuos?|natureza continuada|enquadrad[oa] como continuad|prorrogad[oa] sucessivamente|arts?\.?\s*106 e 107", corrido, re.I):
        r["natureza"] = "continuo"
    else:
        r["natureza"] = "escopo"

    # Remissões
    execs = [secao_num(secs, "MODELO DE EXECU"), secao_num(secs, "MODELO DE GEST"), secao_num(secs, "MEDI", "PAGAMENTO")]
    execs = [e for e in execs if e]
    if execs:
        r["ref_execucao"] = ("item " + execs[0]) if len(execs) == 1 else ("itens " + ", ".join(execs[:-1]) + " e " + execs[-1])
    else:
        r["ref_execucao"] = None
    fx = faixa(linhas, r"Subcontrata[çc][ãa]o")
    r["ref_subcontratacao"] = ref_faixa(fx)
    sub_txt = item_texto(linhas, fx[0]) if fx else ""
    r["subcontratacao_admitida"] = None if not fx else not re.search(r"n[ãa]o (?:ser[áa]|[ée]) admitida|vedada", sub_txt or "", re.I)

    fx = faixa(linhas, r"Garantia da contrata[çc][ãa]o")
    r["ref_garantia"] = ref_faixa(fx)
    r["garantia_exigida"] = bool(re.search(r"Ser[áa] exigida a garantia da contrata", corrido, re.I)) and not re.search(r"N[ãa]o haver[áa] exig[êe]ncia de garantia", corrido, re.I)
    m = re.search(r"percentual de (\d+(?:,\d+)?)\s*%", corrido)
    r["garantia_percentual"] = num_br(m.group(1)) if (m and r["garantia_exigida"]) else None

    a, b = faixa(linhas, r"Prazo de pagamento"), faixa(linhas, r"Forma de pagamento")
    r["ref_pagamento"] = ref_faixa((a[0], (b or a)[1])) if a else ref_faixa(b)

    fx = faixa(linhas, r"Reajuste")
    r["ref_reajuste"] = ref_faixa(fx)
    m = re.search(r"data do or[çc]amento estimado,?\s*(?:em\s*)?(\d{2}/\d{2}/\d{4}|\d{2}/\d{4})", corrido, re.I)
    r["data_orcamento"] = m.group(1) if m else None
    m = re.search(r"aplica[çc][ãa]o d[oa]s?\s+(?:[íi]ndice\s+)?([^,;]{3,90}?\(\s*[A-Z][A-Z0-9\-/ ]{1,12}\))", corrido)
    r["indice"] = re.sub(r"\s+", " ", m.group(1)).strip() if m else None
    r["irreajustavel"] = bool(re.search(r"irreajust[áa]ve(?:l|is) durante toda a vig", corrido, re.I))

    sanc = secao_num(secs, "SAN") or secao_num(secs, "INFRA")
    r["ref_sancoes"] = f"item {sanc}" if sanc else None

    # Preposto dispensado no local?
    r["preposto_item"] = None
    for l in linhas:
        m = ITEM_RE.match(l)
        if m and re.search(r"n[ãa]o necessitar[áa] manter preposto", m.group(2), re.I):
            r["preposto_item"] = m.group(1)

    # Dotação (seção ADEQUAÇÃO ORÇAMENTÁRIA)
    dot = {}
    for chave, rx in (("gestao_unidade", r"Gest[ãa]o/?\s*unidade:\s*([\w./-]+?)[;,.]?\s"),
                      ("fonte", r"Fonte de recursos?:\s*([\w]+)"),
                      ("programa_trabalho", r"Programa de trabalho:\s*([\w.]+?)[;,]?\s"),
                      ("natureza_despesa", r"(?:Elemento|Natureza) de despesa:\s*([\d.]{6,10})"),
                      ("plano_interno", r"Plano interno:\s*([A-Z0-9]+)")):
        m = re.search(rx, corrido + " ", re.I)
        dot[chave] = m.group(1).rstrip(".;,") if m else None
    if dot.get("natureza_despesa"):
        dot["natureza_despesa"] = re.sub(r"\D", "", dot["natureza_despesa"])[:6]
    if dot.get("gestao_unidade") and "/" not in dot["gestao_unidade"]:
        dot["gestao_unidade"] = f"00001/{dot['gestao_unidade']}"
    r["dotacao"] = dot

    # Tabela de itens (CATSER/CATMAT, unidade, quantidade, meses)
    r["itens_tabela"] = itens_da_tabela(tabelas or [])
    return r


def itens_da_tabela(tabelas):
    """Linhas de itens das tabelas que têm cabeçalho ITEM + CATSER/CATMAT."""
    out = {}
    ultimo, ncols, cesp = None, None, None
    for t in tabelas:
        if not t:
            continue
        cab = [re.sub(r"[\s-]+", "", (c or "").upper()) for c in t[0]]
        if "ITEM" not in cab or not any(c.startswith("CAT") for c in cab):
            # continuação da linha do item na página seguinte (mesmo nº de colunas, sem nº de item)
            if ultimo and cesp is not None and len(t[0]) == ncols and not any((t[0][i] or "").strip() for i in range(cesp)):
                resto = (t[0][cesp] or "").strip()
                if resto and not re.match(r"VALOR", resto, re.I):
                    out[ultimo]["especificacao"] = (out[ultimo].get("especificacao") or "") + " " + resto
            ultimo = None
            continue
        idx = {nome: i for i, nome in enumerate(cab)}
        def col(*nomes):
            for n in nomes:
                for k, i in idx.items():
                    if k.startswith(n):
                        return i
            return None
        ci, cc, cu, cq, cm = col("ITEM"), col("CAT"), col("UNIDADE"), col("QUANT"), col("TEMPO", "MESES")
        ce = col("ESPECIFICA", "DESCRI", "OBJETO")
        ncols, cesp = len(t[0]), ce
        for row in t[1:]:
            if ci is None or ci >= len(row):
                continue
            it = re.match(r"\s*(\d+)", row[ci] or "")
            if not it:
                continue
            cat = re.search(r"\b(\d{4,6})\b", row[cc] or "") if cc is not None and cc < len(row) else None
            un = re.sub(r"\s+", " ", re.split(r"\s(?=[a-zç]{2,}\s-?\s?Lei|\w+ - Lei)", row[cu] or "")[0]).strip() if cu is not None and cu < len(row) else None
            if un:
                un = re.sub(r"\)\s.*$", ")", un).replace("assina- tura", "assinatura")
            q = re.match(r"\s*([\d.,]+)", row[cq] or "") if cq is not None and cq < len(row) else None
            ms = re.match(r"\s*(\d+)", row[cm] or "") if cm is not None and cm < len(row) else None
            esp = re.sub(r"\s+", " ", row[ce] or "").strip() if ce is not None and ce < len(row) else None
            if esp and cu is not None and cu < len(row):
                # palavras da coluna "unidade" com parêntese que vazaram para a especificação
                # (o modelo digital do Compras.gov às vezes imprime "(assinatura" / "mensal)" dentro da especificação)
                for w in set(re.findall(r"\S*[()]\S*", row[cu] or "")):
                    esp = re.sub(r"(?<!\S)" + re.escape(w) + r"(?!\S)\s?", "(" if w.startswith("(") else "", esp)
                esp = re.sub(r"\s+", " ", esp).strip()
            out[it.group(1)] = {"catser": cat.group(1) if cat else None, "unidade": un or None, "especificacao": esp or None,
                                "quantidade": num_br(q.group(1)) if q else None, "meses": int(ms.group(1)) if ms else None}
            ultimo = it.group(1)
    return out
