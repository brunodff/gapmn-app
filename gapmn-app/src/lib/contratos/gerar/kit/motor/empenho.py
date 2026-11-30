"""Leitura da Nota de Empenho (impressão do SIAFI / Contratos.gov.br) - sem IA.

ATENÇÃO: calibrado com o layout público da "Nota de Empenho - Impressão Completa" (SIAFI Web).
Confirmar com um PDF real de NE da SCON/GAP-MN (campos que não forem achados ficam vazios
e aparecem para preenchimento na tela de conferência).
"""
import re

from .texto import CNPJ_RE, limpar, num_br, uma_linha


def _r(rx, txt, flags=re.I):
    m = re.search(rx, txt, flags)
    return m.group(1).strip() if m else None


def ler_empenho(txt):
    bruto = limpar(txt)
    c = uma_linha(bruto)
    r = {
        "numero": _r(r"\b(\d{4}NE\d{6})\b", c, 0),
        "data": _r(r"(?:Data de Emiss[ãa]o|Emiss[ãa]o)\s*:?\s*(\d{2}/\d{2}/\d{4})", c),
        "ug_emitente": _r(r"UG\s*(?:Emitente)?\s*:?\s*(\d{6})", c),
        "gestao": _r(r"Gest[ãa]o\s*(?:Emitente)?\s*:?\s*(\d{5})\b", c),
        "natureza_despesa": _r(r"Natureza de Despesa\s*:?\s*(\d{6})", c) or _r(r"\b(3[34]9[0-9]\d{2})\s*-\s*[A-Z]", c, 0),
        "subelemento": _r(r"Sub(?:elemento|item)\s*:?\s*(\d{2})\b", c),
        "fonte": _r(r"Fonte(?: de Recursos?)?\s*:?\s*([0-9][0-9A-Z]{3,9})\b", c),
        "ptres": _r(r"PTRES\s*:?\s*(\d{6})\b", c),
        "plano_interno": _r(r"(?:Plano Interno|\bPI)\s*:?\s*([A-Z0-9]{6,11})\b", c),
        "tipo": _r(r"\b(Ordin[áa]rio|Estimativo|Global)\b", c),
        "valor": None, "favorecido_cnpj": None, "favorecido_nome": None,
        "licitacao": None, "processo": _r(r"\b(\d{5}\.\d{6}/\d{4}-\d{2})\b", c, 0),
    }
    v = _r(r"Valor(?: Total| do Empenho| da NE)?\s*:?\s*R?\$?\s*([\d.]+,\d{2})", c)
    r["valor"] = num_br(v) if v else None
    m = re.search(r"Favorecido\s*:?\s*" + CNPJ_RE.pattern + r"\s*-?\s*([A-Z0-9][^\n]{2,80}?)(?=\s{2,}|\s+\d{2}/|$)", bruto, re.I)
    if not m:
        m = re.search(CNPJ_RE.pattern + r"\s+-?\s*([A-Z][A-Z0-9 .&/-]{2,80})", bruto)
    if m:
        r["favorecido_cnpj"], r["favorecido_nome"] = m.group(1), m.group(2).strip()
    m = re.search(r"(PREG[ÃA]O|CONCORR[ÊE]NCIA|DISPENSA|INEXIGIBILIDADE)[^\d]{0,30}?(\d+/\d{4})", c, re.I)
    if m:
        r["licitacao"] = f"{m.group(1).title()} {m.group(2)}"
    return r
