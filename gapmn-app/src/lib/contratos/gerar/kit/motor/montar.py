"""Montagem do contrato.json a partir dos documentos lidos + formulário + cadastro (sem IA).

Fluxo do site:
  1) ler(...)        -> extraidos.json  (campos para a tela de conferência + minuta já lida)
  2) a SCON confere/corrige os campos na tela
  3) montar(...)     -> contrato.json   (validar_contrato.py + gerar_contrato.py fazem o resto)
"""
import copy
import re

from . import minuta as M
from . import responsabilidade_danos as RD
from .empenho import CAMPOS_DOT, dotacao_do_empenho, ler_empenho
from .homologacao import itens_da_empresa, ler_homologacao
from .minuta import ler_minuta
from .proposta import ler_proposta
from .texto import ler as ler_texto, moeda, tabelas, uma_linha
from .tr import ler_tr

import gerar_contrato as G  # extenso() e o gerador do .docx (mesma pasta kit/)


# ---------------------------------------------------------------- 1) leitura
def ler(tr, minuta, homologacao, proposta, empenho=None, form=None):
    form = form or {}
    t_tr = ler_texto(tr)
    d_tr = ler_tr(t_tr, tabelas(tr))
    d_min = ler_minuta(ler_texto(minuta))
    d_hom = ler_homologacao(ler_texto(homologacao))
    d_pro = ler_proposta(ler_texto(proposta), tabelas(proposta), form.get("empresa"))
    d_ne = ler_empenho(ler_texto(empenho)) if empenho else None
    campos = campos_conferencia(d_tr, d_hom, d_pro, d_ne, form)
    return {"campos": campos, "minuta": d_min, "_lido": {"tr": d_tr, "homologacao": d_hom, "proposta": d_pro, "empenho": d_ne}}


def _itens_form(txt):
    out = []
    for parte in re.split(r"[,;]\s*", str(txt or "").strip()):
        m = re.fullmatch(r"(\d+)\s*-\s*(\d+)", parte.strip())
        if m:
            out += [str(i) for i in range(int(m.group(1)), int(m.group(2)) + 1)]
        elif parte.strip().isdigit():
            out.append(parte.strip())
    return out


def campos_conferencia(tr, hom, pro, ne, form):
    """Tudo o que a tela de conferência mostra (editável). None = não encontrado (sai em amarelo)."""
    itens_inf = _itens_form(form.get("itens_ganhos"))
    sel = itens_da_empresa(hom, form.get("cnpj"), itens_inf)
    itens = []
    for h in sel:
        t = tr["itens_tabela"].get(h["item"], {})
        p = pro["detalhe_itens"].get(h["item"])
        esp_tr = t.get("especificacao")
        reg = {"item": h["item"], "especificacao": (esp_tr.rstrip(" ;,.") + ", conforme Termo de Referência.") if esp_tr else h["descricao"], "catser": t.get("catser") or (p or {}).get("catser"),
               "unidade": t.get("unidade") or h.get("unidade"), "quantidade": h["quantidade"], "meses": None,
               "valor_unitario": h["valor_unitario"], "valor_mensal": None, "valor_total": h["valor_total"],
               "fonte_valores": "homologação"}
        if p and h["valor_total"] is not None and abs(p["valor_total"] - h["valor_total"]) < 0.01:
            reg.update({k: p[k] for k in ("quantidade", "meses", "valor_unitario", "valor_mensal", "valor_total")})
            reg["fonte_valores"] = "proposta (confere com a homologação)"
        itens.append(reg)
    total = round(sum(i["valor_total"] or 0 for i in itens), 2) if itens else None
    meses = {i["meses"] for i in itens if i["meses"]}
    mensal = round(sum(i["valor_mensal"] or 0 for i in itens), 2) if (len(meses) == 1 and all(i["valor_mensal"] for i in itens)) else None
    dot_tr = tr["dotacao"]
    if ne:
        dot = dotacao_do_empenho(ne, dot_tr)
    else:
        dot = {"origem": "tr", **dot_tr, "nota_empenho": None}
    return {
        "licitacao": hom.get("licitacao"),
        "pag_tr": tr.get("pag") or hom.get("processo"),
        "objeto": tr.get("objeto"),
        "natureza": tr.get("natureza"),                       # continuo | escopo | emergencial
        "vigencia_prazo": tr.get("vigencia_prazo"),
        "vigencia_termo_inicial": tr.get("vigencia_termo_inicial"),
        "itens": itens,
        "valor_total": total,
        "valor_mensal": mensal,
        "meses": meses.pop() if len(meses) == 1 else None,
        "garantia_exigida": tr.get("garantia_exigida"),
        "garantia_percentual": tr.get("garantia_percentual"),
        "ref_garantia": tr.get("ref_garantia"),
        "ref_execucao": tr.get("ref_execucao"),
        "ref_subcontratacao": tr.get("ref_subcontratacao"),
        "subcontratacao_admitida": tr.get("subcontratacao_admitida"),
        "ref_pagamento": tr.get("ref_pagamento"),
        "ref_reajuste": tr.get("ref_reajuste"),
        "data_orcamento": tr.get("data_orcamento"),
        "indice": tr.get("indice"),
        "ref_sancoes": tr.get("ref_sancoes"),
        "preposto_item_tr": tr.get("preposto_item"),
        "dotacao": dot,
        "dotacao_tr": dot_tr,
        "nota_empenho": ne,
        "contratada_endereco": pro.get("endereco"),
        "representante_nome": pro.get("representante"),
        "representante_tratamento": pro.get("representante_tratamento"),  # Sr./Sra. só se a proposta indicar; senão a SCON escolhe
        "representante_cpf": pro.get("representante_cpf"),                # informativo (conferência)
        "representante_pista": pro.get("representante_pista"),            # onde o nome foi achado na proposta (informativo)
        "representante_instrumento": None,                    # ex.: "procuração" ou "contrato social" – vazio sai em amarelo
        "valor_homologado": round(sum(h["valor_total"] or 0 for h in sel), 2) if sel else None,
        "adjudicatario_confere": bool(sel),
    }


