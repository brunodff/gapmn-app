#!/usr/bin/env python3
"""
Automação-Aditivos – SCON/GAP-MN
Referência da LIGAÇÃO entre a aba REAJUSTES e o campo "Reajuste" da aba TERMOS ADITIVOS (pedido de 27/11/2026).

Ideia: o reajuste do aditivo NÃO tem campos próprios. Ele é o MESMO cadastro de reajuste do contrato (aba Reajustes):
índice, cláusula, data do orçamento, base, itens, percentuais buscados no Banco Central, prints. Este script mostra a
regra de escolha dos reajustes que entram no aditivo e monta o bloco `aditivo.reajuste` que alimenta os documentos.

Uso:  python3 reajuste_vinculo.py cadastro_reajuste.json [data_referencia dd/mm/aaaa]
      data_referencia = início do novo período da prorrogação (ou a data de hoje, se o aditivo não prorrogar)

cadastro_reajuste.json (o que a aba Reajustes já guarda):
  {"contrato": "020/GAPMN/2022", "indice": "IST", "data_orcamento": "08/2022", "base": "anual",
   "valor_base": 85856.03,
   "reajustes": [{"ordem": 1, "percentual": null, "situacao": "ja_aplicado"},
                 {"ordem": 4, "percentual": "3,512345%", "situacao": "pedido", "print": "ist_4.png"}]}
"""
import json, sys, datetime, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import periodo_indice as PI
from decimal import Decimal, ROUND_HALF_UP

MESES_PUBLICACAO = 12
BCB = ("IPCA", "INPC", "IGP-M", "IGPM", "IGP-DI", "IPCA-E", "IPC-BRASIL", "IPC-SP")   # o índice do último mês do período sai até o dia 12 do mês seguinte


def mes_ano(s):
    m, a = s.split("/")
    return int(a), int(m)


def soma_meses(a, m, n):
    t = a * 12 + (m - 1) + n
    return t // 12, t % 12 + 1


def periodos_devidos(data_orcamento, data_ref, indice="IPCA"):
    """Aniversários com efeitos até a data de referência: [(ordem, 'MM/AAAA a MM/AAAA', efeitos, indice_publicado_em)].
    A janela de 12 meses segue periodo_indice.py: INCC (FGV) = mês seguinte ao orçamento até o mesmo mês um ano
    depois (12/2023 → 01/2024 a 12/2024); Calculadora do Cidadão = mês do orçamento até o mês anterior ao aniversário."""
    out, k = [], 1
    while True:
        p = PI.periodo(indice, data_orcamento, k)
        efeitos = datetime.datetime.strptime(p["efeitos"], "%d/%m/%Y").date()
        if efeitos > data_ref:
            break
        if p["regra"] == "FGV_MESMO_MES":       # INCC-M sai no fim do próprio mês; INCC-DI no início do seguinte
            fm, fa = (int(x) for x in p["fim"].split("/"))
            pub = datetime.date(fa, fm, 28) if "DI" not in str(indice).upper() else \
                datetime.date(fa + (fm == 12), fm % 12 + 1, 10)
        else:
            pub = datetime.date(efeitos.year, efeitos.month, MESES_PUBLICACAO)
        out.append((k, p["periodo"], efeitos, pub))
        k += 1
    return out


def pct(x):
    """'4,724910%' | '4.72491' | 4.72491 → 0.0472491"""
    if x in (None, ""):
        return None
    t = str(x).replace("%", "").strip()
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    return float(t) / 100


