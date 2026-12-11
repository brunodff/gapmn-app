# -*- coding: utf-8 -*-
"""
gerar_encerramento.py – Automação-Encerramento (SCON/GAP-MN) – PROTÓTIPO rev2

Uso:
    python3 gerar_encerramento.py dados.json saida/

Igual à Automação-Aditivos: uma pergunta por condição (bloco "condicoes" do dados.json) e cada resposta liga ou
desliga itens da Lista de Verificação e os documentos gerados. Os arquivos saem numerados pelo item da Lista
("00 - Lista…", "03 - Demonstrativo…", …) e tudo vai para um .zip.

Condições:
    executado_nao_pago   → Relação de serviços executados e não pagos  |  Declaração de inexistência de pendência
    demo                 → Lista de Verificação de comprovação trabalhista (checklist da empresa) + ofício de comprovação
      verbas_comprovadas → (sim) libera garantia/conta  |  (não) retém e gera o ofício de comprovação
      conta_vinculada    → checklist de liberação do saldo + ofício ao banco (só depois de comprovado)
    garantia             → (liberável) autorização do OD + ofício à contratada + ofício ao emitente  |  (pendente) retenção

Assinaturas: só cargos; o Gestor do Contrato assina como fiscal (não existe linha separada de "Fiscal do Contrato").

Regras e fundamentos: references/fundamentos-encerramento.md.
"""
import os
import sys
import zipfile
from datetime import date

import docs_comuns as dc
from scon_comum import (assinaturas, brl, cabecalho_om, cabecalho_paginado, cargo_aci, cargo_od, carregar, clausula,
                        data_assinatura, eh_14133, fdata, fmt_brl, g, lei_nome, marcador, nome_contrato,
                        novo_documento, par, pdata, salvar, tabela, tabela_rotulo_valor, titulo)

HOJE = date.today()


# ============================================================================ cálculos, condições e alertas

def calcular(d):
    c = {}
    v = d.get("valores", {})
    linhas = []
    tot = {"empenhado": 0.0, "liquidado": 0.0, "pago": 0.0, "a_liquidar": 0.0, "exec_np": 0.0, "anular": 0.0}
    for e in d.get("empenhos", []):
        empenhado, liquidado, pago = float(e.get("empenhado", 0)), float(e.get("liquidado", 0)), float(e.get("pago", 0))
        a_liq = round(empenhado - liquidado, 2)
        exec_np = float(e.get("executado_nao_pago", 0))
        anular = round(max(0.0, a_liq - exec_np), 2)
        linhas.append({**e, "a_liquidar": a_liq, "anular": anular})
        for k, val in (("empenhado", empenhado), ("liquidado", liquidado), ("pago", pago), ("a_liquidar", a_liq),
                       ("exec_np", exec_np), ("anular", anular)):
            tot[k] = round(tot[k] + val, 2)
    c["empenhos"], c["tot"] = linhas, tot
    global_ = v.get("global_atualizado") or v.get("inicial")
    executado, pago = v.get("executado"), v.get("pago")
    c["global"], c["executado"], c["pago"] = global_, executado, pago
    total_contr = v.get("total_contratado") or global_
    c["total_contratado"] = total_contr
    c["saldo_nao_executado"] = (round(max(0.0, (total_contr or 0) - (executado or 0)), 2)
                                if total_contr is not None and executado is not None else None)

    enc = d.get("encerramento", {})
    c["motivo"] = enc.get("motivo", "termino_vigencia")
    c["data_enc"] = pdata(enc.get("data")) or pdata(g(d, "vigencia.fim"))
    c["vig_ini"], c["vig_fim"] = pdata(g(d, "vigencia.inicio")), pdata(g(d, "vigencia.fim"))
    d["_data_fim_execucao"] = fdata(c["data_enc"])
    c["evento_txt"] = ("do término da vigência" if c["motivo"] == "termino_vigencia" else "da conclusão do objeto")
    c["data_fim_txt"] = f"{c['evento_txt']} em {fdata(c['data_enc'])}"

    # ---- condições (uma pergunta por condição, como no aditivo)
    cond = dc.condicoes(d, executado, pago, tot["exec_np"])
    c["cond"] = cond
    c["pendente_pagamento"] = cond["valor_np"] if cond["exec_np"] else 0.0
    c["pend_multa"] = bool(g(d, "pendencias.paai")) or bool(g(d, "pendencias.multas"))
    if not cond["garantia"]:
        c["gar"] = "nao_exigida"
    else:
        situ = g(d, "garantia.situacao")
        c["gar"] = situ if situ in ("liberar", "reter") else ("liberar" if (not c["pend_multa"] and cond["verbas_ok"]) else "reter")
    c["conta_liberar"] = cond["conta"] and cond["verbas_ok"]

    al = list(cond["alertas"])
    if not v.get("total_contratado") and executado and global_ and executado > global_:
        al.append(("🟡", "Total executado maior que o valor do período: informe 'valores.total_contratado' (soma de todos "
                         "os períodos) para calcular o saldo não executado."))
    if c["motivo"] == "termino_vigencia" and c["vig_fim"] and c["vig_fim"] >= HOJE:
        al.append(("🔴", f"A vigência termina em {fdata(c['vig_fim'])} e ainda não terminou. Encerramento só depois do "
                         "término; extinção antes disso é rescisão (aba/skill de Rescisão)."))
    if c["motivo"] == "conclusao_objeto" and c["vig_fim"] and c["data_enc"] and c["data_enc"] < c["vig_fim"]:
        al.append(("🟡", "Objeto concluído antes do fim da vigência (escopo – art. 111 da Lei 14.133; ON AGU 92/2025): no "
                         "Contratos.gov.br a data anterior à Vig. Fim é recusada – seguir a regra do Relatório Final."))
    if cond["exec_np"]:
        al.append(("🟡", f"Há R$ {fmt_brl(cond['valor_np'])} executados e não pagos: manter o saldo na NE (restos a pagar, se "
                         "virar o exercício) e lançar o Relatório Final só depois do último pagamento."))
    if tot["anular"] > 0:
        al.append(("🟡", f"Saldo de empenho a anular: R$ {fmt_brl(tot['anular'])}."))
    if c["saldo_nao_executado"]:
        al.append(("🟡", f"Saldo contratual não executado de R$ {fmt_brl(c['saldo_nao_executado'])}: conferir no Tesouro "
                         "Gerencial e baixar na conta 8.1.2.3.1.02.01 (RC, situação LDV015)."))
    if cond["demo"] and not cond["verbas_ok"]:
        al.append(("🔴", "DEMO sem comprovação das verbas rescisórias/realocação: garantia"
                         + (" e saldo da conta vinculada retidos" if cond["conta"] else " retida")
                         + " (IN 5/2017, arts. 64–65). Gerados o ofício e a lista de comprovação; quando a empresa comprovar, "
                           "marque 'verbas_comprovadas' e gere de novo para sair a liberação."))
    if cond["garantia"] and g(d, "garantia.situacao") == "liberar" and (c["pend_multa"] or not cond["verbas_ok"]):
        al.append(("🔴", "Garantia marcada para liberar com multa/PAAI ou verbas rescisórias pendentes: mantenha retida."))
    if c["pend_multa"]:
        al.append(("🟡", "Multa ou PAAI pendente: garantia retida até a conclusão (art. 156, § 8º, da Lei 14.133 / art. 87, "
                         "§ 1º, da Lei 8.666)."))
    for p in g(d, "pendencias.pedidos_reequilibrio", []) or []:
        al.append(("🟡", f"Pedido pendente feito na vigência ({p}): contrato extinto não admite apostila nem aditivo – "
                         "Termo de Reconhecimento de Dívida / termo indenizatório (art. 131; Parecer nº 00040/2026/CONUNI/CGU/AGU)."))
    if g(d, "execucao.objeto_integral") is False:
        al.append(("🟡", "Objeto não entregue integralmente: explicar no Termo (cláusula 2) e no Relatório Final (2.1 = Não)."))
    c["alertas"] = al
    return c


