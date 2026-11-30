#!/usr/bin/env python3
"""
Automação-Aditivos – SCON/GAP-MN · Filtros prontos da tela inicial de Termos Aditivos (pedido de 30/11/2026)

A busca por número/objeto/empresa/OM continua. Acima dela ficam botões de filtro; ao clicar, aparecem TODOS os
contratos ligados àquele filtro (vigentes, do que vence primeiro para o que vence depois). Um contrato pode estar em
mais de um filtro (ex.: Despesa + Serviço continuado sem DEMO + Manutenção predial).

Filtros:
  despesa            Contratos de despesa
  receita            Contratos de receita
  credenciamento     Credenciamentos
  continuado_sem     Serviço continuado SEM dedicação exclusiva de mão de obra
  continuado_com     Serviço continuado COM dedicação exclusiva de mão de obra
  manutencao_predial Manutenção predial

Regras (a informação confirmada pelo fiscal/SCON vence a automática):
  1. tipo do contrato (prefixo do número "DESPESA/RECEITA/CRED/CREDENCIAMENTO" ou campo tipo) → despesa/receita/credenciamento
  2. dedicação exclusiva: caixa "Dedicação exclusiva de mão de obra" (Reajustes, seção 1) ou "Natureza do objeto"
     (Termos Aditivos, seção 2) → definitivo. Sem isso, palavras fortes do objeto → sugestão "(automático)".
  3. serviço continuado: natureza "continuado/contínuo" → definitivo; "escopo" → fora. Sem isso: despesa de serviço
     (categoria Serviços/Serviços de Engenharia no Contratos.gov.br) ou objeto com palavras de serviço contínuo.
  4. manutenção predial: palavras do objeto (manutenção predial, das instalações/edificações/imóveis…).

Uso: python3 filtros_contratos.py contratos.json      (lista de cadastros; imprime a contagem por filtro e as razões)
"""
import json, re, sys, unicodedata

FILTROS = [
    ("despesa", "Contratos de despesa"),
    ("receita", "Contratos de receita"),
    ("credenciamento", "Credenciamentos"),
    ("continuado_sem", "Serviço continuado sem dedicação exclusiva de mão de obra"),
    ("continuado_com", "Serviço continuado com dedicação exclusiva de mão de obra"),
    ("manutencao_predial", "Manutenção predial"),
]


def norm(t):
    t = unicodedata.normalize("NFD", str(t or "").lower())
    return re.sub(r"\s+", " ", "".join(c for c in t if unicodedata.category(c) != "Mn"))


DEMO = [r"dedicacao exclusiva", r"postos? de trabalho", r"terceirizacao de mao de obra",
        r"vigilancia (armada|desarmada|patrimonial|ostensiva)", r"(limpeza|asseio) e conservacao",
        r"conservacao e limpeza", r"copeiragem", r"recepcionista", r"brigad(a|ista)s? de (incendio|emergencia)",
        r"apoio administrativo", r"servicos? de portaria"]
CONTINUO = [r"continu(ad|o)", r"manutencao (preventiva|corretiva|predial)", r"prestacao de servicos? de",
            r"gerenciamento", r"locacao", r"fornecimento (mensal|continuo)", r"telefonia|telecomunicac|link de dados|internet",
            r"vigilancia|limpeza|conservacao|copeiragem|recepcao|portaria"]
PREDIAL = [r"manutencao predial", r"conservacao predial",
           r"manutencao (preventiva|corretiva|preventiva e corretiva)( e corretiva)? (predial|das? instalac\w* predia\w*|"
           r"das? edificac\w*|de edificac\w*|dos? imove\w*|de imove\w*|de bens imove\w*|das? instalac\w* fisicas)",
           r"sistemas? predia\w*", r"servicos? comuns? de engenharia.{0,60}(predial|edificac)"]
SERVICOS = ("servicos", "servicos de engenharia", "servico", "servicos comuns", "servicos comuns de engenharia")


def tipo(cad):
    t = norm(cad.get("tipo") or "")
    n = norm(cad.get("numero") or cad.get("id") or "")
    if t.startswith("cred") or n.startswith("cred"):
        return "credenciamento"
    if t.startswith("receita") or n.startswith("receita"):
        return "receita"
    if t.startswith("despesa") or n.startswith("despesa"):
        return "despesa"
    return None


def classificar(cad):
    """→ {filtro: razão}. Razões terminadas em '(automático)' vêm das palavras do objeto (conferir)."""
    out = {}
    tp = tipo(cad)
    if tp:
        out[tp] = "tipo do contrato"
    obj = norm(cad.get("objeto"))
    nat = norm(cad.get("natureza_objeto") or (cad.get("parecer_tecnico") or {}).get("natureza") or "")
    cat = norm(cad.get("categoria"))

    # dedicação exclusiva
    demo, demo_raz = None, None
    if cad.get("dedicacao_exclusiva") is True or "com dedica" in nat:
        demo, demo_raz = True, "dedicação exclusiva confirmada no cadastro"
    elif cad.get("dedicacao_exclusiva") is False or "sem dedica" in nat:
        demo, demo_raz = False, "sem dedicação exclusiva confirmado no cadastro"
    elif any(re.search(p, obj) for p in DEMO):
        demo, demo_raz = True, "palavras do objeto (automático)"

    # serviço continuado (só despesa)
    cont, cont_raz = None, None
    if tp == "despesa":
        if "escopo" in nat:
            cont = False
        elif "continu" in nat:
            cont, cont_raz = True, "natureza do objeto confirmada"
        elif demo:
            cont, cont_raz = True, demo_raz
        elif cat in SERVICOS or any(re.search(p, obj) for p in CONTINUO):
            cont, cont_raz = True, "categoria/objeto de serviço (automático)"
    if cont:
        if demo:
            out["continuado_com"] = demo_raz
        else:
            out["continuado_sem"] = cont_raz if demo is None else demo_raz

    if tp == "despesa" and any(re.search(p, obj) for p in PREDIAL):
        out["manutencao_predial"] = "palavras do objeto (automático)"
    return out


def contagem(cads):
    tot = {k: 0 for k, _ in FILTROS}
    for c in cads:
        for k in classificar(c):
            tot[k] += 1
    return tot


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    cads = json.load(open(sys.argv[1], encoding="utf-8"))
    for c in cads:
        print(f"{c.get('numero', '')[:38]:38} {c.get('objeto', '')[:58]:58} → " +
              "; ".join(f"{k} [{r}]" for k, r in classificar(c).items()))
    print()
    nomes = dict(FILTROS)
    for k, n in contagem(cads).items():
        print(f"  {nomes[k]:62} {n}")
