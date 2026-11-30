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
import json, sys, datetime
from decimal import Decimal, ROUND_HALF_UP

MESES_PUBLICACAO = 12
BCB = ("IPCA", "INPC", "IGP-M", "IGPM", "IGP-DI", "IPCA-E", "IPC-BRASIL", "IPC-SP")   # o índice do último mês do período sai até o dia 12 do mês seguinte


def mes_ano(s):
    m, a = s.split("/")
    return int(a), int(m)


def soma_meses(a, m, n):
    t = a * 12 + (m - 1) + n
    return t // 12, t % 12 + 1


def periodos_devidos(data_orcamento, data_ref):
    """Aniversários com efeitos até a data de referência: [(ordem, 'MM/AAAA a MM/AAAA', efeitos, indice_publicado_em)]."""
    a0, m0 = mes_ano(data_orcamento)
    out, k = [], 1
    while True:
        ini = soma_meses(a0, m0, 12 * (k - 1))
        fim = soma_meses(a0, m0, 12 * k - 1)
        ef = soma_meses(a0, m0, 12 * k)
        efeitos = datetime.date(ef[0], ef[1], 1)
        if efeitos > data_ref:
            break
        pub = datetime.date(ef[0], ef[1], MESES_PUBLICACAO)
        out.append((k, f"{ini[1]:02d}/{ini[0]} a {fim[1]:02d}/{fim[0]}", efeitos, pub))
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


def _valor_atual(cad):
    """Valor vigente do contrato (já com os reajustes anteriores): campo próprio, último valor do histórico ou soma dos itens."""
    for k in ("valor_atual", "valor_base"):
        if cad.get(k) not in (None, ""):
            return float(cad[k])
    hist = [h for h in (cad.get("historico") or []) if h.get("valor") not in (None, "")]
    if hist:
        return float(hist[-1]["valor"])
    itens = [i for i in (cad.get("itens") or []) if i.get("valor_atual") not in (None, "")]
    return round(sum(float(i["valor_atual"]) for i in itens), 2) if itens else None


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
    pedidos_pct = []
    for ordem, periodo, efeitos, pub in periodos_devidos(cad["data_orcamento"], data_ref):
        r = regs.get(ordem, {})
        sit = r.get("situacao") or "pedido"            # sem registro → devido: entra como "pedido neste aditivo"
        if sit == "ja_aplicado":
            linhas.append({"ordem": ordem, "periodo": periodo, "efeitos": efeitos.strftime("%d/%m/%Y"), "situacao": "já aplicado"})
            continue
        p = pct(r.get("percentual"))
        if p is None:
            avisos.append(f"{ordem}º reajuste ({periodo}): sem percentual – "
                          + ("buscar no Banco Central" if cad.get("indice", "").upper() in BCB
                             else f"{cad.get('indice')} não está no Banco Central: digitar e anexar o print da fonte")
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

    # valores: item a item, 2 casas por reajuste (igual ao motor dos Reajustes); sem itens, sobre o total
    atual = _valor_atual(cad)
    novo = None
    if completo and atual is not None:
        itens = [i for i in (cad.get("itens") or []) if i.get("valor_atual") not in (None, "")]
        if itens and abs(sum(float(i["valor_atual"]) for i in itens) - atual) < 0.05:
            tot = 0.0
            for it in itens:
                v = float(it["valor_atual"])
                for p in pedidos_pct:
                    v = _r2(v * (1 + p))
                tot += v
            novo = round(tot, 2)
        else:
            novo = atual
            for p in pedidos_pct:
                novo = _r2(novo * (1 + p))
            if itens:
                avisos.append("Soma dos itens diferente do valor atual: valor calculado sobre o total – conferir os itens.")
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
    idx = str(cad.get("indice") or "")
    return {
        "origem": "reajustes",                         # o reajuste vem do cadastro da aba Reajustes
        "vinculo_reajuste": cad.get("id") or cad.get("contrato"),
        "indice": cad.get("indice"),
        "fonte_indice": "Calculadora do Cidadão (Banco Central do Brasil)" if idx.upper() in BCB else "FGV / fonte do índice",
        "clausula": cad.get("clausula"),
        "data_orcamento": cad.get("data_orcamento"),
        "data_partida": partida,
        "data_partida_motivo": motivo,
        "ultimo_reajuste": ultimo,
        "base": cad.get("base", "anual"),
        "periodos": linhas,
        "efeitos": pedidos[0]["efeitos"] if pedidos else None,
        "percentual": (f"{(fator - 1) * 100:.6f}".replace(".", ",") + "%") if completo else None,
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