# ============================================================================ Lista de Verificação (itens condicionais)

def montar_itens(d, c):
    """
    Cada item: (chave, texto, fundamento, gerador ou None, nome do arquivo).
    Itens que não se aplicam saem da lista e a numeração é refeita sem buracos (igual ao aditivo).
    """
    l14 = eh_14133(d)
    cond = c["cond"]
    gar = c["gar"]
    mod = (g(d, "garantia.modalidade") or "").lower()
    natureza = d.get("natureza") or ""
    continuo = natureza.startswith("servico_continuo") or natureza in ("tic", "fornecimento_continuo")
    it = []

    def add(chave, texto, base, gerador=None, arquivo=None):
        it.append((chave, texto, base, gerador, arquivo))

    add("recebimento", "Termo de Recebimento Definitivo do objeto ou ateste da última nota fiscal/medição",
        "Lei 14.133, art. 140, I, “b”; Decreto 13.031/2026, art. 10" if l14 else "Lei 8.666, art. 73")
    add("relatorio_execucao", "Relatório do gestor do contrato sobre a execução (cumprimento do objeto, ocorrências, penalidades)",
        "Decreto 11.246/2022, art. 21" if l14 else "IN SEGES/MP 5/2017, arts. 47 e 70")
    add("demonstrativo", "Demonstrativo Financeiro de Encerramento (empenhos, executado, pago, saldos a anular)",
        "Manual I, item 4.2.34", lambda p, n: demonstrativo(d, c, p, n), "Demonstrativo Financeiro de Encerramento")
    # ---- condição: executado e não pago
    if cond["exec_np"]:
        add("exec_np", "Relação dos serviços executados (ou bens entregues) e não pagos – NF/medição, competência, NE e valor",
            "Lei 4.320/1964, arts. 62 e 63",
            lambda p, n: dc.relacao_executado_nao_pago(d, cond, p, n), "Relacao de Servicos Executados e Nao Pagos")
        add("pagamento", "Liquidação e pagamento das parcelas pendentes (saldo mantido na NE; restos a pagar se virar o exercício)",
            "Lei 4.320/1964, art. 36")
    else:
        add("sem_pendencia", "Declaração de inexistência de serviços executados e não pagos",
            "Lei 4.320/1964, art. 63",
            lambda p, n: dc.declaracao_sem_pendencia(d, p, n), "Declaracao de Inexistencia de Pendencia de Pagamento")
    # ---- condição: DEMO (+ conta vinculada)
    if cond["demo"]:
        titulo_check = ("Lista de Verificação para liberação do saldo da Conta-Depósito Vinculada (documentos que a empresa "
                        "deve apresentar e conferência)" if cond["conta"] else
                        "Lista de Verificação de comprovação das obrigações trabalhistas (documentos que a empresa deve apresentar)")
        add("checklist_trab", titulo_check, "IN 5/2017, art. 64 e Anexo VIII-B, 2.1, “d”" + ("; Anexo XII" if cond["conta"] else ""),
            lambda p, n: dc.checklist_conta_vinculada(d, cond, p, n),
            "Lista de Verificacao - Liberacao da Conta Vinculada" if cond["conta"] else "Lista de Verificacao - Obrigacoes Trabalhistas")
        if not cond["verbas_ok"]:
            add("oficio_verbas", "Ofício à contratada solicitando a comprovação (com a Lista de Verificação anexa)",
                "IN 5/2017, arts. 64 e 65", lambda p, n: dc.oficio_verbas(d, cond, p, n),
                "Oficio - Comprovacao das Obrigacoes Trabalhistas")
        add("verbas", "Comprovantes entregues pela empresa (TRCT, verbas rescisórias, FGTS rescisório, ASO, realocação) e "
                      "conferência pelo gestor", "IN 5/2017, Anexo VIII-B, 2.1, “d”; item 5")
        if cond["conta"]:
            if c["conta_liberar"]:
                add("conta_banco", "Ofício ao banco autorizando a liberação do saldo da Conta-Depósito Vinculada e registro "
                                   "no Contratos.gov.br", "IN 5/2017, Anexo XII e Anexo XII-A",
                    lambda p, n: dc.oficio_banco_conta_vinculada(d, cond, p, n), "Oficio ao Banco - Liberacao da Conta Vinculada")
            else:
                add("conta_retida", "Saldo da Conta-Depósito Vinculada mantido bloqueado até a comprovação", "IN 5/2017, art. 65")
    # ---- condição: garantia
    if cond["garantia"]:
        add("garantia_doc", "Comprovante da garantia (apólice, carta-fiança ou guia de caução) e validade",
            "Lei 14.133, arts. 96 a 100" if l14 else "Lei 8.666, art. 56")
        if gar == "liberar":
            add("garantia_aut", "Autorização do Ordenador de Despesas para liberação da garantia",
                ("Lei 14.133, art. 100" if l14 else "Lei 8.666, art. 56, § 4º") + "; Manual I, item 4.1.25, “c”",
                lambda p, n: dc.autorizacao_garantia(d, cond, p, n, c["data_fim_txt"]), "Autorizacao de Liberacao da Garantia")
            add("garantia_of", "Ofício à contratada comunicando a liberação da garantia", "Manual I, item 4.1.25, “c”",
                lambda p, n: dc.oficio_garantia_contratada(d, cond, p, n, c["data_fim_txt"]), "Oficio - Liberacao da Garantia")
            if any(k in mod for k in ("seguro", "fian", "cau", "dinheiro")):
                quem = "seguradora" if "seguro" in mod else ("banco fiador" if "fian" in mod else "CAIXA (depósito caução)")
                add("garantia_emit", f"Ofício à {quem} – liberação da garantia", "Condições da garantia",
                    lambda p, n: dc.oficio_garantia_emitente(d, cond, p, n, c["data_fim_txt"]),
                    "Oficio ao Emitente - Liberacao da Garantia")
        else:
            add("garantia_ret", "Registro da retenção da garantia (motivo: multa/PAAI ou obrigações trabalhistas pendentes)",
                "Lei 14.133, art. 156, § 8º; IN 5/2017, art. 65" if l14 else "Lei 8.666, art. 87, § 1º; IN 5/2017, art. 65")
    # ---- demais itens
    add("multas", "Verificação de multas aplicadas e de PAAI em andamento",
        "Lei 14.133, art. 156, § 8º" if l14 else "Lei 8.666, art. 87, § 1º")
    add("pedidos", "Verificação de pedidos de reajuste, repactuação ou reequilíbrio feitos na vigência e não formalizados",
        "Lei 14.133, art. 131; Parecer nº 00040/2026/CONUNI/CGU/AGU")
    if natureza != "fornecimento":
        add("bens", "Devolução de bens, crachás e acessos; cancelamento de senhas; transferência de conhecimento (se prevista)",
            "TCU – Licitações e Contratos, item 6.4.1")
    if continuo:
        add("transicao", "Continuidade do serviço: novo contrato vigente ou justificativa de não continuidade",
            "TCU – Licitações e Contratos, item 6.4.1")
    if c["tot"]["anular"] > 0:
        add("anulacao", "Anulação dos saldos de empenho não utilizados no SIAFI", "Manual I, item 4.2.34")
    if c["saldo_nao_executado"]:
        add("baixa_812", "Baixa do saldo contratual não executado na conta 8.1.2.3.1.02.01 (RC, situação LDV015)",
            "Orientação DIREF – saneamento de saldos")
    add("termo", "Termo de Encerramento do Contrato (gerado pelo fiscal) assinado", "Manual I, item 4.2.38",
        lambda p, n: termo_encerramento(d, c, p, n), "Termo de Encerramento do Contrato")
    add("relatorio_final", "Encerramento no Contratos.gov.br: Relatório Final" + (" – só depois do último pagamento" if cond["exec_np"] else "")
        + " e anexação do Termo de Encerramento",
        ("Lei 14.133, art. 174, § 3º, VI, “d”; " if l14 else "") + "Decreto 11.246/2022, art. 21, VI; Manual I, 4.2.38–4.2.39",
        lambda p, n: relatorio_final(d, c, p, n), "Relatorio Final - Dados para o Contratos.gov.br")
    add("siloms", "Encerramento do contrato no SILOMS e arquivamento do PAG", "Manual I, item 4.2.35")
    return fluxo_scon(it, c)


