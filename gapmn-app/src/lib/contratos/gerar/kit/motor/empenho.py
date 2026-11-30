"""Leitura da Solicitação de Empenho (SILOMS) ou da Nota de Empenho (SIAFI / Contratos.gov.br) - sem IA.

Regras do Chefe da SCON (30/11/2026) para a cláusula de dotação orçamentária:
  - Gestão/Unidade     = o que vem escrito em UGCRED (copiado como está);
  - Natureza de despesa = o número que vem depois da sigla ND (copiado como está);
  - Nota de Empenho    = o nº da NE (aaaaNEnnnnnn), se a solicitação trouxer; se não trouxer,
                         fica em amarelo para preencher à mão.
Fonte, PTRES e PI: lidos se o documento trouxer; se não, saem os do TR em amarelo.

Os rótulos são procurados (1) na mesma linha ("UGCRED: 120094", "ND 339040") e
(2) em layout de tabela, com o valor na linha de baixo, na mesma coluna do rótulo.

ATENÇÃO: ainda sem PDF real de solicitação de empenho para calibrar. Campo não achado fica vazio,
aparece na tela de conferência e sai em amarelo no contrato (nunca é inventado).
"""
import re

from .texto import CNPJ_RE, limpar, num_br, uma_linha

# rótulo -> regex do valor
UGCRED_ROT = re.compile(r"\bUG\s*-?\s*CRED(?:ORA|ITO)?\b\.?", re.I)
UGCRED_VAL = re.compile(r"\d{5,6}(?:\s*/\s*\d{5,6})?")
ND_ROT = re.compile(r"(?<![A-Za-zÀ-ÿ])N\.?\s?D\.?(?![A-Za-zÀ-ÿ])")          # "ND", "N.D." (maiúsculas)
ND_VAL = re.compile(r"\d(?:[\d.]*\d)?(?:\s*/\s*\d{2})?")
FONTE_ROT = re.compile(r"\bFONTE(?:\s+DE\s+RECURSOS?)?\b", re.I)
FONTE_VAL = re.compile(r"[0-9][0-9A-Z]{3,9}\b")
PTRES_ROT = re.compile(r"\bPTRES\b", re.I)
PTRES_VAL = re.compile(r"(?:\d{6}|[A-Z]{2,4}\d{4,6}(?:\.[A-Z0-9]{2,6})?)\b")
PI_ROT = re.compile(r"\b(?:PLANO\s+INTERNO|PI)\b", re.I)
PI_VAL = re.compile(r"[A-Z0-9]{6,11}\b")
VALOR_ROT = re.compile(r"\bVALOR(?:\s+(?:TOTAL|SOLICITADO|DO\s+EMPENHO|DA\s+NE))?\b", re.I)
VALOR_VAL = re.compile(r"(?:R\$\s*)?[\d.]+,\d{2}")
NE_RE = re.compile(r"\b(\d{4}\s?NE\s?\d{6})\b")


def _r(rx, txt, flags=re.I):
    m = re.search(rx, txt, flags)
    return m.group(1).strip() if m else None


def _celulas(linha):
    """Células de uma linha em layout (pdftotext -layout): blocos separados por 2+ espaços."""
    return [(m.start(), m.group(0)) for m in re.finditer(r"\S+(?: \S+)*", linha)]


def valor_rotulo(linhas, rot, val, ate=3):
    """Valor de um rótulo: na mesma linha, logo depois do rótulo; senão, na(s) linha(s) de baixo,
    na célula alinhada com o rótulo (cabeçalho de tabela)."""
    for i, lin in enumerate(linhas):
        for m in rot.finditer(lin):
            depois = lin[m.end():]
            mv = re.match(r"\s*[:\-–=]?\s*(" + val.pattern + r")", depois, val.flags)
            if mv:
                return re.sub(r"\s*/\s*", "/", mv.group(1).strip())
            # tabela: valor embaixo, na mesma coluna
            col = m.start()
            for prox in [x for x in linhas[i + 1:i + 1 + ate] if x.strip()][:2]:
                melhor = None
                candidatos = _celulas(prox) + [(m.start(), m.group(0)) for m in re.finditer(r"\S+", prox)]
                for ini, cel in candidatos:
                    fim = ini + len(cel)
                    if ini - 3 <= col <= fim + 1 or abs(ini - col) <= 6:
                        mv = val.fullmatch(cel.strip()) or val.match(cel.strip())
                        if mv and (melhor is None or abs(ini - col) < melhor[0]):
                            melhor = (abs(ini - col), re.sub(r"\s*/\s*", "/", mv.group(0)))
                if melhor:
                    return melhor[1]
    return None


def _digitos(t):
    return re.sub(r"\D", "", t or "")