# ---------------------------------------------------------------- 2) montagem
def _pct_extenso(p):
    p = float(p)
    if p.is_integer():
        return G._inteiro(int(p)) + " por cento"
    inteiro, dec = str(p).split(".")
    return f"{G._inteiro(int(inteiro))} vírgula {G._inteiro(int(dec))} por cento"


def _pct(p):
    return (f"{p:g}".replace(".", ",")) + "%"


def _y(v, nome):
    """valor ou [[nome]] (amarelo)"""
    return v if v not in (None, "") else f"[[{nome}]]"


def montar(extraidos, form, unidade):
    c = extraidos["campos"]
    mn = copy.deepcopy(extraidos["minuta"])
    log_aj, log_inc = [], []
    nat = c.get("natureza") or "escopo"
    blocos = []

    for t in mn.get("duplicadas") or []:
        log_aj.append(("Minuta", f"Cláusula repetida na minuta, usada uma vez só: {t}"))
    feitos = set()       # cláusulas montadas por regra saem UMA vez só (objeto, vigência, preço, reajuste...)
    UNICOS = {"objeto", "vigencia", "preco", "reajuste", "garantia", "dotacao", "extincao"}
    for cl in mn["clausulas"]:
        tipo = M.tipo_clausula(cl["titulo"])
        n = cl["num"]
        if tipo in UNICOS and tipo in feitos:
            if not cl["itens"]:
                log_aj.append(("Minuta", f"Cláusula repetida retirada: {cl['titulo']}"))
                continue
            tipo = "outra"  # título parecido, mas com texto próprio: copia o texto da minuta, sem gerar de novo
        feitos.add(tipo)
        itens = cl["itens"]
        novos = None  # lista [{'nivel', 'texto'}] quando a cláusula é gerada

        if tipo == "objeto":
            obj = (c.get("objeto") or "").strip()
            t11 = obj if obj else "[[copiar aqui o item 1.1 do Termo de Referência]]"
            novos = [{"nivel": 0, "texto": t11, "literal": True}, {"nivel": 0, "texto": "Objeto da contratação:", "tabela": True}]
            vinc = [i for i in itens if re.search(r"Vinculam esta contrata", i["texto"])]
            if vinc:
                base = vinc[0]["num"]
                novos.append({"nivel": 0, "texto": vinc[0]["texto"]})
                for s in [i for i in itens if i["num"].startswith(base + ".")]:
                    t = s["texto"]
                    if " OU " in t or "Edital da Licita" in t:
                        lic = (c.get("licitacao") or "").upper()
                        t = ("O Aviso de Dispensa Eletrônica;" if "DISPENSA" in lic else
                             "A Autorização de Contratação Direta;" if "INEXIGIB" in lic else "O Edital da Licitação;")
                    novos.append({"nivel": 1, "texto": t})
            log_aj.append(("Cláusula 1", "1.1 copiado do item 1.1 do TR (sem a tabela); 1.2 com a tabela dos itens da empresa"))

        elif tipo == "vigencia":
            itens = [i for i in itens if not M.VIG_PRAZO(i["texto"]) and not M.EXT_EMERG(i["texto"])]
            prazo = _y(c.get("vigencia_prazo"), "prazo de vigência")
            termo = c.get("vigencia_termo_inicial")
            termo_txt = _termo_inicial(termo)
            if nat == "continuo":
                itens = M._sem_filhos(itens, M.VIG_AUTOMATICA)
                t1 = (f"O prazo de vigência da contratação é de {prazo} contados {termo_txt}, na forma do art. 105 da Lei nº 14.133, de 2021, "
                      "prorrogável sucessivamente por até 10 (dez) anos, na forma dos arts. 106 e 107 da Lei nº 14.133, de 2021.")
                log_aj.append(("Cláusula 2", "Serviço contínuo: mantidas as condições de prorrogação; retirada a prorrogação automática e as opções de 15 anos/dispensa"))
            elif nat == "emergencial":
                itens = []
                t1 = f"O prazo de vigência da contratação é de {prazo} contados {termo_txt}, improrrogável, na forma do art. 75, VIII, da Lei nº 14.133, de 2021."
                log_aj.append(("Cláusula 2", "Contratação emergencial (art. 75, VIII): vigência improrrogável"))
            else:
                itens = [i for i in itens if M.VIG_AUTOMATICA(i["texto"])]
                t1 = f"O prazo de vigência da contratação é de {prazo} contados {termo_txt}, na forma do art. 105 da Lei nº 14.133, de 2021."
                log_aj.append(("Cláusula 2", "Contrato por escopo: mantida a prorrogação automática; retiradas as condições de serviço contínuo"))
            novos = [{"nivel": 0, "texto": t1}] + _relativos(itens)

        elif tipo == "preco":
            resto = [i for i in itens if not re.search(r"O valor (mensal|total) da contrata", i["texto"], re.I)]
            tot = c.get("valor_total")
            if nat == "continuo" and c.get("valor_mensal") and c.get("meses"):
                men, ms = c["valor_mensal"], int(c["meses"])
                t1 = (f"O valor mensal da contratação é de {moeda(men)} ({G.extenso(men)}), perfazendo o valor total de "
                      f"{moeda(tot)} ({G.extenso(tot)}), para o período de {ms} ({G._inteiro(ms)}) meses.")
            elif tot:
                t1 = f"O valor total da contratação é de {moeda(tot)} ({G.extenso(tot)})."
            else:
                t1 = "O valor total da contratação é de [[R$ valor (por extenso)]]."
            novos = [{"nivel": 0, "texto": t1}] + _relativos(resto)

        elif tipo == "reajuste" and (c.get("ref_reajuste") or c.get("indice") or c.get("data_orcamento")):
            blocos.append({"tipo": "clausula", "texto": f"{n}. {cl['titulo']}"})
            blocos.append({"tipo": "reajuste", "num": int(n), "remissao": c.get("ref_reajuste"),
                           "data_orcamento": c.get("data_orcamento"), "indice": c.get("indice")})
            log_aj.append((f"Cláusula {n}", "Reajuste resumido: remissão ao TR + data do orçamento + índice"))
            continue

        elif tipo == "garantia":
            if c.get("garantia_exigida") and c.get("garantia_percentual"):
                p = c["garantia_percentual"]
                v = round((c.get("valor_total") or 0) * p / 100, 2)
                val = f", correspondente a {moeda(v)} ({G.extenso(v)})" if v else ""
                ref = f", {c['ref_garantia']}" if c.get("ref_garantia") else ""
                t1 = (f"Será exigida a prestação de garantia na presente contratação, de que tratam os arts. 96 e seguintes da Lei nº 14.133, "
                      f"de 2021, no percentual de {_pct(p)} ({_pct_extenso(p)}) do valor total do contrato{val}, conforme regras "
                      f"constantes do Termo de Referência{ref}, anexo a este Contrato.")
            elif c.get("garantia_exigida"):
                t1 = "Será exigida a prestação de garantia na presente contratação, conforme regras constantes do Termo de Referência, [[percentual]]."
            else:
                t1 = "Não haverá exigência de garantia contratual da execução."
            novos = [{"nivel": 0, "texto": t1}]

        elif tipo == "extincao":
            if nat == "continuo":
                itens = M._sem_filhos(itens, lambda t: M.EXT_ESCOPO(t) or M.EXT_EMERG(t))
            elif nat == "emergencial":
                itens = M._sem_filhos(itens, lambda t: M.EXT_ESCOPO(t) or M.EXT_CONTINUO(t))
            else:
                itens = M._sem_filhos(itens, lambda t: M.EXT_CONTINUO(t) or M.EXT_EMERG(t))
            novos = _relativos(itens)
            log_aj.append((f"Cláusula {n}", f"Extinção: mantidas só as opções de contrato {'contínuo' if nat == 'continuo' else nat}"))

        elif tipo == "dotacao":
            intro = next((i for i in itens if re.search(r"correr[ãa]o [àa] conta", i["texto"])), None)
            intro_txt = re.sub(r"(discriminada:).*$", r"\1", intro["texto"]) if intro else (
                "As despesas decorrentes da presente contratação correrão à conta de recursos específicos consignados no "
                "Orçamento Geral da União deste exercício, na dotação abaixo discriminada:")
            blocos.append({"tipo": "clausula", "texto": f"{n}. {cl['titulo']}"})
            blocos.append({"tipo": "dotacao", "introducao": f"{n}.1. {intro_txt}", **(c.get("dotacao") or {"origem": "tr"})})
            resto = [i for i in itens if i is not intro and not i["num"].startswith((intro or {}).get("num", "§") + ".")]
            numerados = M.renumerar(n, [{"nivel": 0, "texto": "(dotação)"}] + _relativos(resto))[1:]
            for it in numerados:
                blocos.append({"tipo": "item", "texto": f"{it['num']}. {_texto_final(it['texto'])}", "nivel": it["nivel"]})
            continue

        else:
            novos = _relativos(itens)

        # remissões ao TR e correções pontuais
        ref = {"execucao": c.get("ref_execucao"), "subcontratacao": c.get("ref_subcontratacao"),
               "pagamento": c.get("ref_pagamento"), "sancoes": c.get("ref_sancoes")}.get(tipo)
        for it in novos:
            t = it["texto"]
            if ref:
                t2 = re.sub(r"Termo de Refer[êe]ncia,\s*anexo", f"Termo de Referência, {ref}, anexo", t)
                if tipo == "subcontratacao" and c.get("subcontratacao_admitida") is False and t2 != t:
                    t2 = t2.rstrip(".") + ", que não admite a subcontratação do objeto contratual."
                if t2 != t:
                    log_aj.append((f"Cláusula {n}", f"Remissão ao TR: {ref}"))
                t = t2
            if tipo == "obrig_contratado" and c.get("preposto_item_tr"):
                t2 = re.sub(r"Manter preposto aceito pela Administra[çc][ãa]o no local da obra ou do servi[çc]o para represent[áa]-lo na execu[çc][ãa]o do contrato",
                            "Manter preposto aceito pela Administração para representá-lo na execução do contrato, dispensada a sua permanência "
                            f"no local da execução, conforme item {c['preposto_item_tr']} do Termo de Referência", t, flags=re.I)
                if t2 != t:
                    log_aj.append((f"Cláusula {n}", f"Preposto sem presença no local (TR {c['preposto_item_tr']})"))
                t = t2
            it["texto"] = t

        blocos.append({"tipo": "clausula", "texto": f"{n}. {cl['titulo']}"})
        for it in M.renumerar(n, novos):
            if it.get("tabela"):
                if any(b["tipo"] == "tabela" for b in blocos):
                    continue  # a tabela do objeto sai uma vez só
                blocos.append({"tipo": "item", "texto": f"{it['num']}. {it['texto']}", "nivel": 0, "manter_com_proximo": True})
                blocos.append(_tabela(c))
            elif it.get("literal"):  # cópia fiel do TR: sem correções automáticas
                blocos.append({"tipo": "item", "texto": f"{it['num']}. {it['texto']}", "nivel": it["nivel"]})
            else:
                linha = f"{it['num']}. {_texto_final(it['texto'])}"
                # responsabilidade por danos (regra de 08/12/2026): texto padrão do art. 120, DEPOIS das correções fixas,
                # para "O contratado" ficar como no modelo
                linha, mudou = RD.ajustar_item(linha)
                if mudou:
                    log_aj.append(("Minuta", RD.MSG_AJUSTE.format(num=RD.numero(linha))))
                blocos.append({"tipo": "item", "texto": linha, "nivel": it["nivel"]})

    # inconsistências entre documentos
    lic_min = mn.get("licitacao_minuta")
    if lic_min and c.get("licitacao"):
        n_min, n_hom = re.search(r"(\d+/\d{4})", lic_min), re.search(r"(\d+/\d{4})", c["licitacao"])
        if n_min and n_hom and n_min.group(1) != n_hom.group(1):
            log_inc.append(f"A minuta traz \"{lic_min}\"; o contrato usa o da homologação: {c['licitacao']}.")
    cm = mn.get("contratante_minuta")
    if cm and unidade.get("nome") and uma_linha(cm).upper() != unidade["nome"].upper():
        log_inc.append(f"A minuta traz como contratante \"{cm}\"; o contrato usa a unidade que assina: {unidade['nome']}.")
        log_aj.append(("Preâmbulo", f"Contratante = unidade que assina ({unidade.get('sigla')}), com o seu Ordenador de Despesas"))
    if not c.get("adjudicatario_confere"):
        log_inc.append("A empresa/CNPJ informada não aparece como adjudicatária dos itens informados no termo de homologação.")

    contrato = {
        "numero": form.get("numero"),
        "pag_tr": c.get("pag_tr"),
        "pag_desmembrado": form.get("pag_desmembrado") if form.get("pag_tipo") == "PAG desmembrado" else None,
        "licitacao": c.get("licitacao"),
        "unidade": unidade,
        "contratada": {"razao_social": form.get("empresa"), "cnpj": form.get("cnpj"), "endereco": c.get("contratada_endereco"),
                       "representante": {"tratamento": c.get("representante_tratamento"),
                                         "nome": c.get("representante_nome"),
                                         "instrumento": c.get("representante_instrumento") or None}},
        "itens": [{k: i.get(k) for k in ("item", "quantidade", "meses", "valor_unitario", "valor_mensal", "valor_total")} for i in c.get("itens", [])],
        "valor_total": c.get("valor_total"),
        "nota_empenho": c.get("nota_empenho"),
        "blocos": blocos,
        "local_data": "MANAUS, DATA CONFORME ASSINATURA DIGITAL.",
        "relatorio": {
            "valor_homologado": c.get("valor_homologado"),
            "extraidos": {"licitacao_homologacao": extraidos.get("_lido", {}).get("homologacao", {}).get("titulo") or c.get("licitacao")},
            "dotacao_tr": c.get("dotacao_tr"),
            "ajustes": [{"onde": o, "o_que": q} for o, q in _unicos(log_aj)],
            "inconsistencias": log_inc,
            "pendencias": [],
        },
    }
    contrato["relatorio"]["pendencias"] = pendencias(contrato)
    return contrato