# ---------------------------------------------------------------------------- fluxo fiscal → SCON (rev4)
# O fiscal (Gestor do Contrato) gera TODOS os documentos – inclusive o Termo de Encerramento –, monta o subprocesso e
# envia à Seção de Contratos. A SCON confere e, estando tudo certo e assinado, retira os saldos (SILOMS e SIAFI) e
# encerra o contrato nos sistemas (Contratos.gov.br e SILOMS).
RESP = {
    "recebimento": "Fiscal", "relatorio_execucao": "Fiscal", "demonstrativo": "Fiscal", "exec_np": "Fiscal",
    "pagamento": "Setor Financeiro", "sem_pendencia": "Fiscal", "checklist_trab": "Fiscal", "oficio_verbas": "Fiscal / OD",
    "verbas": "Empresa / Fiscal", "conta_banco": "Fiscal / Setor Financeiro", "conta_retida": "Fiscal",
    "garantia_doc": "Fiscal", "garantia_aut": "OD", "garantia_of": "Fiscal / OD", "garantia_emit": "Fiscal / OD",
    "garantia_ret": "Fiscal", "multas": "Fiscal", "pedidos": "Fiscal", "bens": "Fiscal", "transicao": "Fiscal",
    "termo": "Fiscal / OD", "subprocesso": "Fiscal", "conferencia_scon": "SCON", "saldo_siloms": "SCON",
    "anulacao": "SCON", "baixa_812": "SCON", "relatorio_final": "SCON", "siloms": "SCON",
}
ORDEM_SCON = ["saldo_siloms", "anulacao", "baixa_812", "relatorio_final", "siloms"]


