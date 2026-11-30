"""Leitura da proposta da empresa - sem IA (formato livre: busca por rótulos comuns)."""
import re

from .representante import achar_representante
from .texto import limpar, num_br, uma_linha

ROTULO_FIM = r"(?:Fone|Telefone|Tel\.?|E-?mail|Banco|Ag[êe]ncia|Conta|Inscri[çc][ãa]o|CNPJ|Raz[ãa]o)"


def ler_proposta(txt, tabelas=None, razao_social=None):
    bruto = limpar(txt)
    linhas = [l.strip() for l in bruto.split("\n")]
    r = {}

    # Endereço: "Endereço: ..." até o próximo rótulo; senão "estabelecida/sediada na ... CEP"
    m = re.search(r"Endere[çc]o\s*:\s*(.+?)(?=\n\s*" + ROTULO_FIM + r"\b|\n\s*\n)", bruto, re.S | re.I)
    if not m:
        m = re.search(r"(?:estabelecid[ao]|sediad[ao]|com sede)\s+(?:na|no|à|em)\s+(.+?CEP:?\s*[\d.\-]{8,10})", bruto, re.S | re.I)
    end = uma_linha(m.group(1)) if m else None
    if end:
        end = re.sub(r"\s+[–-]\s+", " – ", end)
        end = re.sub(r"\bCEP:\s*", "CEP ", end)
        end = re.sub(r"\bn[ºo°]\s*0+(\d)", r"nº \1", end)
    r["endereco"] = end

    # Representante da empresa: várias formas de achar (ver representante.py)
    rep = achar_representante(bruto, razao_social)
    r["representante"] = rep["nome"] if rep else None
    r["representante_tratamento"] = rep["tratamento"] if rep else None
    r["representante_cpf"] = rep["cpf"] if rep else None
    r["representante_pista"] = rep["pista"] if rep else None

    r["detalhe_itens"] = detalhe_itens(tabelas or [], bruto)
    return r


def detalhe_itens(tabelas, bruto):
    """Quantidade, meses, unitário, mensal e total por item, só quando a conta fecha."""
    out = {}
    for t in tabelas:
        if not t:
            continue
        cab = [re.sub(r"[\s-]+", "", (c or "").upper()) for c in t[0]]
        ci = cab.index("ITEM") if "ITEM" in cab else None
        for row in t[1:]:
            if ci is None or ci >= len(row):
                continue
            it = re.fullmatch(r"\s*(\d+)\s*", row[ci] or "")
            if not it:
                continue
            reg = _conta(row[ci + 1:])
            if reg:
                out[it.group(1)] = reg
    if not out:  # plano B: linha de texto "CATSER QTD MESES R$ unit R$ mensal R$ total"
        for m in re.finditer(r"\b(\d{4,6})\s+(\d+)\s+(\d+)\s+R\$\s*([\d.,]+)\s+R\$\s*([\d.,]+)\s+R\$\s*([\d.,]+)", bruto):
            q, ms, u, men, tot = int(m.group(2)), int(m.group(3)), num_br(m.group(4)), num_br(m.group(5)), num_br(m.group(6))
            if abs(q * u - men) < 0.01 and abs(men * ms - tot) < 0.01:
                out.setdefault(str(len(out) + 1), {"catser": m.group(1), "quantidade": q, "meses": ms,
                                                    "valor_unitario": u, "valor_mensal": men, "valor_total": tot})
    return out


def _conta(celulas):
    """Encontra qtd/meses/valores numa linha de tabela e confere a aritmética."""
    dinheiro = [num_br(c) for c in celulas if re.search(r"R\$\s*[\d.,]+", c or "")]
    inteiros = [int(c) for c in (re.sub(r"\s", "", x or "") for x in celulas) if re.fullmatch(r"\d{1,6}", c)]
    cat = next((i for i in inteiros if 1000 <= i <= 999999), None)
    nums = [i for i in inteiros if i != cat]
    if len(dinheiro) >= 3 and len(nums) >= 2:
        u, men, tot = dinheiro[-3:]
        q, ms = nums[0], nums[1]
        if abs(q * u - men) < 0.01 and abs(men * ms - tot) < 0.01:
            return {"catser": str(cat) if cat else None, "quantidade": q, "meses": ms,
                    "valor_unitario": u, "valor_mensal": men, "valor_total": tot}
    if len(dinheiro) >= 2 and nums:
        u, tot = dinheiro[-2:]
        q = nums[0]
        if abs(q * u - tot) < 0.01:
            return {"catser": str(cat) if cat else None, "quantidade": q, "meses": None,
                    "valor_unitario": u, "valor_mensal": None, "valor_total": tot}
        if len(nums) >= 2 and abs(q * u * nums[1] - tot) < 0.01:
            return {"catser": str(cat) if cat else None, "quantidade": q, "meses": nums[1],
                    "valor_unitario": u, "valor_mensal": round(q * u, 2), "valor_total": tot}
    return None
