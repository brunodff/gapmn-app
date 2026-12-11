# -*- coding: utf-8 -*-
"""
gerar_conta_vinculada.py – Automação-Conta Vinculada (SCON/GAP-MN) – PROTÓTIPO rev1

Uso:
    python3 gerar_conta_vinculada.py dados.json saida/

Aba "Conta Vinculada" do gapmn.app: a empresa NÃO está conseguindo pagar os empregados durante o contrato.
(A liberação do saldo no fim do contrato fica na aba Encerramento.)

Regra de ouro (IN SEGES/MP nº 5/2017, Anexo XII, itens 2, 3 e 11.3):
    a conta vinculada só paga 13º salário, férias + 1/3, multa do FGTS das dispensas sem justa causa e os encargos
    sobre essas verbas – proporcionais ao tempo de cada empregado no contrato. Salário do mês, benefícios e
    INSS/FGTS mensais NÃO saem da conta vinculada: para eles, retenção da fatura e pagamento direto
    (Lei 14.133, art. 121, § 3º, IV; IN 5/2017, Anexo VII-B, item 1.2, "d").

Duas rotas, ligadas pelas condições (bloco "condicoes" do dados.json – uma pergunta por condição):
    Rota A – conta vinculada (13º, férias, rescisão de empregado dispensado durante o contrato)
        empresa_ja_pagou = não → MOVIMENTAÇÃO DIRETA: o banco credita o valor líquido na conta de cada empregado;
                                 nada vai para a empresa antes do pagamento (forma correta quando a empresa não tem caixa).
        empresa_ja_pagou = sim → REEMBOLSO: crédito na conta da própria empresa, depois de conferidos os comprovantes.
    Rota B – pagamento direto com retenção da fatura (salário, benefícios, INSS/FGTS mensais; ou qualquer verba
             quando o contrato não tem conta vinculada).

Documentos (numerados pelo item da Lista e reunidos num .zip):
    00 Lista de Verificação · Notificação da Fiscalização (pendências / atraso salarial) · Análise e Memória de Cálculo
    do Gestor (com autorização do OD) · Relação para Pagamento Direto (com autorização do OD) · Despacho da SCON ao
    Setor Financeiro · Ofício ao banco (autorização de movimentação + relação de créditos).
Assinaturas: só cargos (Gestor do Contrato; Chefe da Seção de Contratos; Ordenador de Despesas).

Fundamentos: references/fundamentos-conta-vinculada.md.
"""
import os
import sys
import zipfile
from datetime import date, timedelta

from scon_comum import (_ultimo_dia, assinaturas, brl, cabecalho_om, cargo_dirigente, cargo_od, carregar, clausula,
                        data_assinatura, eh_14133, extenso_brl, fdata, fmt_brl, g, lei_nome, marcador, nome_contrato,
                        novo_documento, numero_extenso, oficio_externo, par, pdata, recibo_entrega, salvar,
                        somar_dias_uteis, somar_meses, tabela, tabela_rotulo_valor, titulo)

HOJE = date.today()

ROTA_A = ("13", "ferias", "rescisao")
ROTA_B = ("salario", "beneficios", "encargos_mensais")
NOMES = {
    "13": "13º salário",
    "ferias": "férias + 1/3",
    "rescisao": "verbas rescisórias provisionadas (empregado dispensado durante o contrato)",
    "salario": "salário mensal",
    "beneficios": "benefícios da convenção coletiva (vale-transporte, vale-alimentação etc.)",
    "encargos_mensais": "recolhimentos mensais de INSS e FGTS",
}
RUBRICA_TXT = {"13": "13º salário", "ferias": "Férias + 1/3", "multa_fgts": "Multa do FGTS"}


def _lista_txt(itens):
    itens = [i for i in itens if i]
    if not itens:
        return ""
    return itens[0] if len(itens) == 1 else ", ".join(itens[:-1]) + " e " + itens[-1]


# ============================================================================ condições

def condicoes(d):
    """Resolve as condições da aba (resposta do fiscal no site) e as rotas."""
    cd = d.get("condicoes") or {}
    pend = [p for p in (cd.get("pendencias") or []) if p in NOMES]
    conta = cd.get("conta_vinculada")
    conta = bool(g(d, "conta_vinculada.existe", True)) if conta is None else bool(conta)
    ja_pagou = bool(cd.get("empresa_ja_pagou", False))
    docs_ok = bool(cd.get("documentos_completos", False))
    pa = [p for p in pend if p in ROTA_A]
    pb = [p for p in pend if p in ROTA_B]
    rota_a = bool(pa) and conta
    rota_b = bool(pb) or (bool(pa) and not conta)
    return {"pendencias": pend, "conta": conta, "ja_pagou": ja_pagou, "docs_ok": docs_ok,
            "modalidade": "reembolso" if ja_pagou else "direta", "rota_a": rota_a, "rota_b": rota_b,
            "rubricas_a": pa if conta else [], "verbas_b": pb + ([] if conta else pa)}


# ============================================================================ cálculo da movimentação

def meses_calendario(ini, fim):
    """Meses do ano com 15 dias ou mais no contrato (13º: Lei nº 4.090/1962, art. 1º, § 2º)."""
    if not ini or not fim or fim < ini:
        return 0
    n, a, m = 0, ini.year, ini.month
    while (a, m) <= (fim.year, fim.month):
        p_ini = max(ini, date(a, m, 1))
        p_fim = min(fim, date(a, m, _ultimo_dia(a, m)))
        if (p_fim - p_ini).days + 1 >= 15:
            n += 1
        m += 1
        if m == 13:
            a, m = a + 1, 1
    return n


def meses_aquisitivo(pa_ini, pa_fim, ini, fim):
    """Meses do período aquisitivo (contados do seu início) com mais de 14 dias no contrato (CLT, art. 146, p. ú.)."""
    if not (pa_ini and pa_fim and ini and fim):
        return 0
    n = 0
    for k in range(12):
        s = somar_meses(pa_ini, k)
        if s > pa_fim:
            break
        e = min(somar_meses(pa_ini, k + 1) - timedelta(days=1), pa_fim)
        o_ini, o_fim = max(s, ini), min(e, fim)
        if o_fim >= o_ini and (o_fim - o_ini).days + 1 >= 15:
            n += 1
    return n


def _f(v):
    return None if v is None or v == "" else float(v)