def fluxo_scon(it, c):
    """Reordena: documentos do fiscal → termo → subprocesso → conferência da SCON → sistemas (SCON); põe o responsável."""
    por_chave = {x[0]: x for x in it}
    fiscal = [x for x in it if x[0] not in ORDEM_SCON]
    novos = {
        "subprocesso": ("subprocesso", "Subprocesso montado pelo fiscal com toda a documentação desta Lista (inclusive o Termo "
                        "de Encerramento assinado) e enviado à Seção de Contratos", "Rotina SCON/GAP-MN", None, None),
        "conferencia_scon": ("conferencia_scon", "Conferência pela Seção de Contratos: documentos, valores, saldos e "
                             "assinaturas (havendo pendência, devolve ao fiscal)", "Manual I, item 4.2.34", None, None),
        "saldo_siloms": ("saldo_siloms", "Retirada do saldo remanescente do contrato no SILOMS", "Manual I, itens 4.2.34 e 4.2.35",
                         None, None),
    }
    seq = fiscal + [novos["subprocesso"], novos["conferencia_scon"], novos["saldo_siloms"]] + \
        [por_chave[k] for k in ORDEM_SCON if k in por_chave and k != "saldo_siloms"]
    return [(ch, texto, RESP.get(ch, "Fiscal"), base, ger, arq) for ch, texto, base, ger, arq in seq]


def lista_verificacao(d, c, itens, pasta, nome):
    doc = novo_documento()
    om = d.get("om_responsavel") or d.get("om_signataria", {})
    cond = c["cond"]
    cabecalho_om(doc, d.get("om_signataria", {}))
    titulo(doc, "LISTA DE VERIFICAÇÃO DE DOCUMENTOS PARA ENCERRAMENTO CONTRATUAL", depois=8)
    sn = lambda b: "Sim" if b else "Não"
    tabela_rotulo_valor(doc, [
        ("OM responsável", om.get("nome") or marcador("OM")),
        ("Processo (PAG)", d.get("pag") or marcador("PAG")),
        ("Contrato", nome_contrato(d)),
        ("Contratada", f"{g(d, 'contratada.razao_social') or marcador('empresa')} – CNPJ {g(d, 'contratada.cnpj') or marcador('CNPJ')}"),
        ("Regime legal", lei_nome(d, curta=False)),
        ("Vigência / motivo", f"{fdata(c['vig_ini'])} a {fdata(c['vig_fim'])} – encerramento em razão {c['data_fim_txt']}"),
        ("Condições", f"Executado e não pago: {sn(cond['exec_np'])} · DEMO: {sn(cond['demo'])}"
                      + (f" (verbas comprovadas: {sn(cond['verbas_ok'])}; conta vinculada: {sn(cond['conta'])})" if cond["demo"] else "")
                      + f" · Garantia: {sn(cond['garantia'])}"
                      + ({"liberar": " (liberar)", "reter": " (reter)"}.get(c["gar"], ""))),
    ])
    sit = d.get("lista", {}) or {}
    linhas, nao = [], []
    for n, (ch, texto, resp, base, ger, arq) in enumerate(itens, 1):
        val = sit.get(ch, True if ger else None)
        if val is False:
            nao.append(f"item {n} – {(d.get('nao_anexados') or {}).get(ch, marcador('justificativa'))}")
        linhas.append([str(n), texto + (f" (gerado – arquivo {n:02d})" if ger else ""), resp, base,
                       "X" if val is True else "", "X" if val is False else ""])
    tabela(doc, ["Nº", "Documento / providência", "Responsável", "Fundamento", "SIM", "NÃO"], linhas,
           [0.9, 7.6, 2.4, 3.9, 1.1, 1.1], size=8.5, alinhar=["c", "e", "c", "e", "c", "c"])
    par(doc, "Fluxo: o fiscal gera os documentos (inclusive o Termo), monta o subprocesso e envia à Seção de Contratos; a SCON "
             "confere e, estando tudo certo e assinado, retira os saldos no SILOMS e no SIAFI e encerra o contrato no "
             "Contratos.gov.br e no SILOMS.", size=8, italic=True, depois=4)
    obs = nao + [t for cor, t in c["alertas"] if cor == "🔴"]
    if d.get("observacao"):
        obs.append(d["observacao"])
    par(doc, "Observação: " + ("; ".join(obs) + "." if obs else "não há."), size=10, depois=4, manter=True)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato", cargo_aci(d.get("om_signataria", {}))], colunas=2)
    return salvar(doc, pasta, nome)


# ============================================================================ Demonstrativo financeiro

