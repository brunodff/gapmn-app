"""
Gerar Contrato (gapmn.app) – regra de 08/12/2026: item de RESPONSABILIDADE POR DANOS.

Qualquer que seja a redação da minuta/TR, o item em que o CONTRATADO responde pelos danos causados à Administração
ou a terceiros sai SEMPRE com o texto abaixo (pedido do Chefe da SCON; é o texto do art. 120 da Lei nº 14.133/2021
+ a autorização de desconto). Some a expressão "todo e qualquer dano". O número do item e os subitens da minuta
são mantidos; o ponto final ou ponto e vírgula do fim acompanha o item original.

Uso no montar.py (DEPOIS das correções fixas de texto, para "O contratado" ficar exatamente como no modelo):
    from motor import responsabilidade_danos as RD
    texto, mudou = RD.ajustar_item(texto)
    if mudou:
        log_aj.append(("Minuta", RD.MSG_AJUSTE.format(num=RD.numero(texto))))
"""
import re
import unicodedata

TEXTO_PADRAO = ("O contratado será responsável pelos danos causados diretamente à Administração ou a terceiros em "
                "razão da execução do contrato, e não excluirá nem reduzirá essa responsabilidade a fiscalização ou o "
                "acompanhamento pelo CONTRATANTE, que ficará autorizado a descontar dos pagamentos devidos ou da "
                "garantia, caso exigida, o valor correspondente aos danos sofridos")
MSG_AJUSTE = ("Item {num}: responsabilidade por danos substituída pelo texto padrão (danos causados diretamente à "
              "Administração ou a terceiros – art. 120 da Lei nº 14.133/2021), no lugar de \"todo e qualquer dano\".")

_NUM = re.compile(r"^\s*((?:\d+\.)+\d*\.?|\d+\.?)\s+")


def _n(t):
    t = unicodedata.normalize("NFD", str(t or "").lower())
    return re.sub(r"\s+", " ", "".join(c for c in t if unicodedata.category(c) != "Mn"))


def numero(texto):
    m = _NUM.match(texto or "")
    return m.group(1).rstrip(".") if m else ""


def e_item_danos(texto):
    """True se o item trata da responsabilidade do CONTRATADO pelos danos à Administração/CONTRATANTE e a terceiros."""
    t = _n(_NUM.sub("", texto or "", count=1))
    if "dano" not in t or "terceiro" not in t:
        return False
    if not re.search(r"administracao|contratante|uniao", t):
        return False
    # a Administração NÃO responde por danos do contratado (ex.: "A Administração não responderá ...") → não é este item
    if re.search(r"\b(administracao|contratante|uniao)\b[^.;]{0,30}\bnao\s+(respondera|se\s+responsabiliza)", t):
        return False
    sujeito = re.search(r"^((o|a)\s+)?(contratad[oa]|empresa|fornecedor[a]?)\b[^.;]{0,60}\b(sera|e|fica|ficara)\s+"
                        r"(integralmente\s+|exclusivamente\s+|civilmente\s+)?responsave", t)
    verbo = re.search(r"^((o|a)\s+contratad[oa]\s+(devera|deve)\s+)?responsabilizar(-se)?\b", t) or \
        re.search(r"^((o|a)\s+(contratad[oa]|empresa)\s+)?(respondera|responde)\b[^.;]{0,40}\bdano", t)
    return bool(sujeito or verbo)


def ajustar_item(texto):
    """→ (texto ajustado, mudou). Mantém o número do item e a pontuação final (';' ou '.')."""
    if not e_item_danos(texto):
        return texto, False
    m = _NUM.match(texto)
    num = m.group(1) if m else ""
    fim = ";" if texto.rstrip().endswith(";") else "."
    novo = (f"{num} " if num else "") + TEXTO_PADRAO + fim
    return novo, novo != texto