def calcular(d):
    cond = condicoes(d)
    al = []
    if not cond["pendencias"]:
        al.append(("🔴", "Nenhuma pendência marcada (13º, férias, rescisão, salário, benefícios ou INSS/FGTS mensais)."))
    pb_puras = [p for p in cond["pendencias"] if p in ROTA_B]
    if pb_puras:
        al.append(("🔴", f"Não sai da conta vinculada (IN 5/2017, Anexo XII, item 3): {_lista_txt([NOMES[p] for p in pb_puras])}. "
                         "Use a Rota B – retenção da fatura e pagamento direto aos empregados (Lei 14.133, art. 121, § 3º, IV)."))
    if [p for p in cond["pendencias"] if p in ROTA_A] and not cond["conta"]:
        al.append(("🔴", "O contrato não tem Conta-Depósito Vinculada: não há o que movimentar. As verbas em atraso seguem a "
                         "Rota B (pagamento direto com retenção da fatura)."))

    dt_entrega = pdata(g(d, "pedido.data_documentos_completos"))
    prazo_banco = somar_dias_uteis(dt_entrega, 5) if dt_entrega else None
    pct_enc = _f(g(d, "conta_vinculada.percentual_encargos"))
    direta = cond["modalidade"] == "direta"

    emps, tot = [], {"pedido": 0.0, "limite": 0.0, "aprovado": 0.0, "glosa": 0.0, "empregados": 0.0,
                     "reembolso_depois": 0.0, "empresa": 0.0, "encargos_est": 0.0}
    if cond["rota_a"]:
        for e in d.get("empregados", []):
            ini, saida = pdata(e.get("inicio_contrato")), pdata(e.get("saida"))
            rem = _f(e.get("remuneracao")) or 0.0
            nome = e.get("nome") or marcador("NOME")
            linhas = []
            if not e.get("cadastrado_contratosgov", True):
                al.append(("🔴", f"{nome}: não consta como terceirizado do contrato no Contratos.gov.br – sem provisão, nada a "
                                 "liberar até regularizar o cadastro."))
            for r in e.get("rubricas", []):
                tipo = r.get("tipo")
                bruto, liq = _f(r.get("bruto")), _f(r.get("liquido"))
                meses, periodo, limite = None, "", 0.0
                if tipo == "13":
                    ano = int(r.get("ano") or HOJE.year)
                    i0 = max(ini or date(ano, 1, 1), date(ano, 1, 1))
                    f0 = min(saida or date(ano, 12, 31), date(ano, 12, 31))
                    meses = meses_calendario(i0, f0)
                    limite = rem * meses / 12
                    periodo = f"{ano}"
                    if direta and not saida:
                        venc = date(ano, 12, 20)
                        if prazo_banco and prazo_banco > venc - timedelta(days=1):
                            al.append(("🟡", f"{nome}: a 2ª parcela do 13º vence em 20/12/{ano} (Lei 4.749/1965, art. 1º) e o "
                                             f"prazo do banco vai até {fdata(prazo_banco)} – priorizar."))
                elif tipo == "ferias":
                    pa = r.get("periodo_aquisitivo") or [None, None]
                    pa_ini = pdata(pa[0])
                    pa_fim = pdata(pa[1]) if len(pa) > 1 else None
                    if pa_ini and not pa_fim:
                        pa_fim = somar_meses(pa_ini, 12) - timedelta(days=1)
                    fim_ref = min(saida, pa_fim) if (saida and pa_fim) else pa_fim
                    meses = meses_aquisitivo(pa_ini, pa_fim, max(ini, pa_ini) if (ini and pa_ini) else pa_ini, fim_ref)
                    limite = rem * 4 / 3 * meses / 12
                    periodo = f"{fdata(pa_ini)} a {fdata(pa_fim)}" if pa_ini else marcador("período aquisitivo")
                    gozo, aviso, pago_em = pdata(r.get("inicio_gozo")), pdata(r.get("aviso")), pdata(r.get("data_pagamento"))
                    if gozo and aviso and (gozo - aviso).days < 30:
                        al.append(("🟡", f"{nome}: aviso de férias com menos de 30 dias de antecedência (CLT, art. 135)."))
                    if gozo and direta and prazo_banco and prazo_banco > gozo - timedelta(days=2):
                        al.append(("🔴", f"{nome}: as férias começam em {fdata(gozo)} e devem ser pagas até 2 dias antes (CLT, "
                                         f"art. 145); o prazo do banco vai até {fdata(prazo_banco)} – tratar com urgência."))
                    if gozo and pago_em and (gozo - pago_em).days < 2:
                        al.append(("🟡", f"{nome}: férias pagas em {fdata(pago_em)}, a menos de 2 dias do gozo (CLT, art. 145)."))
                elif tipo == "multa_fgts":
                    motivo = r.get("motivo") or e.get("motivo_saida") or "sem_justa_causa"
                    pct = {"sem_justa_causa": 0.40, "acordo": 0.20}.get(motivo, 0.0)
                    dep = _f(r.get("fgts_depositado_periodo")) or 0.0
                    limite = dep * pct
                    periodo = {"sem_justa_causa": "dispensa sem justa causa (40%)", "acordo": "acordo – CLT, art. 484-A (20%)",
                               "justa_causa": "justa causa – sem multa", "pedido_demissao": "pedido de demissão – sem multa"
                               }.get(motivo, motivo)
                    if pct == 0:
                        al.append(("🟡", f"{nome}: {periodo}: não há multa do FGTS a liberar."))
                    if not dep and pct:
                        al.append(("🟡", f"{nome}: informar o FGTS depositado no período do contrato (extrato do FGTS) "
                                         "para calcular o limite da multa."))
                else:
                    al.append(("🟡", f"{nome}: rubrica “{tipo}” não é coberta pela conta vinculada – ignorada."))
                    continue
                limite = round(limite, 2)
                if bruto is None:
                    aprovado = limite
                    al.append(("🟡", f"{nome} – {RUBRICA_TXT[tipo]}: valor da folha não informado; usado o limite calculado."))
                else:
                    aprovado = round(min(bruto, limite), 2)
                    if bruto - limite > 0.009:
                        al.append(("🟡", f"{nome} – {RUBRICA_TXT[tipo]}: pedido R$ {fmt_brl(bruto)} acima do proporcional ao tempo "
                                         f"no contrato (R$ {fmt_brl(limite)}); a diferença é obrigação da empresa."))
                linhas.append({"tipo": tipo, "periodo": periodo, "meses": meses, "base": rem, "limite": limite,
                               "bruto": bruto, "liquido": liq, "aprovado": aprovado})
            soma = round(sum(x["aprovado"] for x in linhas), 2)
            saldo = _f(e.get("saldo_provisionado"))
            reduzido = False
            if saldo is not None and soma - saldo > 0.009:
                reduzido = True
                fator = saldo / soma if soma else 0
                for x in linhas:
                    x["aprovado"] = round(x["aprovado"] * fator, 2)
                dif = round(saldo - sum(x["aprovado"] for x in linhas), 2)
                if linhas and abs(dif) >= 0.01:
                    linhas[-1]["aprovado"] = round(linhas[-1]["aprovado"] + dif, 2)
                al.append(("🔴", f"{nome}: o pedido aprovado (R$ {fmt_brl(soma)}) passa do saldo provisionado do empregado no "
                                 f"Contratos.gov.br (R$ {fmt_brl(saldo)}); valores reduzidos ao saldo."))
            elif saldo is None:
                al.append(("🟡", f"{nome}: informar o saldo provisionado do empregado (Contratos.gov.br → Conta-Depósito "
                                 "Vinculada → Empregados/Liberação)."))
            for x in linhas:
                x["glosa"] = round(max((x["bruto"] if x["bruto"] is not None else x["aprovado"]) - x["aprovado"], 0), 2)
                if direta and x["tipo"] in ("13", "ferias"):
                    if x["liquido"] is not None and x["bruto"]:
                        x["empregado"] = round(min(x["liquido"] * x["aprovado"] / x["bruto"], x["aprovado"]), 2)
                    else:
                        x["empregado"] = None
                        al.append(("🟡", f"{nome} – {RUBRICA_TXT[x['tipo']]}: informar o valor líquido do recibo/folha."))
                    x["depois"] = round(x["aprovado"] - (x["empregado"] or 0), 2)
                    x["destino"] = "empregado (líquido)"
                elif direta:  # multa do FGTS: guia, nunca na conta do empregado
                    x["empregado"], x["depois"] = 0.0, x["aprovado"]
                    x["destino"] = "guia do FGTS – reembolso após comprovar"
                else:
                    x["empregado"], x["depois"] = 0.0, 0.0
                    x["destino"] = "empresa (reembolso)"
                if pct_enc and x["tipo"] in ("13", "ferias"):
                    tot["encargos_est"] += round(x["aprovado"] * pct_enc / 100, 2)
            if direta and not all(e.get(k) for k in ("banco", "agencia", "conta")) and any(
                    x["tipo"] in ("13", "ferias") for x in linhas):
                al.append(("🔴", f"{nome}: faltam os dados bancários do empregado (banco, agência e conta) para o crédito direto."))
            ex = {**e, "linhas": linhas, "reduzido": reduzido, "aprovado": round(sum(x["aprovado"] for x in linhas), 2),
                  "a_empregado": round(sum((x["empregado"] or 0) for x in linhas), 2),
                  "depois": round(sum(x["depois"] for x in linhas), 2)}
            emps.append(ex)
            for x in linhas:
                tot["pedido"] += x["bruto"] if x["bruto"] is not None else x["aprovado"]
                tot["limite"] += x["limite"]
                tot["aprovado"] += x["aprovado"]
                tot["glosa"] += x["glosa"]
            tot["empregados"] += ex["a_empregado"]
            tot["reembolso_depois"] += ex["depois"]
        if not d.get("empregados"):
            al.append(("🔴", "Rota A sem empregados informados: preencher a planilha da empresa (empregado, rubrica, valores)."))
        if not direta:
            tot["empresa"] = tot["aprovado"]
            if not g(d, "conta_vinculada.conta_empresa"):
                al.append(("🟡", "Reembolso: informar a conta corrente da contratada (mesmo CNPJ do contrato)."))
        if not dt_entrega:
            al.append(("🟡", "Informar a data em que a empresa entregou a documentação completa (conta o prazo de 5 dias "
                             "úteis para o ofício ao banco – Anexo XII, item 11.2)."))
    tot = {k: round(v, 2) for k, v in tot.items()}
    # movimentação agora = o que vai ao banco neste ofício
    tot["movimentar"] = tot["empresa"] if not direta else tot["empregados"]

    # ---------------- Rota B
    pdx = d.get("pagamento_direto") or {}
    b = {"itens": pdx.get("itens") or [], "guias": pdx.get("guias") or [], "fatura": pdx.get("fatura") or {}}
    b["total_itens"] = round(sum(float(i.get("valor") or 0) for i in b["itens"]), 2)
    b["total_guias"] = round(sum(float(i.get("valor") or 0) for i in b["guias"]), 2)
    b["total"] = round(b["total_itens"] + b["total_guias"], 2)
    if cond["rota_b"]:
        if not b["itens"] and not b["guias"]:
            al.append(("🟡", "Rota B: preencher a relação de empregados/verbas (ou guias) para o pagamento direto."))
        fv = _f(b["fatura"].get("valor"))
        if fv is not None and b["total"] - fv > 0.009:
            al.append(("🔴", f"A fatura retida (R$ {fmt_brl(fv)}) não cobre o pagamento direto (R$ {fmt_brl(b['total'])}): "
                             "usar a garantia contratual para a diferença (IN 5/2017, Anexo VII-F, item 3.1) e avaliar a "
                             "extinção do contrato."))
        if any(not (i.get("banco") and i.get("conta")) for i in b["itens"]):
            al.append(("🟡", "Rota B: há empregado sem banco/conta na relação de pagamento direto."))
        al.append(("🟡", "Atraso de salário/encargos é descumprimento do contrato: comunicar à SCON para PAAI e avaliar a "
                         "extinção (Manual I, item 4.4)."))
    return {"cond": cond, "empregados": emps, "tot": tot, "b": b, "alertas": al, "prazo_banco": prazo_banco,
            "dt_entrega": dt_entrega, "direta": direta, "pct_enc": pct_enc}