def demonstrativo(d, c, pasta, nome):
    doc = novo_documento()
    cabecalho_om(doc, d.get("om_signataria", {}))
    titulo(doc, "DEMONSTRATIVO FINANCEIRO DE ENCERRAMENTO CONTRATUAL", depois=8)
    par(doc, f"**{nome_contrato(d)}** – PAG {d.get('pag') or marcador('PAG')} – "
             f"{g(d, 'contratada.razao_social') or marcador('empresa')}", align="c", depois=8)
    clausula(doc, "1. VALORES DO CONTRATO")
    tabela_rotulo_valor(doc, [
        ("Valor inicial", f"R$ {fmt_brl(g(d, 'valores.inicial'))}"),
        ("Valor global atualizado (período atual)", f"R$ {fmt_brl(c['global'])}"),
        ("Total contratado acumulado (todos os períodos)", f"R$ {fmt_brl(c['total_contratado'])}"),
        ("Total executado (Total Faturado – SILOMS)", f"R$ {fmt_brl(c['executado'])}"),
        ("Total pago", f"R$ {fmt_brl(c['pago'])}"),
        ("Executado e ainda não pago", f"R$ {fmt_brl(c['pendente_pagamento'])}"),
        ("Saldo contratual não executado (total contratado − executado)", f"R$ {fmt_brl(c['saldo_nao_executado'])}"),
    ], larguras=(9.5, 7.5))
    n = 2
    hist = d.get("historico") or []
    if hist:
        clausula(doc, f"{n}. HISTÓRICO DE TERMOS ADITIVOS E APOSTILAMENTOS")
        tabela(doc, ["Instrumento", "Data", "Descrição", "Valor do contrato após o instrumento (R$)"],
               [[h.get("documento", ""), h.get("data", ""), h.get("descricao", ""), fmt_brl(h.get("valor"))] for h in hist],
               [3.8, 2.4, 6.8, 4.0], size=9, alinhar=["e", "c", "e", "d"])
        n += 1
    clausula(doc, f"{n}. NOTAS DE EMPENHO DO CONTRATO")
    t = c["tot"]
    linhas = [[e.get("numero", ""), str(e.get("exercicio", "")), fmt_brl(e.get("empenhado")), fmt_brl(e.get("liquidado")),
               fmt_brl(e.get("pago")), fmt_brl(e.get("a_liquidar")), fmt_brl(e.get("executado_nao_pago", 0)),
               fmt_brl(e.get("anular"))] for e in c["empenhos"]]
    linhas.append(["TOTAL", "", fmt_brl(t["empenhado"]), fmt_brl(t["liquidado"]), fmt_brl(t["pago"]),
                   fmt_brl(t["a_liquidar"]), fmt_brl(t["exec_np"]), fmt_brl(t["anular"])])
    tabela(doc, ["Nota de Empenho", "Exerc.", "Empenhado", "Liquidado", "Pago", "A liquidar (A)",
                 "Executado não pago (B)", "A anular (A − B)"],
           linhas, [2.8, 1.2, 2.2, 2.2, 2.0, 2.2, 2.2, 2.2], size=8, negrito_ultima=True,
           alinhar=["e", "c", "d", "d", "d", "d", "d", "d"])
    if c["cond"]["exec_np"]:
        par(doc, f"Há parcelas executadas e não pagas no total de R$ {fmt_brl(c['pendente_pagamento'])}, detalhadas na Relação "
                 "de Serviços Executados e Não Pagos; esse valor permanece empenhado.", size=9, italic=True, depois=6)
    else:
        par(doc, "Não há parcelas executadas pendentes de pagamento (Declaração do gestor do contrato).", size=9, italic=True,
            depois=6)
    n += 1
    clausula(doc, f"{n}. PROVIDÊNCIAS PARA A SEÇÃO DE CONTRATOS")
    prov = []
    for e in c["empenhos"]:
        if e["anular"] > 0:
            prov.append(f"anular no SIAFI o saldo de R$ {fmt_brl(e['anular'])} da {e.get('numero')};")
        if float(e.get("executado_nao_pago", 0)) > 0:
            prov.append(f"manter R$ {fmt_brl(e.get('executado_nao_pago'))} na {e.get('numero')} para pagamento do executado;")
    if c["saldo_nao_executado"]:
        prov.append(f"baixar R$ {fmt_brl(c['saldo_nao_executado'])} na conta 8.1.2.3.1.02.01 (RC, situação LDV015), depois de "
                    "conferir o saldo da empresa no Tesouro Gerencial;")
    prov.insert(0, "conferir o subprocesso enviado pelo fiscal (documentos, valores e assinaturas);")
    prov.append("retirar do SILOMS o saldo remanescente do contrato"
                + (f" (R$ {fmt_brl(c['tot']['anular'])} a anular nas notas de empenho)" if c["tot"]["anular"] > 0 else "") + ";")
    prov.append("encerrar no Contratos.gov.br: anexar o Termo de Encerramento e lançar o Relatório Final"
                + (" somente após o último pagamento" if c["cond"]["exec_np"] else "") + ";")
    prov.append("encerrar o contrato no SILOMS e arquivar o PAG.")
    for i, p in enumerate(prov):
        par(doc, f"{chr(97 + i)}) {p}", recuo_esq=0.6, depois=2)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    return salvar(doc, pasta, nome)


# ============================================================================ Termo de Encerramento

ORD = ["", "PRIMEIRA", "SEGUNDA", "TERCEIRA", "QUARTA", "QUINTA", "SEXTA", "SÉTIMA", "OITAVA", "NONA"]