def _termo_inicial(termo):
    """'da previsão de início após 30/11/2026' -> 'a partir de [[30/11/2026]]' (data a confirmar);
    termo firme ('da assinatura', 'a partir de 01/01/2027') fica como está."""
    if not termo:
        return "a partir de [[data de início]]"
    data = re.search(r"\d{1,2}/\d{1,2}/\d{4}", termo)
    incerto = re.search(r"previs|ap[óo]s|indicar|estimad", termo, re.I)
    if data and incerto:
        return f"a partir de [[{data.group(0)}]]"
    if incerto:
        return f"[[{termo}]]"
    if data and not re.match(r"\s*(a partir|da|do|de)\b", termo, re.I):
        return f"a partir de {termo}"
    return termo


def _relativos(itens):
    """Converte itens da minuta (com número original) para níveis relativos à cláusula."""
    return [{"nivel": i["num"].count(".") - 1, "texto": i["texto"]} for i in itens]


def _texto_final(t):
    return M.correcoes(M.placeholders(t))


def _tabela(c):
    itens = c.get("itens") or []
    com_meses = any(i.get("meses") for i in itens)
    if com_meses:
        col = ["ITEM", "ESPECIFICAÇÃO", "CATSER", "UNIDADE DE MEDIDA", "QTD", "MESES", "VALOR UNITÁRIO", "VALOR MENSAL", "VALOR TOTAL"]
    else:
        col = ["ITEM", "ESPECIFICAÇÃO", "CATSER", "UNIDADE DE MEDIDA", "QTD", "VALOR UNITÁRIO", "VALOR TOTAL"]
    linhas = []
    for i in itens:
        q = i.get("quantidade")
        q = (str(int(q)) if q is not None and float(q).is_integer() else str(q).replace(".", ",")) if q is not None else "[[qtd]]"
        lin = [i["item"], i.get("especificacao") or "[[especificação]]", i.get("catser") or "[[CATSER]]",
               i.get("unidade") or "[[unidade]]", q]
        if com_meses:
            lin.append(str(i.get("meses") or "[[meses]]"))
        lin.append(moeda(i["valor_unitario"]) if i.get("valor_unitario") is not None else "[[valor]]")
        if com_meses:
            lin.append(moeda(i["valor_mensal"]) if i.get("valor_mensal") else "[[valor mensal]]")
        lin.append(f"**{moeda(i['valor_total'])}**" if i.get("valor_total") is not None else "[[total]]")
        linhas.append(lin)
    if len(itens) > 1 and c.get("valor_total"):
        linhas.append(["", "**VALOR TOTAL**"] + [""] * (len(col) - 3) + [f"**{moeda(c['valor_total'])}**"])
    if not itens:
        linhas.append(["[[item]]", "[[especificação]]"] + ["[[ ]]"] * (len(col) - 2))
    return {"tipo": "tabela", "colunas": col, "linhas": linhas}