# ============================================================================ itens da Lista

def montar_itens(d, c):
    """(chave, texto, responsável, fundamento, gerador ou None, nome do arquivo) – só o que se aplica, sem buracos."""
    cond, l14 = c["cond"], eh_14133(d)
    direta = c["direta"]
    rub = cond["rubricas_a"]
    it = []

    def add(ch, texto, resp, base, ger=None, arq=None):
        it.append((ch, texto, resp, base, ger, arq))

    if cond["rota_a"]:
        add("pedido", "Pedido da contratada para movimentar a conta vinculada (empregados, verbas, períodos e valores), assinado "
                      "pelo representante legal", "Empresa", "IN 5/2017, Anexo XII, item 11")
        add("planilha", "Planilha por empregado: nome, CPF, data em que passou a atuar no contrato, verba, período, valor bruto, "
                        "descontos e valor líquido" + (", com banco, agência e conta do empregado" if direta else ""),
            "Empresa", "Anexo XII, item 11.1")
        if "13" in rub:
            add("doc_13", "13º salário: folha de pagamento do 13º (1ª e/ou 2ª parcela)"
                + (" e comprovantes de pagamento (depósito ou recibo assinado)" if not direta else ""),
                "Empresa", "Lei 4.749/1965, art. 1º")
        if "ferias" in rub:
            add("doc_ferias", "Férias: aviso de férias (30 dias antes) e recibo/folha de férias"
                + (" e comprovante do pagamento feito até 2 dias antes do gozo" if not direta else ""),
                "Empresa", "CLT, arts. 135 e 145")
        if "rescisao" in rub:
            add("doc_rescisao", "Empregado dispensado durante o contrato: comunicação de dispensa, TRCT, extrato do FGTS do "
                                "período no contrato e guia do FGTS rescisório (multa)"
                + (" com comprovantes de pagamento" if not direta else ""),
                "Empresa", "CLT, art. 477, § 6º; IN 5/2017, Anexo VII-B, item 1.5, “c”")
    if cond["rota_b"]:
        add("evidencia", "Evidências do atraso: folha do mês, contracheques/extratos, relatos dos empregados, consulta ao FGTS "
                         "Digital/eSocial (registrar no relatório de fiscalização)", "Fiscal",
            "Lei 14.133, art. 117, § 1º" if l14 else "Lei 8.666, art. 67, § 1º")
    if cond["rota_b"] or (cond["rota_a"] and not cond["docs_ok"]):
        add("notificacao", "Notificação da Fiscalização à contratada ("
            + _lista_txt((["documentos pendentes"] if cond["rota_a"] and not cond["docs_ok"] else [])
                         + (["atraso no pagamento dos empregados"] if cond["rota_b"] else [])) + ")",
            "Fiscal", "Lei 14.133, art. 117, § 1º" if l14 else "Lei 8.666, art. 67, § 1º",
            lambda p, n: notificacao(d, c, p, n), "Notificacao da Fiscalizacao")
    if cond["rota_a"]:
        add("conferencia", "Conferência no Contratos.gov.br: empregados cadastrados como terceirizados do contrato e saldo "
                           "provisionado de cada um (Conta-Depósito Vinculada → Empregados/Liberação)", "Fiscal",
            "Manual I, item 4.1.19, “t”")
        add("analise", "Análise e Memória de Cálculo do Gestor do Contrato (tempo no contrato, limite do saldo, destino dos "
                       "valores) com a autorização do Ordenador de Despesas", "Fiscal / OD",
            "Anexo XII, itens 11.2 e 11.3; Caderno de Logística", lambda p, n: analise(d, c, p, n),
            "Analise e Memoria de Calculo - Conta Vinculada")
    if cond["rota_b"]:
        add("relacao_pd", "Relação para Pagamento Direto (empregado, competência, verba, valor líquido, conta; guias do INSS/FGTS)"
                          " com a autorização do Ordenador de Despesas", "Fiscal / OD",
            ("Lei 14.133, art. 121, § 3º, IV; " if l14 else "") + "IN 5/2017, Anexo VII-B, item 1.2, “d”",
            lambda p, n: relacao_pagamento_direto(d, c, p, n), "Relacao para Pagamento Direto")
    add("despacho", "Despacho da SCON ao Setor Financeiro (documentação conferida e prazos)", "SCON",
        "Anexo XII, item 11.2" if cond["rota_a"] else "Manual I, item 4.1", lambda p, n: despacho_scon(d, c, p, n),
        "Despacho SCON ao Setor Financeiro")
    if cond["rota_a"]:
        add("oficio_banco", "Ofício à instituição financeira autorizando a movimentação (débito na conta vinculada e crédito "
            + ("direto na conta de cada empregado)" if direta else "na conta da contratada)"), "Setor Financeiro / OD",
            "Anexo XII, item 11.2; Anexo XII-A (TCT, Anexo IV)", lambda p, n: oficio_banco(d, c, p, n),
            "Oficio ao Banco - Movimentacao da Conta Vinculada")
        add("confirmacao", "Confirmação do banco (ofício do Anexo V do TCT ou comprovante eletrônico) e extrato após a "
                           "movimentação", "Setor Financeiro", "Anexo XII-A")
    if cond["rota_b"]:
        add("retencao", "Retenção na nota fiscal/fatura e pagamento direto: ordem bancária para a conta de cada empregado e "
                        "pagamento das guias com código de barras", "Setor Financeiro",
            "Lei 14.133, art. 121, § 3º, IV" if l14 else "IN 5/2017, Anexo VII-B, item 1.2, “d”")
        add("recibos_pd", "Comprovantes do pagamento direto, individualizados por empregado e verba, juntados ao processo",
            "Setor Financeiro", "Guia AGU – Pagamento Direto")
    if cond["rota_a"] and direta:
        add("comprovacao", "Recibos de férias/13º e TRCT assinados pelos empregados, entregues pela contratada em até 3 dias "
                           "úteis da movimentação", "Empresa → Fiscal", "Anexo XII, item 12")
        add("reembolso_depois", "Para liberar depois o que ficou retido (descontos, encargos e multa do FGTS): guias e "
                                "comprovantes do INSS, IRRF e FGTS sobre as verbas pagas", "Empresa → Fiscal",
            "Anexo XII, itens 2 e 11")
    if cond["rota_a"]:
        add("registro", "Registro da liberação no Contratos.gov.br (Empregados/Liberação: mês/ano, situação e valores)",
            "Fiscal", "Manual I, item 4.1.19, “t”")
    if cond["rota_b"]:
        add("paai", "Comunicação à SCON para abertura de PAAI e avaliação da extinção do contrato", "Fiscal → SCON",
            ("Lei 14.133, arts. 137, I, e 155" if l14 else "Lei 8.666, arts. 78, I, e 87") + "; Manual I, item 4.4")
    return it