def termo_encerramento(d, c, pasta, nome):
    doc = novo_documento()
    om = d.get("om_signataria", {})
    nc = nome_contrato(d)
    cond = c["cond"]
    l14 = eh_14133(d)
    cabecalho_paginado(doc, f"Termo de Encerramento do {nc}")
    cabecalho_om(doc, om)
    num = g(d, "encerramento.numero_termo")
    titulo(doc, f"TERMO DE ENCERRAMENTO{(' Nº ' + num) if num else ''}", depois=2, size=12)
    titulo(doc, nc.upper(), depois=10)
    c_ = d.get("contratada", {})
    hist = d.get("historico") or []
    tabela_rotulo_valor(doc, [
        ("Processo (PAG)", d.get("pag") or marcador("PAG")),
        ("Contratante", f"{om.get('nome') or marcador('OM')} – UG {om.get('ug') or marcador('UG')}"),
        ("Contratada", f"{c_.get('razao_social') or marcador('empresa')} – CNPJ {c_.get('cnpj') or marcador('CNPJ')}"),
        ("Objeto", d.get("objeto") or marcador("objeto")),
        ("Origem", d.get("licitacao") or marcador("licitação / contratação direta")),
        ("Regime legal", lei_nome(d, curta=False)),
        ("Vigência", f"{fdata(c['vig_ini'])} a {fdata(c['vig_fim'])}"),
        ("Valor inicial / valor global atualizado", f"R$ {fmt_brl(g(d, 'valores.inicial'))} / R$ {fmt_brl(c['global'])}"),
        ("Total executado / total pago", f"R$ {fmt_brl(c['executado'])} / R$ {fmt_brl(c['pago'])}"),
        ("Termos aditivos e apostilamentos", "; ".join(f"{h.get('documento')} ({h.get('data')})" for h in hist) or "não há"),
    ])
    k = 0

    def cl(t):
        nonlocal k
        k += 1
        clausula(doc, f"CLÁUSULA {ORD[k]} – {t}")
        return k

    if c["motivo"] == "conclusao_objeto":
        fund = ("nos termos do art. 111 da Lei nº 14.133, de 2021, e da Orientação Normativa AGU nº 92, de 2025"
                if l14 else "nos termos do art. 73 da Lei nº 8.666, de 1993")
        motivo = f"da conclusão do objeto e de seu recebimento definitivo em {fdata(c['data_enc'])}, {fund}"
    else:
        fund = ("conforme a cláusula de vigência do contrato e o art. 105 da Lei nº 14.133, de 2021"
                if l14 else "conforme a cláusula de vigência do contrato e o art. 57 da Lei nº 8.666, de 1993")
        motivo = f"do término de sua vigência em {fdata(c['vig_fim'])}, {fund}"
    n = cl("DO OBJETO")
    par(doc, f"{n}.1. O presente Termo registra o encerramento do {nc}, em razão {motivo}.")
    n = cl("DA EXECUÇÃO DO OBJETO")
    rec = g(d, "execucao.recebimento_definitivo") or marcador("dd/mm/aaaa")
    if g(d, "execucao.objeto_integral", True):
        par(doc, f"{n}.1. O gestor do contrato atesta que o objeto foi executado integralmente, conforme o recebimento definitivo "
                 f"/ ateste da última nota fiscal em {rec}.")
    else:
        par(doc, f"{n}.1. O gestor do contrato atesta que o objeto foi executado parcialmente, pelos seguintes motivos: "
                 f"{g(d, 'execucao.justificativa_parcial') or marcador('justificativa')}.")
    pen = g(d, "pendencias.penalidades_aplicadas")
    par(doc, f"{n}.2. " + (f"Durante a execução foram aplicadas as seguintes penalidades: {pen}." if pen
                           else "Durante a execução não foram aplicadas penalidades à CONTRATADA."))
    n = cl("DA SITUAÇÃO FINANCEIRA")
    par(doc, f"{n}.1. O valor total executado foi de {brl(c['executado'])}, dos quais {brl(c['pago'])} já foram pagos à "
             "CONTRATADA, conforme o Demonstrativo Financeiro de Encerramento.")
    sub = 2
    if cond["exec_np"]:
        notas = ", ".join(e.get("numero") for e in c["empenhos"] if float(e.get("executado_nao_pago", 0)) > 0) or marcador("NE")
        par(doc, f"{n}.{sub}. Permanece pendente de pagamento o valor de {brl(c['pendente_pagamento'])}, referente a parcelas já "
                 f"executadas e relacionadas pelo gestor do contrato, que será pago à conta da(s) {notas}, sem prejuízo deste Termo.")
    else:
        par(doc, f"{n}.{sub}. Não há parcelas executadas pendentes de pagamento.")
    sub += 1
    if c["tot"]["anular"] > 0:
        par(doc, f"{n}.{sub}. O saldo de empenho não utilizado, no valor de {brl(c['tot']['anular'])}, será anulado, e o saldo "
                 "contratual não executado será baixado nos sistemas de controle (SIAFI e SILOMS).")
    n = cl("DA GARANTIA CONTRATUAL")
    gar = d.get("garantia") or {}
    base_lib = "art. 100 da Lei nº 14.133, de 2021" if l14 else "art. 56, § 4º, da Lei nº 8.666, de 1993"
    if c["gar"] == "nao_exigida":
        par(doc, f"{n}.1. Não houve exigência de garantia contratual.")
    elif c["gar"] == "liberar":
        par(doc, f"{n}.1. A garantia prestada na modalidade {gar.get('modalidade') or marcador('modalidade')}, no valor de "
                 f"{brl(gar.get('valor'))}, será liberada à CONTRATADA, conforme autorização do Ordenador de Despesas, nos termos "
                 f"do {base_lib}" + (", comprovado o pagamento das verbas rescisórias." if cond["demo"] else "."))
    else:
        motivos = []
        if c["pend_multa"]:
            motivos.append("multa aplicada ou processo de apuração em andamento")
        if not cond["verbas_ok"]:
            motivos.append("falta de comprovação das obrigações trabalhistas")
        par(doc, f"{n}.1. A garantia prestada na modalidade {gar.get('modalidade') or marcador('modalidade')}, no valor de "
                 f"{brl(gar.get('valor'))}, permanece retida por pendência ({'; '.join(motivos) or marcador('motivo')}), até a sua "
                 "solução, podendo ser utilizada nos termos da lei e do contrato.")
    if cond["demo"]:
        n = cl("DAS OBRIGAÇÕES TRABALHISTAS")
        if cond["verbas_ok"]:
            par(doc, f"{n}.1. A CONTRATADA comprovou o pagamento das verbas rescisórias dos empregados dispensados e/ou a "
                     "realocação dos demais, sem interrupção dos contratos de trabalho, conforme a Lista de Verificação conferida "
                     "pelo gestor do contrato.")
        else:
            par(doc, f"{n}.1. Até que a CONTRATADA comprove, pelos documentos da Lista de Verificação encaminhada, o pagamento das "
                     "verbas rescisórias ou a realocação dos empregados, ficam retidos a garantia e os valores ainda devidos (IN "
                     "SEGES/MP nº 5, de 2017, arts. 64 e 65), que poderão ser usados no pagamento direto aos trabalhadores se o "
                     "pagamento não ocorrer até o fim do segundo mês após o encerramento da vigência (Anexo VII-F, item 3.1, “j”).")
        if cond["conta"]:
            par(doc, f"{n}.2. O saldo da Conta-Depósito Vinculada, de R$ {fmt_brl(g(d, 'demo.conta_vinculada.saldo'))}, "
                     + ("será liberado à CONTRATADA, por ofício à instituição financeira." if c["conta_liberar"] else
                        "permanece bloqueado e só será liberado após a comprovação de que trata o item anterior."))
    n = cl("DAS RESSALVAS")
    par(doc, f"{n}.1. O encerramento não exime a CONTRATADA da responsabilidade por vícios ocultos, pela garantia legal ou "
             "contratual do objeto, por danos causados à Administração ou a terceiros, nem pelas obrigações trabalhistas, "
             "previdenciárias e fiscais decorrentes da execução, e não impede a apuração e a aplicação de sanções por fatos "
             "ocorridos durante a vigência.")
    pedidos = g(d, "pendencias.pedidos_reequilibrio") or []
    if pedidos:
        par(doc, f"{n}.2. Os pedidos apresentados durante a vigência e ainda não formalizados ({'; '.join(pedidos)}) serão "
                 "examinados em processo próprio e, se reconhecidos, formalizados por termo de reconhecimento de dívida / termo "
                 "indenizatório, sem reabrir o contrato (art. 131 da Lei nº 14.133, de 2021; Parecer nº 00040/2026/CONUNI/CGU/AGU).")
    else:
        par(doc, f"{n}.2. Não há pedido de reajuste, repactuação ou reequilíbrio econômico-financeiro pendente.")
    if g(d, "pendencias.paai"):
        par(doc, f"{n}.3. Encontra-se em andamento o processo de apuração {g(d, 'pendencias.paai')}, que seguirá em autos próprios.")
    ress = n
    n = cl("DAS PROVIDÊNCIAS FINAIS")
    par(doc, f"{n}.1. Após a assinatura deste Termo, a Seção de Contratos registrará o Relatório Final no Contratos.gov.br"
             + (" (com envio ao Portal Nacional de Contratações Públicas)" if l14 else "")
             + (", depois do último pagamento," if cond["exec_np"] else ",")
             + " anexará este Termo, promoverá os ajustes de saldo no SIAFI e no SILOMS e arquivará o processo.")
    if g(d, "encerramento.quitacao_mutua"):
        par(doc, f"{n}.2. Cumpridas as obrigações deste Termo, as partes dão-se mútua quitação quanto às obrigações decorrentes do "
                 f"contrato, ressalvado o disposto na Cláusula {ORD[ress].capitalize()}.")
    data_assinatura(doc, om.get("cidade", "Manaus"))
    assinaturas(doc, ["Gestor do Contrato"])
    par(doc, "De acordo. Encerre-se.", bold=True, align="c", antes=10, depois=0, manter=True)
    blocos = [cargo_od(om)]
    if g(d, "encerramento.quitacao_mutua"):
        rep = g(d, "contratada.representante.nome") or marcador("NOME DO REPRESENTANTE")
        blocos.append((rep.upper(), "Representante da CONTRATADA – ciente e de acordo"))
        assinaturas(doc, blocos, colunas=2)
    else:
        assinaturas(doc, blocos)
    return salvar(doc, pasta, nome)