def _unicos(pares):
    vistos, out = set(), []
    for p in pares:
        if p not in vistos:
            vistos.add(p)
            out.append(p)
    return out


def pendencias(contrato):
    """Lista o que ficou em [[ ]] (amarelo) e onde."""
    out = []
    atual = "Início"
    for b in contrato["blocos"]:
        if b["tipo"] == "clausula":
            atual = b["texto"].split("–")[0].strip()
        txts = [b.get("texto", "")] + [x for l in b.get("linhas", []) for x in l] + [str(b.get(k) or "") for k in ("data_orcamento", "indice", "remissao")]
        for t in txts:
            for m in re.findall(r"\[\[([^\]]+)\]\]", t):
                if re.fullmatch(r"\d{1,2}/\d{1,2}/\d{4}", m.strip()):
                    m = f"data de início da vigência a confirmar ({m.strip()})"
                out.append({"onde": atual, "o_que": m})
        if b["tipo"] == "dotacao":
            nomes = {"gestao_unidade": "Gestão/Unidade", "fonte": "Fonte", "programa_trabalho": "Programa de Trabalho (PTRES)",
                     "natureza_despesa": "Elemento/Natureza de Despesa", "plano_interno": "Plano Interno", "nota_empenho": "nº da Nota de Empenho"}
            if "campos_doc" in b:
                faltam = [k for k in CAMPOS_DOT if k not in b["campos_doc"]]
                for k in faltam:
                    if k == "nota_empenho":
                        out.append({"onde": atual, "o_que": "nº da Nota de Empenho: não consta na solicitação de empenho – preencher à mão"})
                    else:
                        out.append({"onde": atual, "o_que": f"{nomes[k]}: não consta no documento de empenho – conferir (sai em amarelo)"})
            elif b.get("origem") not in ("nota_empenho", "conferida"):
                out.append({"onde": atual, "o_que": "dotação toda em amarelo (sem solicitação/nota de empenho): conferir e completar"})
        if b["tipo"] == "reajuste":
            for k, nome in (("data_orcamento", "data do orçamento"), ("indice", "índice de reajuste")):
                if not b.get(k):
                    out.append({"onde": atual, "o_que": nome})
    if not contrato.get("numero") or "[[" in str(contrato.get("numero")):
        out.insert(0, {"onde": "Cabeçalho/ementa", "o_que": "nº do contrato"})
    rep = contrato["contratada"]["representante"]
    if not rep.get("nome") or "[[" in str(rep.get("nome")):
        out.append({"onde": "Preâmbulo/assinaturas", "o_que": "representante da empresa"})
    if not rep.get("tratamento"):
        out.append({"onde": "Preâmbulo", "o_que": "tratamento do representante (Sr./Sra.)"})
    if not rep.get("instrumento"):
        out.append({"onde": "Preâmbulo", "o_que": "instrumento de representação (procuração/atos constitutivos) – conferir no SICAF"})
    vistos, uni = set(), []
    for p in out:
        k = (p["onde"], p["o_que"])
        if k not in vistos:
            vistos.add(k)
            uni.append(p)
    return uni