def _r2(x):
    return float(Decimal(str(x)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _num(x):
    if x in (None, ""):
        return None
    if isinstance(x, (int, float)):
        return float(x)
    t = str(x).replace("R$", "").strip()
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    return float(t)


def _brl(v):
    return "R$ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _valor_documentado(cad):
    """Valor vigente informado (campo próprio ou último valor do histórico de documentos)."""
    if _num(cad.get("valor_atual")) is not None:
        return _num(cad["valor_atual"])
    hist = [h for h in (cad.get("historico") or []) if _num(h.get("valor")) is not None]
    return _num(hist[-1]["valor"]) if hist else None


def itens_iniciais(cad):
    """Itens da seção 4 = valores do CONTRATO INICIAL (sem reajustes nem aditivos).
    Chaves: valor_anual (antes 'valor_base'; 'valor_atual' antigo é aceito com aviso), unitario_mensal (opcional),
    qtd_inicial e qtd (quantidade vigente, se houve acréscimo/supressão)."""
    out, antigos = [], False
    for it in cad.get("itens") or []:
        v = _num(it.get("valor_anual"))
        if v is None:
            v = _num(it.get("valor_base"))
        if v is None and _num(it.get("valor_atual")) is not None:
            v, antigos = _num(it["valor_atual"]), True
        if v is None:
            continue
        qi, q = _num(it.get("qtd_inicial")), _num(it.get("qtd"))
        out.append({"item": it.get("item"), "valor_inicial": v,
                    "fator_qtd": (q / qi) if (qi and q is not None and q != qi) else 1.0})
    return out, antigos


def _valor_atual(cad):
    """Compatibilidade (rev10): valor vigente documentado ou, sem ele, soma dos itens."""
    v = _valor_documentado(cad)
    if v is not None:
        return v
    its, _ = itens_iniciais(cad)
    return round(sum(i["valor_inicial"] for i in its), 2) if its else None


def _ultimo_aplicado(cad, linhas):
    """Último reajuste já aplicado: ordem, período, efeitos e o documento/assinatura (do registro ou do histórico)."""
    aplicados = [l for l in linhas if l["situacao"] == "já aplicado"]
    if not aplicados:
        return None
    u = dict(aplicados[-1])
    reg = {int(r["ordem"]): r for r in cad.get("reajustes") or []}.get(u["ordem"], {})
    u["documento"] = reg.get("documento")
    u["assinatura"] = reg.get("assinatura")
    if not u["documento"]:
        docs = [h for h in (cad.get("historico") or []) if "apostil" in str(h.get("documento", "")).lower()
                or "reajuste" in str(h.get("documento", "")).lower()]
        if docs:
            u["documento"] = docs[-1].get("documento"); u["assinatura"] = docs[-1].get("assinatura")
    return u


def bloco_aditivo(cad, data_ref):
    """Monta aditivo.reajuste a partir do cadastro do Reajustes (fonte única) – é o que a seção 1 mostra preenchido.

    Data de partida: data do orçamento (1º reajuste) ou os EFEITOS FINANCEIROS do último reajuste aplicado
    (reajustes seguintes) – o interregno de um ano conta dos efeitos do último reajuste, não da assinatura do
    apostilamento. A assinatura é mostrada só como informação."""
    hoje = datetime.date.today()
    regs = {int(r["ordem"]): r for r in cad.get("reajustes") or []}
    linhas, avisos = [], []
    aplic_pct, pedidos_pct = [], []
    idx = str(cad.get("indice") or "")
    for ordem, periodo, efeitos, pub in periodos_devidos(cad["data_orcamento"], data_ref, idx):
        r = regs.get(ordem, {})
        sit = r.get("situacao") or "pedido"            # sem registro → devido: entra como "pedido neste aditivo"
        p = pct(r.get("percentual"))
        if sit == "ja_aplicado":
            aplic_pct.append(p)
            linhas.append({"ordem": ordem, "periodo": periodo, "efeitos": efeitos.strftime("%d/%m/%Y"),
                           "percentual": r.get("percentual"), "situacao": "já aplicado"})
            continue
        if p is None:
            onde = ("buscar no Banco Central" if idx.upper() in BCB else
                    f"buscar na FGV (linha {PI.periodo(idx, cad['data_orcamento'], ordem).get('linha_fgv')})"
                    if PI.regra(idx) == "FGV_MESMO_MES" else
                    f"{idx} não está no Banco Central: digitar e anexar o print da fonte")
            avisos.append(f"{ordem}º reajuste ({periodo}): sem percentual – {onde}"
                          + (f" (índice publicado a partir de {pub:%d/%m/%Y})" if pub > hoje else ""))
        pedidos_pct.append(p)
        if not r.get("print"):
            avisos.append(f"{ordem}º reajuste: falta o print da consulta do índice (fica guardado no cadastro do Reajustes).")
        linhas.append({"ordem": ordem, "periodo": periodo, "efeitos": efeitos.strftime("%d/%m/%Y"),
                       "percentual": r.get("percentual"), "situacao": "pedido neste aditivo", "print": r.get("print")})
    pedidos = [l for l in linhas if l["situacao"] == "pedido neste aditivo"]
    if not pedidos:
        avisos.append("Nenhum reajuste devido até a data de referência: confira a data do orçamento e os já aplicados.")
    completo = bool(pedidos) and all(x is not None for x in pedidos_pct)

    # Valores. Seção 4 (itens) = valores do CONTRATO INICIAL. Item a item, 2 casas por reajuste, aplicando em
    # sequência os já aplicados (→ valor atual) e depois os pedidos (→ valor que passará a ser).
    its, antigos = itens_iniciais(cad)
    soma_ini = round(sum(i["valor_inicial"] for i in its), 2) if its else None
    v_inicial = _num(cad.get("valor_inicial"))
    documentado = _valor_documentado(cad)
    if antigos:
        avisos.append("Itens gravados como 'valor atual' (padrão antigo): a seção 4 deve ter os valores do CONTRATO "
                      "INICIAL – conferir.")
    if soma_ini is not None and v_inicial is not None and abs(soma_ini - v_inicial) >= 0.05:
        avisos.append(f"Soma dos itens ({_brl(soma_ini)}) diferente do valor inicial do contrato ({_brl(v_inicial)}): "
                      "os itens precisam ser os do contrato inicial, sem reajustes nem aditivos.")

    def aplica(v, lista):
        for x in lista:
            v = _r2(v * (1 + x))
        return v

    atual = novo = None
    if its and all(x is not None for x in aplic_pct):
        atual = round(sum(aplica(_r2(i["valor_inicial"] * i["fator_qtd"]), aplic_pct) for i in its), 2)
        if completo:
            novo = round(sum(aplica(aplica(_r2(i["valor_inicial"] * i["fator_qtd"]), aplic_pct), pedidos_pct)
                             for i in its), 2)
        if documentado is not None and abs(atual - documentado) >= 0.05:
            avisos.append(f"Valor atual calculado dos itens iniciais ({_brl(atual)}) ≠ valor do último documento "
                          f"({_brl(documentado)}): conferir itens, percentuais já aplicados e acréscimos/supressões.")
    else:
        if its:
            faltam = [l["ordem"] for l in linhas if l["situacao"] == "já aplicado" and pct(l.get("percentual")) is None]
            avisos.append(f"Falta o percentual do(s) reajuste(s) já aplicado(s) {faltam}: sem ele não dá para partir "
                          "dos valores iniciais – cálculo feito sobre o valor do último documento.")
        atual = documentado if documentado is not None else soma_ini
        if completo and atual is not None:
            novo = aplica(atual, pedidos_pct)
    fator = 1.0
    for p in pedidos_pct if completo else []:
        fator *= 1 + p
    ultimo = _ultimo_aplicado(cad, linhas)
    if ultimo:
        a, m = ultimo["efeitos"][6:], ultimo["efeitos"][3:5]
        partida = f"{m}/{a}"
        motivo = (f"efeitos financeiros do {ultimo['ordem']}º reajuste ({ultimo['efeitos']})"
                  + (f", aplicado pelo {ultimo['documento']}" if ultimo.get("documento") else "")
                  + (f" assinado em {ultimo['assinatura']}" if ultimo.get("assinatura") else ""))
    else:
        partida, motivo = cad["data_orcamento"], "data do orçamento (primeiro reajuste do contrato)"
    return {
        "origem": "reajustes",                         # o reajuste vem do cadastro da aba Reajustes
        "vinculo_reajuste": cad.get("id") or cad.get("contrato"),
        "indice": cad.get("indice"),
        "fonte_indice": ("Calculadora do Cidadão (Banco Central do Brasil)" if idx.upper() in BCB else
                         "FGV – acumulado em 12 meses" if PI.regra(idx) == "FGV_MESMO_MES" else "fonte do índice"),
        "clausula": cad.get("clausula"),
        "data_orcamento": cad.get("data_orcamento"),
        "data_partida": partida,
        "data_partida_motivo": motivo,
        "ultimo_reajuste": ultimo,
        "base": cad.get("base", "anual"),
        "periodos": linhas,
        "efeitos": pedidos[0]["efeitos"] if pedidos else None,
        "percentual": (f"{(fator - 1) * 100:.6f}".replace(".", ",") + "%") if completo else None,
        "valor_inicial": v_inicial if v_inicial is not None else soma_ini,
        "valor_atual": atual,
        "valor_reajustado": novo,                      # "passará a ser"
        "valor": round(novo - atual, 2) if (novo is not None and atual is not None) else None,
        "prints": [l["print"] for l in pedidos if l.get("print")],
    }, avisos


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    cad = json.load(open(sys.argv[1], encoding="utf-8"))
    ref = datetime.datetime.strptime(sys.argv[2], "%d/%m/%Y").date() if len(sys.argv) > 2 else datetime.date.today()
    bloco, avisos = bloco_aditivo(cad, ref)
    print(json.dumps(bloco, ensure_ascii=False, indent=2))
    for a in avisos:
        print("⚠️", a)