# ============================================================================ Relatório Final (Contratos.gov.br)

def relatorio_final(d, c, pasta, nome):
    doc = novo_documento()
    cabecalho_om(doc, d.get("om_signataria", {}))
    titulo(doc, "RELATÓRIO FINAL – DADOS PARA LANÇAMENTO NO CONTRATOS.GOV.BR", depois=4)
    par(doc, f"{nome_contrato(d)} – PAG {d.get('pag') or marcador('PAG')}", align="c", depois=8)
    rf = d.get("relatorio_final", {}) or {}
    cond = c["cond"]
    pend = c["pendente_pagamento"]
    gar_txt = {"nao_exigida": "Não aplicável", "liberar": "Sim",
               "reter": "Não – informar o saldo bloqueado e a justificativa (motivo da retenção)"}[c["gar"]]
    cv_txt = ("Não aplicável" if not cond["conta"] else
              ("Sim" if c["conta_liberar"] else "Não – informar o saldo bloqueado e a justificativa (comprovação pendente)"))
    regra_data = ("Usar a vigência fim. Se o objeto foi concluído antes, tentar alterar a Vig. Fim do Instrumento Inicial para a "
                  "data de assinatura do Termo de Encerramento; se o sistema salvar, usar essa data; se recusar, a vigência fim.")
    linhas = [
        ["Caminho", "Gestão Contratual > Contratos > pesquisar o contrato > engrenagem (Mais) > Relatório Final > "
                    "Adicionar Relatório Final"],
        ["Antes de começar", "Vigência finalizada; usuário vinculado ao contrato em Responsáveis (se não estiver, incluir-se como "
                             "Gestor)" + ("; aguardar o último pagamento" if cond["exec_np"] else "; todos os pagamentos feitos")
         + "."],
        ["1. Número do Processo", d.get("pag") or marcador("PAG")],
        ["2. Data Encerramento do Contrato", f"{fdata(c['data_enc'])} – {regra_data}"],
        ["2.1 Objeto entregue em sua totalidade?", "Sim" if g(d, "execucao.objeto_integral", True) else "Não"],
        ["2.2 Obrigações financeiras cumpridas?", "Sim" if not cond["exec_np"] else
         f"Sim – lançar depois do pagamento pendente de R$ {fmt_brl(pend)}. Se precisar lançar antes: Não, saldo "
         f"R$ {fmt_brl(pend)} e justificativa (pagamento pendente na NE)."],
        ["2.3 Valor total executado", f"R$ {fmt_brl(c['executado'])} (Total Faturado do SILOMS"
         + ("; contrato de receita: valor global" if d.get("tipo_contrato") == "receita" else "") + ")"],
        ["2.4 Valor total pago", f"R$ {fmt_brl(c['pago'])}" if not cond["exec_np"] else
         f"R$ {fmt_brl(c['executado'])} depois do último pagamento (hoje: R$ {fmt_brl(c['pago'])})"],
        ["2.5 Saldo da Conta-Depósito Vinculada liberado?", cv_txt],
        ["2.6 Garantia integralmente devolvida?", gar_txt],
        ["2.7 Grau de satisfação", rf.get("satisfacao", "Alto")],
        ["2.8 Necessidade do planejamento (DFD/ETP/TR) atendida?", "Sim" if rf.get("necessidade_atendida", True) else "Não"],
        ["3.1 Consecução dos objetivos", rf.get("consecucao", "As demandas foram devidamente atendidas.")],
        ["3.2 Sugestões/Lições aprendidas", rf.get("licoes", "Não há.")],
        ["3.3 Observação", rf.get("observacao", "") or "—"],
        ["4. Signatário", rf.get("signatario") or "[nome do signatário]"],
        ["Depois de salvar", "Gerar PDF do Relatório Final; em Arquivos, anexar o PDF (tipo “Relatório Final do Contrato”"
                             + (", Restrito = Não → segue para o PNCP" if eh_14133(d) else "")
                             + ") e o Termo de Encerramento assinado. O Relatório Final é a última ação: o contrato sai da lista "
                               "de ativos e não aceita mais empenho nem instrumento de cobrança."],
    ]
    tabela(doc, ["Campo do sistema", "Preenchimento"], linhas, [5.8, 11.2], size=9, alinhar=["e", "e"])
    par(doc, "Fonte dos campos: Manual do Contratos.gov.br (versão original 1.40, jun./2026), seção Relatório Final. "
             "Executado e pago = Total Faturado do SILOMS (regra da SCON).", size=8, italic=True)
    return salvar(doc, pasta, nome)