# ============================================================================ documentos

def _cab_contrato(d):
    cv = d.get("conta_vinculada") or {}
    return [
        ("Contrato / PAG", f"{nome_contrato(d)} – PAG {d.get('pag') or marcador('PAG')}"),
        ("Contratada", f"{g(d, 'contratada.razao_social') or marcador('empresa')} – CNPJ {g(d, 'contratada.cnpj') or marcador('CNPJ')}"),
        ("Conta-Depósito Vinculada", f"{cv.get('banco') or marcador('banco')} – agência {cv.get('agencia') or marcador('agência')} – "
                                     f"conta {cv.get('conta') or marcador('nº')}" if c_conta(d) else "não há"),
    ]


def c_conta(d):
    return condicoes(d)["conta"]


def _modalidade_txt(c):
    if not c["cond"]["rota_a"]:
        return "–"
    return ("Movimentação direta: o banco credita o valor líquido na conta de cada empregado (a empresa ainda não pagou)"
            if c["direta"] else "Reembolso: crédito na conta da própria contratada (a empresa já pagou e comprovou)")


def lista_verificacao(d, c, itens, pasta, nome):
    doc = novo_documento()
    cond = c["cond"]
    om = d.get("om_responsavel") or d.get("om_signataria", {})
    cabecalho_om(doc, d.get("om_signataria", {}))
    titulo(doc, "LISTA DE VERIFICAÇÃO – CONTA-DEPÓSITO VINCULADA E PAGAMENTO DIRETO AOS EMPREGADOS", depois=2)
    par(doc, "(empresa sem condições de pagar os empregados durante o contrato)", align="c", size=9, depois=8)
    rotas = []
    if cond["rota_a"]:
        rotas.append("A – movimentação da conta vinculada (" + _lista_txt([NOMES[p] for p in cond["rubricas_a"]]) + ")")
    if cond["rota_b"]:
        rotas.append("B – retenção da fatura e pagamento direto (" + _lista_txt([NOMES[p] for p in cond["verbas_b"]]) + ")")
    tabela_rotulo_valor(doc, [("OM responsável", om.get("nome") or marcador("OM"))] + _cab_contrato(d) + [
        ("O que está sem pagamento", _lista_txt([NOMES[p] for p in cond["pendencias"]]) or marcador("marcar as pendências")),
        ("Rota(s)", "; ".join(rotas) or marcador("nenhuma")),
        ("Forma da movimentação", _modalidade_txt(c)),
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
           [0.9, 7.4, 2.3, 4.2, 1.1, 1.1], size=8, alinhar=["c", "e", "c", "e", "c", "c"])
    obs = nao + [t for cor, t in c["alertas"] if cor == "🔴"]
    if d.get("observacao"):
        obs.append(d["observacao"])
    par(doc, "Observação: " + ("; ".join(o.rstrip(".") for o in obs) + "." if obs else "não há."), size=9, depois=4, manter=True)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    return salvar(doc, pasta, nome)


def notificacao(d, c, pasta, nome):
    """Notificação da Fiscalização (Lei 14.133, art. 117, § 1º) – assinada pelo Gestor do Contrato."""
    doc = novo_documento()
    cond, l14 = c["cond"], eh_14133(d)
    om = d.get("om_signataria", {})
    nt = d.get("notificacao") or {}
    cabecalho_om(doc, om)
    titulo(doc, f"NOTIFICAÇÃO DA FISCALIZAÇÃO Nº {nt.get('numero') or marcador('nº/aaaa')}", depois=8)
    rep = g(d, "contratada.representante") or {}
    tabela_rotulo_valor(doc, _cab_contrato(d)[:2] + [
        ("Destinatário", f"{g(d, 'contratada.razao_social') or marcador('empresa')} – a/c "
                         f"{(rep.get('nome') or marcador('representante/preposto')).upper()}"),
        ("Assunto", _lista_txt((["Pedido de movimentação da conta vinculada – documentos pendentes"]
                                if cond["rota_a"] and not cond["docs_ok"] else [])
                               + (["Atraso no pagamento dos empregados"] if cond["rota_b"] else []))),
    ])
    ps = []
    if cond["rota_a"] and not cond["docs_ok"]:
        ped = pdata(g(d, "pedido.data"))
        ps.append(f"Em atenção ao pedido dessa empresa{' de ' + fdata(ped) if ped else ''} para movimentar a Conta-Depósito "
                  "Vinculada – bloqueada para movimentação do contrato em epígrafe, informo que a conta só pode ser usada para "
                  "pagar o 13º salário, as férias com o terço constitucional, a multa do FGTS das dispensas sem justa causa e os "
                  "encargos sobre essas verbas, na proporção do tempo de cada empregado no contrato (Instrução Normativa SEGES/MP "
                  "nº 5, de 26 de maio de 2017, Anexo XII, itens 2 e 3).")
        if c["direta"]:
            ps.append("Como essa empresa informou que ainda não pagou essas verbas, a movimentação será feita diretamente da conta "
                      "vinculada para a conta bancária de cada empregado, no valor líquido do recibo. Nenhum valor será creditado à "
                      "empresa antes do pagamento aos empregados. Os descontos legais, os encargos e a multa do FGTS ficam na conta "
                      "e serão liberados depois, por reembolso, quando a empresa comprovar o recolhimento das guias.")
        else:
            ps.append("Como essa empresa informou que já pagou essas verbas, a liberação será feita por reembolso, na conta "
                      "corrente da própria empresa (mesmo CNPJ do contrato), depois da conferência dos comprovantes.")
        prazo = nt.get("prazo_dias_uteis", 5)
        pend = nt.get("pendentes") or [t for ch, t, resp, *_ in montar_itens(d, c) if resp == "Empresa"
                                       and (d.get("lista") or {}).get(ch) is not True]
        ps.append(f"Para dar andamento ao pedido, apresente em até {numero_extenso(prazo)} dias úteis, contados do recebimento "
                  "desta notificação, os seguintes documentos: " + "; ".join(f"({chr(97 + i)}) {p[0].lower() + p[1:]}"
                                                                            for i, p in enumerate(pend)) + ".")
        if c["direta"]:
            ps.append("Feita a movimentação, essa empresa deverá entregar, em até 3 (três) dias úteis, os recibos e os termos de "
                      "rescisão assinados pelos empregados (Anexo XII, item 12).")
    if cond["rota_b"]:
        verbas = _lista_txt([NOMES[p] for p in cond["verbas_b"]])
        evid = nt.get("evidencias") or marcador("descrever: competência em atraso, empregados atingidos e como foi constatado")
        ps.append(f"Constatei atraso no pagamento de {verbas} dos empregados alocados no contrato ({evid}). "
                  + ("Essas verbas são obrigação da contratada e não podem ser pagas com os recursos da conta vinculada "
                     "(Anexo XII, item 3, da mesma Instrução Normativa)." if any(p in ROTA_B for p in cond["verbas_b"]) else
                     "Como o contrato não tem conta vinculada, essas verbas são pagas pela contratada."))
        prazo_b = nt.get("prazo_regularizacao_dias_uteis", 2)
        fund_pd = ("art. 121, § 3º, inciso IV, da Lei nº 14.133, de 1º de abril de 2021" if l14 else
                   "Anexo VII-B, item 1.2, alínea “d”, da Instrução Normativa SEGES/MP nº 5, de 2017")
        fund_san = ("arts. 137, inciso I, e 155 da Lei nº 14.133, de 2021" if l14 else "arts. 78, inciso I, e 87 da Lei nº 8.666, de 1993")
        ps.append(f"Fica essa empresa notificada a regularizar o pagamento em até {numero_extenso(prazo_b)} dias úteis e a "
                  "apresentar os comprovantes. Não regularizado no prazo, a Administração reterá o valor devido da fatura e "
                  f"pagará diretamente aos empregados, com fundamento no {fund_pd} e na cláusula do contrato que autoriza o "
                  f"pagamento direto, sem prejuízo das sanções cabíveis e da extinção do contrato ({fund_san}).")
    for i, t in enumerate(ps, 1):
        par(doc, f"{i}. {t}", recuo=1.25, depois=6, manter=(i == len(ps)))
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    recibo_entrega(doc, "desta notificação")
    return salvar(doc, pasta, nome)


def analise(d, c, pasta, nome):
    doc = novo_documento()
    cond, tot = c["cond"], c["tot"]
    om = d.get("om_signataria", {})
    cabecalho_om(doc, om)
    titulo(doc, "ANÁLISE E MEMÓRIA DE CÁLCULO – MOVIMENTAÇÃO DA CONTA-DEPÓSITO VINCULADA", depois=8)
    ped = g(d, "pedido") or {}
    tabela_rotulo_valor(doc, _cab_contrato(d) + [
        ("Pedido da contratada", f"{ped.get('documento') or marcador('documento')}, de {fdata(pdata(ped.get('data')))}"),
        ("Documentação completa em", f"{fdata(c['dt_entrega'])} – ofício ao banco até {fdata(c['prazo_banco'])} "
                                     "(5 dias úteis – Anexo XII, item 11.2)"),
        ("Verbas", _lista_txt([NOMES[p] for p in cond["rubricas_a"]])),
        ("Forma da movimentação", _modalidade_txt(c)),
    ])
    # 1. conferências
    clausula(doc, "1. CONFERÊNCIAS DO GESTOR DO CONTRATO")
    emps = c["empregados"]
    nao_cad = [e.get("nome") for e in emps if not e.get("cadastrado_contratosgov", True)]
    reduz = [e.get("nome") for e in emps if e.get("reduzido")]
    conf = [
        ("As verbas pedidas são cobertas pela conta vinculada (13º, férias + 1/3, multa do FGTS e encargos) – Anexo XII, item 2",
         "Sim"),
        ("Empregados cadastrados como terceirizados do contrato no Contratos.gov.br e atuando no contrato no período",
         "Sim" if not nao_cad else "Não: " + ", ".join(nao_cad)),
        ("Valores proporcionais ao tempo de cada empregado no contrato (1/12 por mês; 15 dias ou mais contam como mês)",
         "Aplicado no quadro 2"),
        ("Valor de cada empregado dentro do saldo provisionado na conta (Contratos.gov.br → Empregados/Liberação)",
         "Sim" if not reduz else "Reduzido ao saldo: " + ", ".join(reduz)),
    ]
    if "ferias" in cond["rubricas_a"]:
        conf.append(("Aviso de férias com 30 dias de antecedência (CLT, art. 135)",
                     "Não – ver alertas" if any("art. 135" in t for _, t in c["alertas"]) else "Sim / conferir aviso"))
    if "rescisao" in cond["rubricas_a"]:
        conf.append(("Multa do FGTS só na dispensa sem justa causa (40%) ou por acordo (20%, CLT, art. 484-A), sobre o FGTS "
                     "depositado no período do contrato", "Aplicado no quadro 2"))
    if c["direta"]:
        conf.append(("Dados bancários de cada empregado (crédito direto, sem passar pela empresa)",
                     "Não – ver alertas" if any("dados bancários" in t for _, t in c["alertas"]) else "Sim"))
    else:
        conf.append(("Comprovantes de pagamento conferidos com a folha (reembolso só do que foi pago)", "Sim / conferir"))
    tabela(doc, ["Conferência", "Resultado"], [[a, b] for a, b in conf], [12.5, 4.5], size=8, alinhar=["e", "c"])
    # 2. memória de cálculo
    clausula(doc, "2. MEMÓRIA DE CÁLCULO POR EMPREGADO")
    linhas = []
    for e in emps:
        for i, x in enumerate(e["linhas"]):
            linhas.append([
                f"{e.get('nome') or marcador('NOME')}\nCPF {e.get('cpf') or marcador('CPF')}" if i == 0 else "",
                f"{RUBRICA_TXT[x['tipo']]}\n{x['periodo']}",
                "–" if x["meses"] is None else f"{x['meses']}/12",
                fmt_brl(x["base"]) if x["tipo"] != "multa_fgts" else "FGTS dep.",
                fmt_brl(x["limite"]),
                fmt_brl(x["bruto"]) if x["bruto"] is not None else marcador("—"),
                fmt_brl(x["aprovado"]),
                x["destino"],
            ])
    linhas.append(["TOTAL", "", "", "", fmt_brl(tot["limite"]), fmt_brl(tot["pedido"]), fmt_brl(tot["aprovado"]), ""])
    tabela(doc, ["Empregado", "Verba / período", "Meses", "Base (R$)", "Limite (R$)", "Pedido (R$)", "Aprovado (R$)", "Destino"],
           linhas, [3.4, 3.2, 1.2, 1.7, 1.8, 1.8, 1.9, 2.0], size=7.5, negrito_ultima=True,
           alinhar=["e", "e", "c", "d", "d", "d", "d", "c"])
    par(doc, "Limite: 13º = remuneração × meses/12; férias = remuneração × 4/3 × meses/12; multa do FGTS = 40% (ou 20% no "
             "acordo) do FGTS depositado no período do contrato. Aprovado = menor valor entre o pedido e o limite, sem passar do "
             "saldo provisionado do empregado. A diferença é obrigação da empresa.", size=8, depois=6)
    # 3. destino
    clausula(doc, "3. DESTINO DOS VALORES")
    if c["direta"]:
        dl = [[e.get("nome") or marcador("NOME"), e.get("cpf") or marcador("CPF"),
               f"{e.get('banco') or marcador('banco')} / {e.get('agencia') or marcador('ag.')} / {e.get('conta') or marcador('conta')}",
               fmt_brl(e["a_empregado"])] for e in emps if e["a_empregado"]]
        dl.append(["TOTAL A CREDITAR AOS EMPREGADOS", "", "", fmt_brl(tot["empregados"])])
        tabela(doc, ["Empregado", "CPF", "Banco / agência / conta", "Líquido (R$)"], dl, [6.0, 3.2, 5.3, 2.5], size=8,
               negrito_ultima=True, alinhar=["e", "c", "c", "d"])
        par(doc, f"Ficam na conta vinculada, para liberar depois à empresa por reembolso, quando ela comprovar o recolhimento "
                 f"das guias (INSS, IRRF e FGTS, inclusive a multa rescisória): {brl(tot['reembolso_depois'])}."
            + (f" Encargos estimados sobre o 13º e as férias ({fmt_brl(c['pct_enc'])}%): R$ {fmt_brl(tot['encargos_est'])}, "
               "liberáveis do mesmo modo." if c["pct_enc"] else ""), size=9, depois=6)
    else:
        ce = g(d, "conta_vinculada.conta_empresa") or {}
        par(doc, f"Crédito na conta corrente da contratada (mesma titularidade): {ce.get('banco') or marcador('banco')}, agência "
                 f"{ce.get('agencia') or marcador('agência')}, conta {ce.get('conta') or marcador('conta')} – {brl(tot['empresa'])}."
            + (f" Encargos estimados sobre o 13º e as férias ({fmt_brl(c['pct_enc'])}%): R$ {fmt_brl(tot['encargos_est'])}, "
               "liberáveis quando a empresa comprovar o recolhimento das guias." if c["pct_enc"] else ""), size=9, depois=6)
    # 4. Contratos.gov.br
    clausula(doc, "4. REGISTRO NO CONTRATOS.GOV.BR (feito pelo Gestor após a confirmação do banco)")
    par(doc, "Lançar o que saiu da conta nesta movimentação"
        + (" (valor líquido creditado ao empregado). A parte que ficou retida (descontos, encargos e multa do FGTS) é lançada "
           "em nova liberação, quando for reembolsada à empresa." if c["direta"] else "."), size=8, depois=4)
    mes_ano = g(d, "pedido.mes_ano_liberacao") or marcador("mm/aaaa")
    rl = []
    for e in emps:
        chave = "empregado" if c["direta"] else "aprovado"
        tipos = {x["tipo"]: (x[chave] or 0) for x in e["linhas"]}
        if e.get("saida"):
            sit = "Rescisão"
        elif "ferias" in tipos and "13" in tipos:
            sit = "Férias e Décimo Terceiro"
        elif "ferias" in tipos:
            sit = "Férias"
        else:
            sit = "Décimo Terceiro"
        rl.append([e.get("nome") or marcador("NOME"), mes_ano, sit, fmt_brl(tipos.get("ferias", 0)), fmt_brl(tipos.get("13", 0)),
                   fmt_brl(tipos.get("multa_fgts", 0)) if e.get("saida") else "–", e.get("saida") or "–"])
    tabela(doc, ["Empregado", "Mês/ano", "Situação da Liberação", "Valor para Férias", "Valor para 13º", "Multa FGTS",
                 "Data da rescisão"], rl, [4.4, 1.6, 3.2, 2.0, 2.0, 1.8, 2.0], size=7.5,
           alinhar=["e", "c", "c", "d", "d", "d", "c"])
    # 5. conclusão
    clausula(doc, "5. CONCLUSÃO")
    destino = ("diretamente nas contas bancárias dos empregados relacionados no quadro 3" if c["direta"] else
               "na conta corrente da contratada, a título de reembolso de verbas já pagas e comprovadas")
    par(doc, f"Proponho a autorização da movimentação de {brl(tot['movimentar'])} da Conta-Depósito Vinculada, com crédito "
             f"{destino}, exclusivamente para o pagamento das verbas trabalhistas indicadas (Anexo XII, item 11.3, da IN SEGES/MP "
             "nº 5/2017)." + (f" Não foram aceitos R$ {fmt_brl(tot['glosa'])}, por excederem o proporcional ao tempo no contrato "
                               "ou o saldo provisionado; essa parte é obrigação da empresa." if tot["glosa"] else ""),
        depois=6)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    _bloco_od(doc, om, "a movimentação nos termos acima e determino a expedição do ofício à instituição financeira")
    return salvar(doc, pasta, nome)


def _bloco_od(doc, om, objeto):
    par(doc, "", depois=2)
    par(doc, "DECISÃO DO ORDENADOR DE DESPESAS", bold=True, align="e", antes=6, depois=4, manter=True)
    par(doc, f"(   ) AUTORIZO {objeto}.", size=10, depois=2, manter=True)
    par(doc, "(   ) NÃO AUTORIZO, pelo motivo: ______________________________________________________.", size=10,
        align="e", depois=2, manter=True)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, [cargo_od(om)])