def ler_empenho(txt):
    bruto = limpar(txt)
    linhas = bruto.splitlines()
    c = uma_linha(bruto)
    ugcred = valor_rotulo(linhas, UGCRED_ROT, UGCRED_VAL)
    nd = valor_rotulo(linhas, ND_ROT, ND_VAL)
    if nd and len(_digitos(nd)) < 6:  # "ND 1" (item, página...) não é natureza de despesa
        nd = None
    ne = NE_RE.search(c)
    r = {
        "documento": "solicitacao_empenho" if (ugcred or re.search(r"SOLICITA[ÇC][ÃA]O\s+DE\s+EMPENHO", c, re.I)) else "nota_empenho",
        "numero": re.sub(r"\s", "", ne.group(1)) if ne else None,
        "ugcred": ugcred,
        "nd": nd,
        "data": _r(r"(?:Data de Emiss[ãa]o|Emiss[ãa]o)\s*:?\s*(\d{2}/\d{2}/\d{4})", c),
        "ug_emitente": _r(r"UG\s*(?:Emitente)?\s*:?\s*(\d{6})", c),
        "gestao": _r(r"Gest[ãa]o\s*(?:Emitente)?\s*:?\s*(\d{5})\b", c),
        "natureza_despesa": nd or _r(r"Natureza de Despesa\s*:?\s*(\d{6})", c) or _r(r"\b(3[34]9[0-9]\d{2})\s*-\s*[A-Z]", c, 0),
        "subelemento": _r(r"Sub(?:elemento|item)\s*:?\s*(\d{2})\b", c),
        "fonte": valor_rotulo(linhas, FONTE_ROT, FONTE_VAL),
        "ptres": valor_rotulo(linhas, PTRES_ROT, PTRES_VAL),
        "plano_interno": valor_rotulo(linhas, PI_ROT, PI_VAL),
        "tipo": _r(r"\b(Ordin[áa]rio|Estimativo|Global)\b", c),
        "valor": None, "favorecido_cnpj": None, "favorecido_nome": None,
        "licitacao": None, "processo": _r(r"\b(\d{5}\.\d{6}/\d{4}-\d{2})\b", c, 0),
    }
    d = _digitos(r["natureza_despesa"])
    if not r["subelemento"] and len(d) == 8:  # ND 33904014 -> elemento 339040, subelemento 14
        r["subelemento"] = d[6:]
    v = valor_rotulo(linhas, VALOR_ROT, VALOR_VAL)
    r["valor"] = num_br(re.sub(r"R\$\s*", "", v)) if v else None
    m = re.search(r"(?:Favorecido|Fornecedor|Credor)\s*:?\s*" + CNPJ_RE.pattern + r"\s*-?\s*([A-Z0-9][^\n]{2,80}?)(?=\s{2,}|\s+\d{2}/|$)", bruto, re.I | re.M)
    if not m:
        m = re.search(CNPJ_RE.pattern + r"\s+-?\s*([A-Z][A-Z0-9 .&/-]{2,80})", bruto)
    if m:
        r["favorecido_cnpj"], r["favorecido_nome"] = m.group(1), m.group(2).strip()
    m = re.search(r"(PREG[ÃA]O|CONCORR[ÊE]NCIA|DISPENSA|INEXIGIBILIDADE)[^\d]{0,30}?(\d+/\d{4})", c, re.I)
    if m:
        r["licitacao"] = f"{m.group(1).title()} {m.group(2)}"
    return r


CAMPOS_DOT = ("gestao_unidade", "fonte", "programa_trabalho", "natureza_despesa", "plano_interno", "nota_empenho")


def dotacao_do_empenho(ne, dot_tr):
    """Dotação a partir da solicitação/nota de empenho. Campo achado no documento sai normal;
    campo que não está no documento sai com o valor do TR (ou vazio) EM AMARELO."""
    if ne.get("ugcred"):
        gu = ne["ugcred"]                                   # como está escrito em UGCRED
    elif ne.get("ug_emitente"):
        gu = f"{ne.get('gestao') or '00001'}/{ne['ug_emitente']}"
    else:
        gu = None
    doc = {"gestao_unidade": gu, "fonte": ne.get("fonte"), "programa_trabalho": ne.get("ptres"),
           "natureza_despesa": ne.get("natureza_despesa"), "plano_interno": ne.get("plano_interno"),
           "nota_empenho": ne.get("numero")}
    dot = {"origem": "nota_empenho", "documento": ne.get("documento"),
           "campos_doc": [k for k in CAMPOS_DOT if doc.get(k)]}
    for k in CAMPOS_DOT:
        dot[k] = doc.get(k) or (dot_tr or {}).get(k)
    return dot