# ============================================================================ principal

def gerar(dados_json, pasta):
    d = carregar(dados_json)
    c = calcular(d)
    itens = montar_itens(d, c)
    os.makedirs(pasta, exist_ok=True)
    arquivos = [lista_verificacao(d, c, itens, pasta, "00 - Lista de Verificacao do Encerramento.docx")]
    for n, (_ch, _t, _r, _b, ger, arq) in enumerate(itens, 1):
        if ger:
            arquivos.append(ger(pasta, f"{n:02d} - {arq}.docx"))
    resumo = [f"ENCERRAMENTO – {nome_contrato(d)} – PAG {d.get('pag')}", ""]
    cond = c["cond"]
    resumo.append(f"Condições: executado não pago={cond['exec_np']} | DEMO={cond['demo']} | verbas comprovadas={cond['verbas_ok']}"
                  f" | conta vinculada={cond['conta']} | garantia={cond['garantia']} ({c['gar']})")
    resumo += [""] + ([f"{cor} {txt}" for cor, txt in c["alertas"]] or ["Sem alertas."])
    resumo += ["", "Arquivos gerados (numerados pelo item da Lista):"] + ["  " + os.path.basename(a) for a in arquivos]
    caminho = os.path.join(pasta, "Resumo e alertas.txt")
    with open(caminho, "w", encoding="utf-8") as f:
        f.write("\n".join(resumo) + "\n")
    nome_zip = os.path.join(pasta, f"Encerramento CT {str(d.get('contrato', 'contrato')).replace('/', '-')}.zip")
    with zipfile.ZipFile(nome_zip, "w", zipfile.ZIP_DEFLATED) as z:
        for a in arquivos + [caminho]:
            z.write(a, os.path.basename(a))
    print("\n".join(resumo))
    return arquivos


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    gerar(sys.argv[1], sys.argv[2])