def relacao_pagamento_direto(d, c, pasta, nome):
    doc = novo_documento()
    cond, b, l14 = c["cond"], c["b"], eh_14133(d)
    om = d.get("om_signataria", {})
    nt = d.get("notificacao") or {}
    cabecalho_om(doc, om)
    titulo(doc, "RELAÇÃO PARA PAGAMENTO DIRETO AOS EMPREGADOS", depois=8)
    fat = b["fatura"]
    tabela_rotulo_valor(doc, _cab_contrato(d)[:2] + [
        ("Verbas em atraso", _lista_txt([NOMES[p] for p in cond["verbas_b"]])),
        ("Notificação", f"Notificação da Fiscalização nº {nt.get('numero') or marcador('nº')} – prazo vencido em "
                        f"{nt.get('prazo_vencido_em') or marcador('dd/mm/aaaa')}, sem regularização"),
        ("Fatura a reter", f"{fat.get('documento') or marcador('NF nº / competência')} – R$ {fmt_brl(fat.get('valor'))}"),
    ])
    fund = ("art. 121, § 3º, inciso IV, da Lei nº 14.133, de 2021, e Anexo VII-B, item 1.2, alínea “d”, da IN SEGES/MP nº 5/2017"
            if l14 else "Anexo VII-B, item 1.2, alínea “d”, da IN SEGES/MP nº 5/2017")
    par(doc, f"Esgotado o prazo da notificação sem regularização, o pagamento é feito diretamente aos empregados, com o valor "
             f"retido da fatura da contratada ({fund}, e cláusula do contrato que autoriza o pagamento direto).", depois=6)
    clausula(doc, "1. EMPREGADOS")
    li = [[i.get("empregado") or marcador("NOME"), i.get("cpf") or marcador("CPF"), i.get("competencia") or marcador("mm/aaaa"),
           i.get("verba") or marcador("verba"),
           f"{i.get('banco') or marcador('banco')} / {i.get('agencia') or marcador('ag.')} / {i.get('conta') or marcador('conta')}",
           fmt_brl(i.get("valor"))] for i in b["itens"]]
    li.append(["TOTAL", "", "", "", "", fmt_brl(b["total_itens"])])
    tabela(doc, ["Empregado", "CPF", "Comp.", "Verba", "Banco / ag. / conta", "Líquido (R$)"], li,
           [3.9, 2.6, 1.7, 2.9, 3.7, 2.2], size=8, negrito_ultima=True, alinhar=["e", "c", "c", "e", "c", "d"])
    if b["guias"]:
        clausula(doc, "2. GUIAS (pagas pelo código de barras)")
        lg = [[i.get("tipo") or marcador("guia"), i.get("competencia") or marcador("mm/aaaa"), fmt_brl(i.get("valor"))]
              for i in b["guias"]]
        lg.append(["TOTAL", "", fmt_brl(b["total_guias"])])
        tabela(doc, ["Guia", "Competência", "Valor (R$)"], lg, [9.0, 4.0, 4.0], size=8, negrito_ultima=True,
               alinhar=["e", "c", "d"])
    clausula(doc, f"{3 if b['guias'] else 2}. PROPOSTA")
    par(doc, f"Proponho a retenção de {brl(b['total'])} da {fat.get('documento') or marcador('nota fiscal/fatura')} e o "
             "pagamento direto dos valores acima, por ordem bancária na conta de cada empregado"
             + (" e pelo código de barras das guias" if b["guias"] else "")
             + ", com a juntada dos comprovantes individualizados. O valor pago é deduzido do pagamento devido à contratada.",
        depois=6)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    _bloco_od(doc, om, "a retenção e o pagamento direto nos termos acima")
    return salvar(doc, pasta, nome)


