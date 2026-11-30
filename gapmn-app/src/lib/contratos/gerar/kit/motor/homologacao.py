"""Leitura do Termo de Homologação do Compras.gov.br - sem IA."""
import re

from .texto import CNPJ_RE, PAG_RE, limpar, num_br, uma_linha

MODALIDADES = {
    "PREGAO": "Pregão Eletrônico", "PREGÃO": "Pregão Eletrônico",
    "CONCORRENCIA": "Concorrência Eletrônica", "CONCORRÊNCIA": "Concorrência Eletrônica",
    "DISPENSA": "Dispensa Eletrônica",
    "INEXIGIBILIDADE": "Inexigibilidade", "CREDENCIAMENTO": "Credenciamento",
    "LEILAO": "Leilão", "LEILÃO": "Leilão", "CONCURSO": "Concurso",
    "DIALOGO COMPETITIVO": "Diálogo Competitivo", "DIÁLOGO COMPETITIVO": "Diálogo Competitivo",
}
TITULO_RE = re.compile(
    r"^\s*(PREG[ÃA]O|CONCORR[ÊE]NCIA|DISPENSA|INEXIGIBILIDADE|CREDENCIAMENTO|LEIL[ÃA]O|CONCURSO|DI[ÁA]LOGO COMPETITIVO)"
    r"(?:\s+ELETR[ÔO]NIC[OA])?\s*(?:N[ºo°.]*\s*)?(\d+/\d{4})\s*$", re.I)


def ler_homologacao(txt):
    bruto = limpar(txt)
    linhas = bruto.split("\n")
    r = {"modalidade": None, "numero": None, "licitacao": None, "titulo": None}
    # Título da 1ª página: logo abaixo de "TERMO DE HOMOLOGAÇÃO" e da UASG (ex.: "PREGÃO 184/2026")
    for l in linhas[:40]:
        m = TITULO_RE.match(l)
        if m:
            mod = m.group(1).upper()
            r["titulo"] = l.strip()
            r["modalidade"] = MODALIDADES.get(mod, mod.title())
            r["numero"] = m.group(2)  # copiado exatamente, sem converter
            r["licitacao"] = f"{r['modalidade']} nº {r['numero']}"
            break
    corrido = uma_linha(bruto)
    m = re.search(r"Processo n[ºo°]\s*" + PAG_RE.pattern, corrido)
    r["processo"] = m.group(1) if m else None
    m = re.search(r"UASG\s+(\d{6})\s*-\s*([^\n]+)", bruto)
    r["uasg"] = m.group(1) if m else None
    r["itens"] = itens(bruto)
    return r


def itens(bruto):
    """Um registro por item: descrição, quantidade, unidade, adjudicatário e valores."""
    blocos = re.split(r"(?m)^\s*Item\s+(\d+)\s*-\s*", bruto)
    out = []
    for k in range(1, len(blocos) - 1, 2):
        n, corpo = blocos[k], blocos[k + 1]
        desc = corpo.split("Quantidade:")[0]
        desc = uma_linha(re.sub(r"^\s*null\s*", "", desc))
        desc = re.sub(r"\s*,?\s*conforme item [\d.]+ do TR\.?\s*$", "", desc, flags=re.I).strip()
        desc = _sem_nome_catalogo(desc)
        c = uma_linha(corpo)
        q = re.search(r"Quantidade:\s*([\d.,]+)", c)
        un = re.search(r"Unidade de fornecimento:\s*(.+?)\s+(?:R\$|Intervalo|Situa)", c)
        adj = re.search(
            r"Adjudicado e Homologado por .*? para (.+?), CNPJ " + CNPJ_RE.pattern +
            r", melhor lance: R\$ ([\d.,]+) \(unit[áa]rio\) / R\$ ([\d.,]+) \(total\)"
            r"(?:, valor negociado: R\$ ([\d.,]+) \(unit[áa]rio\) / R\$ ([\d.,]+) \(total\))?", c)
        sit = re.search(r"Situa[çc][ãa]o:\s*(.+?)\s{1,}(?:Crit|Adjud|$)", c)
        reg = {"item": n, "descricao": desc, "quantidade": num_br(q.group(1)) if q else None,
               "unidade": None if (not un or un.group(1).strip().lower() == "null") else un.group(1).strip(),
               "situacao": sit.group(1).strip() if sit else None,
               "fornecedor": None, "cnpj": None, "valor_unitario": None, "valor_total": None}
        if adj:
            reg["fornecedor"], reg["cnpj"] = adj.group(1).strip(), adj.group(2)
            neg_u, neg_t = num_br(adj.group(5)), num_br(adj.group(6))
            reg["valor_unitario"] = neg_u if neg_u is not None else num_br(adj.group(3))
            reg["valor_total"] = neg_t if neg_t is not None else num_br(adj.group(4))
        out.append(reg)
    return out


def _sem_nome_catalogo(desc):
    """O Compras.gov repete o nome do catálogo antes da descrição do item
    ("Pacote de serviços smp (...) Pacote de Serviços SMP (...)"): fica só a descrição do órgão."""
    palavras = desc.split()
    if len(palavras) > 6:
        ini = " ".join(palavras[:3]).lower()
        p = desc.lower().find(ini, len(ini))
        if p > 0:
            desc = desc[p:]
    desc = desc.rstrip(" ;,.")
    return desc + ", conforme Termo de Referência." if desc else desc


def itens_da_empresa(hom, cnpj, itens_informados=None):
    so = re.sub(r"\D", "", cnpj or "")
    sel = [i for i in hom.get("itens", []) if re.sub(r"\D", "", i.get("cnpj") or "") == so]
    if itens_informados:
        sel = [i for i in sel if i["item"] in itens_informados]
    return sel