def despacho_scon(d, c, pasta, nome):
    doc = novo_documento("oficio")
    cond, tot, b = c["cond"], c["tot"], c["b"]
    om = d.get("om_signataria", {})
    itens = montar_itens(d, c)
    num = {ch: n for n, (ch, *_r) in enumerate(itens, 1)}
    fin = d.get("setor_financeiro") or "Setor Financeiro"
    par(doc, f"MINISTÉRIO DA DEFESA - COMANDO DA AERONÁUTICA - {(om.get('nome') or marcador('OM')).upper()}", bold=True,
        align="c", size=10, depois=0)
    par(doc, f"(Proc nº {d.get('pag') or marcador('NUP')} - {nome_contrato(d)})", align="c", size=10, depois=8)
    titulo(doc, "DESPACHO", depois=4)
    par(doc, f"Nº {g(d, 'despacho.numero') or marcador('nº')}/SCON/{g(d, 'despacho.ordem') or marcador('nº de ordem')}",
        align="e", depois=0)
    par(doc, f"{om.get('cidade', 'Manaus')}, data conforme assinatura eletrônica.", align="d", depois=8)
    par(doc, "Do Chefe da Seção de Contratos", align="e", depois=0)
    par(doc, f"Ao Chefe do {fin}", align="e", depois=10)
    assunto = []
    if cond["rota_a"]:
        assunto.append(f"movimentação da Conta-Depósito Vinculada do contrato, para pagar aos empregados alocados: "
                       f"{_lista_txt([NOMES[p] for p in cond['rubricas_a']])}")
    if cond["rota_b"]:
        assunto.append(f"pagamento direto de {_lista_txt([NOMES[p] for p in cond['verbas_b']])} em atraso, com retenção da "
                       "fatura da contratada")
    ps = [f"Trata o presente de {_lista_txt(assunto)}.",
          "A documentação foi conferida pela Seção de Contratos conforme a Lista de Verificação (arquivo 00)"
          + (f" e a Análise do Gestor do Contrato (arquivo {num['analise']:02d})" if "analise" in num else "")
          + (f" e a Relação para Pagamento Direto (arquivo {num['relacao_pd']:02d})" if "relacao_pd" in num else "") + "."]
    alineas = []
    if cond["rota_a"]:
        alineas.append(f"colher a decisão do Ordenador de Despesas na Análise (arquivo {num['analise']:02d})")
        alineas.append(f"expedir à instituição financeira o ofício de autorização (arquivo {num['oficio_banco']:02d}), no valor "
                       f"de R$ {fmt_brl(tot['movimentar'])}, até {fdata(c['prazo_banco'])} – 5 dias úteis da entrega completa dos "
                       f"documentos em {fdata(c['dt_entrega'])} (IN SEGES/MP nº 5/2017, Anexo XII, item 11.2)")
        alineas.append("juntar a confirmação do banco e o extrato da conta e devolver ao Gestor do Contrato, para conferência e "
                       "registro da liberação no Contratos.gov.br")
    if cond["rota_b"]:
        if "relacao_pd" in num:
            alineas.append(f"colher a decisão do Ordenador de Despesas na Relação para Pagamento Direto (arquivo "
                           f"{num['relacao_pd']:02d})")
        alineas.append(f"reter R$ {fmt_brl(b['total'])} da {b['fatura'].get('documento') or marcador('nota fiscal/fatura')} e "
                       "pagar diretamente os empregados e as guias relacionados, juntando os comprovantes individualizados")
    ps.append("Encaminho para: " + "; ".join(f"{chr(97 + i)}) {a}" for i, a in enumerate(alineas)) + ".")
    for i, t in enumerate(ps, 1):
        par(doc, f"{i}. {t}", recuo=2.5, depois=6, manter=(i == len(ps)))
    assinaturas(doc, ["Chefe da Seção de Contratos"])
    return salvar(doc, pasta, nome)


def oficio_banco(d, c, pasta, nome):
    """Autorização de movimentação (TCT – Anexo XII-A da IN 5/2017, solicitação do Anexo IV) + relação de créditos."""
    doc = novo_documento("oficio")
    cond, tot = c["cond"], c["tot"]
    cv = d.get("conta_vinculada") or {}
    c_ = d.get("contratada", {})
    dest = ["A Sua Senhoria o Senhor", cv.get("gerente") or marcador("NOME DO GERENTE"), "Gerente",
            f"{cv.get('banco') or marcador('BANCO')} – Agência {cv.get('agencia') or marcador('nº')}",
            cv.get("endereco_agencia") or marcador("endereço da agência")]
    verbas = _lista_txt([NOMES[p] for p in cond["rubricas_a"]])
    if c["direta"]:
        credito = ("com crédito diretamente nas contas bancárias dos empregados relacionados no anexo deste ofício, nos valores "
                   "ali indicados")
    else:
        ce = cv.get("conta_empresa") or {}
        credito = (f"com crédito na conta corrente nº {ce.get('conta') or marcador('conta')}, agência {ce.get('agencia') or marcador('agência')}, "
                   f"do {ce.get('banco') or marcador('banco')}, de titularidade da própria empresa, a título de reembolso de verbas "
                   "já pagas e comprovadas")
    paras = [
        f"passo a tratar da movimentação da Conta-Depósito Vinculada – bloqueada para movimentação nº "
        f"{cv.get('conta') or marcador('nº da conta')}, Agência {cv.get('agencia') or marcador('nº')}, aberta em nome da empresa "
        f"{c_.get('razao_social') or marcador('empresa')}, CNPJ {c_.get('cnpj') or marcador('CNPJ')}, vinculada ao {nome_contrato(d)}.",
        f"Sobre o tema, nos termos do Anexo XII da Instrução Normativa SEGES/MP nº 5, de 26 de maio de 2017, e do Termo de "
        f"Cooperação Técnica firmado com essa instituição, AUTORIZO o débito de {brl(tot['movimentar'])} na conta vinculada "
        f"acima, {credito}, exclusivamente para o pagamento das seguintes verbas dos empregados alocados no contrato: "
        f"{verbas}.",
        "Solicito a confirmação da operação por ofício, conforme o modelo do Termo de Cooperação Técnica, ou por comprovante "
        "eletrônico, com o extrato atualizado da conta vinculada.",
    ]
    oficio_externo(doc, d, f"Movimentação da Conta-Depósito Vinculada – {nome_contrato(d)}.", paras, destinatario=dest,
                   vocativo="Senhor Gerente,", tratamento="Senhor")
    if c["direta"]:
        doc.add_page_break()
        titulo(doc, f"ANEXO AO OFÍCIO Nº {g(d, 'oficio.numero') or marcador('nº')}/SCON – RELAÇÃO DE CRÉDITOS", depois=4)
        par(doc, f"Conta a debitar: Conta-Depósito Vinculada nº {cv.get('conta') or marcador('nº')}, Agência "
                 f"{cv.get('agencia') or marcador('nº')}, {cv.get('banco') or marcador('banco')} – titular "
                 f"{c_.get('razao_social') or marcador('empresa')}.", size=10, depois=6)
        li = [[str(i), e.get("nome") or marcador("NOME"), e.get("cpf") or marcador("CPF"), e.get("banco") or marcador("banco"),
               e.get("agencia") or marcador("ag."), e.get("conta") or marcador("conta"), fmt_brl(e["a_empregado"])]
              for i, e in enumerate([e for e in c["empregados"] if e["a_empregado"]], 1)]
        li.append(["", "TOTAL", "", "", "", "", fmt_brl(tot["movimentar"])])
        tabela(doc, ["Nº", "Favorecido", "CPF", "Banco", "Agência", "Conta", "Valor (R$)"], li,
               [0.8, 4.6, 2.6, 2.2, 1.5, 2.0, 2.3], size=9, negrito_ultima=True, alinhar=["c", "e", "c", "c", "c", "c", "d"])
    return salvar(doc, pasta, nome)


# ============================================================================ geração

def gerar(dados_json, pasta):
    d = carregar(dados_json)
    c = calcular(d)
    itens = montar_itens(d, c)
    os.makedirs(pasta, exist_ok=True)
    arquivos = [lista_verificacao(d, c, itens, pasta, "00 - Lista de Verificacao - Conta Vinculada.docx")]
    for n, (_ch, _t, _r, _b, ger, arq) in enumerate(itens, 1):
        if ger:
            arquivos.append(ger(pasta, f"{n:02d} - {arq}.docx"))
    cond, tot = c["cond"], c["tot"]
    resumo = [f"CONTA VINCULADA – {nome_contrato(d)} – PAG {d.get('pag')}", "",
              f"Pendências: {_lista_txt([NOMES[p] for p in cond['pendencias']]) or 'nenhuma'}",
              f"Rota A (conta vinculada): {'sim – ' + c['cond']['modalidade'] if cond['rota_a'] else 'não'}"
              f" | Rota B (pagamento direto): {'sim' if cond['rota_b'] else 'não'}"]
    if cond["rota_a"]:
        resumo.append(f"Aprovado: R$ {fmt_brl(tot['aprovado'])} | a movimentar agora: R$ {fmt_brl(tot['movimentar'])} | "
                      f"fica para reembolso posterior: R$ {fmt_brl(tot['reembolso_depois'])} | não aceito: R$ {fmt_brl(tot['glosa'])}")
        resumo.append(f"Ofício ao banco até: {fdata(c['prazo_banco'])}")
    if cond["rota_b"]:
        resumo.append(f"Pagamento direto: R$ {fmt_brl(c['b']['total'])}")
    resumo += [""] + ([f"{cor} {txt}" for cor, txt in c["alertas"]] or ["Sem alertas."])
    resumo += ["", "Arquivos gerados (numerados pelo item da Lista):"] + ["  " + os.path.basename(a) for a in arquivos]
    caminho = os.path.join(pasta, "Resumo e alertas.txt")
    with open(caminho, "w", encoding="utf-8") as f:
        f.write("\n".join(resumo) + "\n")
    nome_zip = os.path.join(pasta, f"Conta Vinculada CT {str(d.get('contrato', 'contrato')).replace('/', '-')}.zip")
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
