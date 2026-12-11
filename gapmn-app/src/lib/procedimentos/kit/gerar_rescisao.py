# -*- coding: utf-8 -*-
"""
gerar_rescisao.py – Automação-Rescisão (SCON/GAP-MN) – PROTÓTIPO

Uso:
    python3 gerar_rescisao.py dados.json saida/

Modalidades (dados.rescisao.modalidade):
    "unilateral"  – extinção por ato unilateral da Administração (Lei 14.133, arts. 137 e 138, I / Lei 8.666, arts. 78 e 79, I)
    "amigavel"    – extinção consensual / rescisão amigável (Lei 14.133, art. 138, II / Lei 8.666, art. 79, II)
    "sem_credito" – extinção antecipada por ausência de crédito ou perda de vantajosidade
                    (Lei 14.133, art. 106, III e § 1º; ON AGU nº 98/2025) – só Lei 14.133

Gera, conforme o caso:
    00 - Resumo e alertas.txt
    01 - Lista de Verificação da Rescisão                         (sempre)
    02 - Parecer Técnico para Rescisão Contratual                 (sempre)
    03 - Relatório de Balanço Contratual (créditos e débitos)     (sempre)
    04 - Despacho de Instauração / Despacho de Autorização        (sempre)
    05 - Ofício - Notificação Prévia (unilateral) | Proposta (amigável, iniciativa da Administração)
         | Comunicação de Extinção (sem_credito)
    06 - Ofício - Comunicação ao Emitente da Garantia             (unilateral com garantia – art. 137, § 4º)
    07 - Ofício - Comprovação das Verbas Rescisórias               (DEMO)
    08 - Despacho Decisório                                       (unilateral)
    09 - Ofício - Notificação da Decisão                          (unilateral)
    10 - Termo de Rescisão (MINUTA para a CJU)                     (sempre)
    11 - Extrato e roteiro do Contratos.gov.br                    (sempre)

Regras: RADA-e Manual I (itens 4.1.24–4.1.26, 4.2.29–4.2.37, 4.2.40, 4.3.23–4.3.31, 4.4.5–4.4.32), Lei 14.133/2021
(arts. 90 §7º, 100, 104, 106, 121, 137–139, 155–158, 165, 168), Lei 8.666/1993 (arts. 58, 78–80, 87, 109),
ON AGU nº 98/2025 e 49/2014, Parecer nº 00029/2023/CGGP/DECOR/CGU/AGU, TCU (Acórdãos 845/2017, 2205/2016 e 3567/2014
– Plenário). Ver references/fundamentos-rescisao.md.
"""
import os
import sys
import zipfile
from datetime import date

import docs_comuns as dc

from scon_comum import (objeto_txt, artigo_om, assinaturas, brl, cabecalho_om, cabecalho_paginado, cargo_aci, cargo_dirigente,
                        cargo_od, carregar, clausula, data_assinatura, data_extenso, eh_14133, eh_demo, fdata,
                        fmt_brl, g, lei_nome, marcador, minuta, nome_contrato, novo_documento, numero_extenso,
                        oficio_externo, par, pdata, qualificacao_partes, recibo_entrega, salvar, somar_dias_uteis,
                        somar_meses, tabela, tabela_rotulo_valor, tem_garantia, titulo)

HOJE = date.today()

HIP_14133 = {
    "137_I": ("art. 137, inciso I", "não cumprimento ou cumprimento irregular de normas editalícias ou de cláusulas "
              "contratuais, de especificações, de projetos ou de prazos", "culpa"),
    "137_II": ("art. 137, inciso II", "desatendimento das determinações regulares emitidas pela autoridade designada "
               "para acompanhar e fiscalizar sua execução ou por autoridade superior", "culpa"),
    "137_III": ("art. 137, inciso III", "alteração social ou modificação da finalidade ou da estrutura da empresa que "
                "restrinja sua capacidade de concluir o contrato", "culpa"),
    "137_IV": ("art. 137, inciso IV", "decretação de falência ou de insolvência civil, dissolução da sociedade ou "
               "falecimento do contratado", "contratado"),
    "137_V": ("art. 137, inciso V", "caso fortuito ou força maior, regularmente comprovados, impeditivos da execução "
              "do contrato", "sem_culpa"),
    "137_VI": ("art. 137, inciso VI", "atraso na obtenção da licença ambiental, ou impossibilidade de obtê-la, ou "
               "alteração substancial do anteprojeto que dela resultar, ainda que obtida no prazo previsto", "administracao"),
    "137_VII": ("art. 137, inciso VII", "atraso na liberação das áreas sujeitas a desapropriação, a desocupação ou a "
                "servidão administrativa, ou impossibilidade de liberação dessas áreas", "administracao"),
    "137_VIII": ("art. 137, inciso VIII", "razões de interesse público, justificadas pela autoridade máxima do órgão ou "
                 "da entidade contratante", "administracao"),
    "137_IX": ("art. 137, inciso IX", "não cumprimento das obrigações relativas à reserva de cargos prevista em lei, bem "
               "como em outras normas específicas, para pessoa com deficiência, para reabilitado da Previdência Social "
               "ou para aprendiz", "culpa"),
}

HIP_8666 = {
    "78_I": ("art. 78, inciso I", "não cumprimento de cláusulas contratuais, especificações, projetos ou prazos", "culpa"),
    "78_II": ("art. 78, inciso II", "cumprimento irregular de cláusulas contratuais, especificações, projetos e prazos", "culpa"),
    "78_III": ("art. 78, inciso III", "lentidão do seu cumprimento, levando a Administração a comprovar a impossibilidade "
               "da conclusão da obra, do serviço ou do fornecimento, nos prazos estipulados", "culpa"),
    "78_IV": ("art. 78, inciso IV", "atraso injustificado no início da obra, serviço ou fornecimento", "culpa"),
    "78_V": ("art. 78, inciso V", "paralisação da obra, do serviço ou do fornecimento, sem justa causa e prévia "
             "comunicação à Administração", "culpa"),
    "78_VI": ("art. 78, inciso VI", "subcontratação total ou parcial do objeto, associação do contratado com outrem, "
              "cessão ou transferência, total ou parcial, bem como fusão, cisão ou incorporação, não admitidas no edital "
              "e no contrato", "culpa"),
    "78_VII": ("art. 78, inciso VII", "desatendimento das determinações regulares da autoridade designada para "
               "acompanhar e fiscalizar a sua execução, assim como as de seus superiores", "culpa"),
    "78_VIII": ("art. 78, inciso VIII", "cometimento reiterado de faltas na sua execução, anotadas na forma do § 1º do "
                "art. 67", "culpa"),
    "78_IX": ("art. 78, inciso IX", "decretação de falência ou instauração de insolvência civil", "contratado"),
    "78_X": ("art. 78, inciso X", "dissolução da sociedade ou falecimento do contratado", "contratado"),
    "78_XI": ("art. 78, inciso XI", "alteração social ou modificação da finalidade ou da estrutura da empresa, que "
              "prejudique a execução do contrato", "culpa"),
    "78_XII": ("art. 78, inciso XII", "razões de interesse público, de alta relevância e amplo conhecimento, "
               "justificadas e determinadas pela máxima autoridade da esfera administrativa a que está subordinado o "
               "contratante", "administracao"),
    "78_XVII": ("art. 78, inciso XVII", "ocorrência de caso fortuito ou de força maior, regularmente comprovada, "
                "impeditiva da execução do contrato", "sem_culpa"),
    "78_XVIII": ("art. 78, inciso XVIII", "descumprimento do disposto no inciso V do art. 27 (trabalho de menor)", "culpa"),
}

MOD_NOME = {"unilateral": "unilateral", "amigavel": "amigável", "sem_credito": "por ausência de crédito ou perda de vantajosidade"}
ORD = ["", "PRIMEIRA", "SEGUNDA", "TERCEIRA", "QUARTA", "QUINTA", "SEXTA", "SÉTIMA", "OITAVA", "NONA", "DÉCIMA",
       "DÉCIMA PRIMEIRA", "DÉCIMA SEGUNDA"]


# ============================================================================ cálculos e alertas

def r(d, k, padrao=None):
    return g(d, "rescisao." + k, padrao)


def hipoteses(d):
    tab = HIP_14133 if eh_14133(d) else HIP_8666
    return [(h, tab[h]) for h in (r(d, "hipoteses") or []) if h in tab]


def calcular(d):
    c = {"mod": r(d, "modalidade", "unilateral"), "l14": eh_14133(d)}
    v = d.get("valores", {})
    emp = []
    tot = {"empenhado": 0.0, "liquidado": 0.0, "pago": 0.0, "a_liquidar": 0.0, "exec_np": 0.0, "anular": 0.0}
    for e in d.get("empenhos", []):
        a_liq = round(float(e.get("empenhado", 0)) - float(e.get("liquidado", 0)), 2)
        exec_np = float(e.get("executado_nao_pago", 0))
        anular = round(max(0.0, a_liq - exec_np), 2)
        emp.append({**e, "a_liquidar": a_liq, "anular": anular})
        for k, val in (("empenhado", e.get("empenhado", 0)), ("liquidado", e.get("liquidado", 0)),
                       ("pago", e.get("pago", 0)), ("a_liquidar", a_liq), ("exec_np", exec_np), ("anular", anular)):
            tot[k] = round(tot[k] + float(val), 2)
    c["empenhos"], c["tot"] = emp, tot
    c["global"] = v.get("global_atualizado") or v.get("inicial")
    c["executado"], c["pago"] = v.get("executado"), v.get("pago")
    c["a_pagar"] = round((c["executado"] or 0) - (c["pago"] or 0), 2)
    # multas, prejuízos e indenizações
    debitos = sum(float(m.get("valor", 0)) for m in r(d, "multas_prejuizos", []) or [] if m.get("tipo") in ("multa", "prejuizo"))
    creditos_extra = sum(float(m.get("valor", 0)) for m in r(d, "multas_prejuizos", []) or [] if m.get("tipo") in ("indenizacao", "desmobilizacao"))
    c["debitos"] = round(debitos, 2)
    c["creditos"] = round(c["a_pagar"] + creditos_extra, 2)
    c["saldo"] = round(c["creditos"] - c["debitos"], 2)
    c["vig_ini"], c["vig_fim"] = pdata(g(d, "vigencia.inicio")), pdata(g(d, "vigencia.fim"))
    d["_data_fim_execucao"] = "data da rescisão (assinatura do termo)"
    # ---- condições (uma pergunta por condição, como no aditivo)
    c["cond"] = dc.condicoes(d, c["executado"], c["pago"], tot["exec_np"])
    hips = hipoteses(d)
    c["hips"] = hips
    tipos = {h[1][2] for h in hips}
    c["culpa"] = "culpa" in tipos
    c["sem_culpa_contratada"] = bool(tipos) and not ({"culpa", "contratado"} & tipos)
    # garantia
    gsit = g(d, "garantia.situacao")
    if not c["cond"]["garantia"]:
        c["gar"] = "nao_exigida"
    elif gsit and gsit != "auto":
        c["gar"] = gsit
    elif c["mod"] == "unilateral" and c["culpa"] and c["saldo"] < 0:
        c["gar"] = "executar"   # débitos maiores que os créditos retidos
    elif c["mod"] == "unilateral" and c["culpa"] and c["debitos"] > 0:
        c["gar"] = "reter"      # multa/prejuízo cobertos pela retenção de créditos; garantia fica até o PAAI
    elif c["cond"]["demo"] and not c["cond"]["verbas_ok"]:
        c["gar"] = "reter"
    else:
        c["gar"] = "liberar"
    # aniversário (art. 106, § 1º; ON AGU 98/2025)
    if c["mod"] == "sem_credito":
        base = pdata(r(d, "data_aniversario_base")) or c["vig_ini"]
        ref = pdata(r(d, "data_referencia")) or HOJE
        aniv = None
        if base:
            anos = ref.year - base.year
            aniv = somar_meses(base, 12 * max(anos, 1))
            while aniv <= ref:
                anos += 1
                aniv = somar_meses(base, 12 * anos)
        c["aniversario"] = pdata(r(d, "data_extincao")) or aniv
        c["prazo_ciencia"] = somar_meses(c["aniversario"], -2) if c["aniversario"] else None
        c["com_onus"] = bool(r(d, "com_onus"))
    # prazos
    c["prazo_defesa"] = int(r(d, "prazo_defesa_dias_uteis", 15 if c["l14"] else 5))
    c["prazo_recurso"] = 3 if c["l14"] else 5
    not_data = pdata(r(d, "notificacao.data_recebimento"))
    c["fim_defesa"] = somar_dias_uteis(not_data, c["prazo_defesa"]) if not_data else None

    al = []
    if c["vig_fim"] and c["vig_fim"] < HOJE:
        al.append(("🔴", f"A vigência terminou em {fdata(c['vig_fim'])}: não cabe mais rescisão. Encerrar o contrato (skill "
                         "de Encerramento) e, se houver inadimplemento, apurar em PAAI."))
    elif c["vig_fim"] and (c["vig_fim"] - HOJE).days <= 60:
        al.append(("🟡", f"A vigência termina em {fdata(c['vig_fim'])} ({(c['vig_fim'] - HOJE).days} dias). O termo precisa ser "
                         "assinado dentro da vigência (Manual I, item 4.2.31, “d”): conferir se dá tempo para defesa, CJU "
                         "e recurso."))
    if c["mod"] == "amigavel" and (c["culpa"] or r(d, "ha_inadimplemento")):
        al.append(("🔴", "Há inadimplemento da contratada: o TCU não admite rescisão amigável quando já configurada hipótese "
                         "de rescisão unilateral (Acórdãos 845/2017, 2205/2016 e 3567/2014 – Plenário). Usar a unilateral."))
    if c["mod"] == "unilateral" and not hips:
        al.append(("🔴", "Nenhuma hipótese legal marcada (art. 137 da Lei 14.133 / art. 78 da Lei 8.666)."))
    if c["mod"] == "unilateral" and any(h[1][2] == "administracao" for h in hips):
        al.append(("🟡", "Hipótese ligada à Administração (interesse público, licença, desapropriação): a contratada tem "
                         "direito a pagamentos até a data, devolução da garantia e, se a extinção decorrer de culpa exclusiva "
                         "da Administração, ressarcimento e desmobilização (art. 138, § 2º). Interesse público exige "
                         "justificativa da autoridade máxima do órgão: confirmar com a CJU quem assina."))
    if c["mod"] == "sem_credito":
        if not c["l14"]:
            al.append(("🔴", "Extinção por ausência de crédito/perda de vantajosidade (art. 106, III) só existe na Lei 14.133."))
        if c.get("prazo_ciencia") and not c["com_onus"] and (pdata(r(d, "data_ciencia")) or HOJE) > c["prazo_ciencia"]:
            al.append(("🟡", f"A ciência à contratada precisava ocorrer até {fdata(c['prazo_ciencia'])} para extinção sem ônus em "
                             f"{fdata(c['aniversario'])}. Opções: extinguir no aniversário seguinte ou antes, com ônus "
                             "(ON AGU 98/2025, itens III e VI; art. 138, § 2º)."))
        if not r(d, "elementos_objetivos"):
            al.append(("🔴", "Faltam os elementos objetivos e documentados da ausência de crédito ou da perda de "
                             "vantajosidade (ON AGU 98/2025, item II, “b”)."))
    if c["cond"]["garantia"] and c["mod"] == "unilateral":
        al.append(("🟡", "Notificar o emitente da garantia no início do processo (art. 137, § 4º, da Lei 14.133): ofício gerado."
                   if c["l14"] else "Comunicar a seguradora/fiador conforme as condições da apólice (expectativa de sinistro): ofício gerado."))
    if r(d, "consequencias.ocupacao"):
        al.append(("🟡", "Ocupação de local, instalações, equipamentos, material e pessoal exige autorização expressa do "
                         "Ministro de Estado (art. 139, § 2º, da Lei 14.133)."))
    if c["mod"] == "unilateral" and c["culpa"]:
        al.append(("🔵", "Sanções (multa, impedimento) em processo próprio – PAAI; impedimento e inidoneidade exigem comissão "
                         "de 2 ou mais servidores (art. 158) – Manual I, itens 4.4.9 e 4.4.25 a 4.4.32."))
    if c["mod"] == "unilateral" and c["l14"]:
        al.append(("🔵", "O recurso contra a extinção unilateral tem efeito suspensivo (art. 168): assinar o termo só depois "
                         "da decisão do recurso ou do fim do prazo de 3 dias úteis sem recurso."))
    if r(d, "plurianual_emaer"):
        al.append(("🟡", "Contrato plurianual ou de projeto/atividade do EMAER: comunicar a rescisão ao EMAER (Manual I, "
                         "item 4.2.36)."))
    if c["cond"]["demo"]:
        al.append(("🟡", "Dedicação exclusiva de mão de obra: exigir verbas rescisórias/realocação; reter garantia e "
                         "valores até a comprovação (IN 5/2017, arts. 64 e 65). Gerados a Lista de Verificação da empresa e o ofício de comprovação."))
    if c["saldo"] < 0 and c["mod"] == "unilateral":
        gv = float(g(d, "garantia.valor", 0) or 0)
        falta = round(-c["saldo"] - gv, 2)
        al.append(("🟡", f"Débitos maiores que os créditos em R$ {fmt_brl(-c['saldo'])}: executar a garantia"
                         + (f" e cobrar R$ {fmt_brl(falta)} restantes (GRU/inscrição em dívida ativa)" if falta > 0 else "")
                         + " (art. 139, III e IV; art. 156, § 8º)."))
    al.append(("🔵", "Todo termo de rescisão vai à CJU (não há parecer referencial): Manual I, item 4.2.30, e Parecer nº "
                     "00029/2023/CGGP/DECOR/CGU/AGU. O termo sai como MINUTA."))
    c["alertas"] = al
    return c


def _incisos(c):
    """'inciso I' / 'incisos I e II' / 'incisos I, II e VII' a partir das hipóteses marcadas."""
    nums = [h[0].split("_")[1] for h in c["hips"]]
    if not nums:
        return marcador("inciso")
    if len(nums) == 1:
        return "inciso " + nums[0]
    return "incisos " + ", ".join(nums[:-1]) + " e " + nums[-1]


def fund_termo(d, c):
    hips = _incisos(c)
    if c["mod"] == "amigavel":
        return ("art. 138, inciso II e § 1º, da Lei nº 14.133, de 1º de abril de 2021" if c["l14"]
                else "art. 79, inciso II e § 1º, da Lei nº 8.666, de 21 de junho de 1993")
    if c["mod"] == "sem_credito":
        return ("art. 106, inciso III e § 1º, da Lei nº 14.133, de 1º de abril de 2021, e na Orientação Normativa AGU "
                "nº 98, de 8 de agosto de 2025" + (", c/c o art. 138, § 2º, da mesma Lei" if c.get("com_onus") else ""))
    if c["l14"]:
        return (f"arts. 104, inciso II, 137, {hips}, 138, inciso I e § 1º, e 139 da Lei nº 14.133, de 1º de abril de 2021")
    return f"arts. 58, inciso II, 77, 78, {hips}, 79, inciso I e § 1º, e 80 da Lei nº 8.666, de 21 de junho de 1993"


def com_fund(d, c):
    """'nos arts. ...' ou 'no art. ...' – para 'com fundamento ...'."""
    f = fund_termo(d, c)
    return ("nos " if f.startswith("arts.") else "no ") + f


def lista_hipoteses_texto(c):
    return "; ".join(f"{h[1][0]} – “{h[1][1]}”" for h in c["hips"]) or marcador("hipótese legal")


# ============================================================================ 01 – Lista de Verificação

def montar_itens(d, c):
    """
    Itens da Lista na ordem do rito: (chave, texto, fundamento, gerador ou None, nome do arquivo).
    Condições (como no aditivo): executado e não pago; DEMO (+ verbas comprovadas, conta vinculada); garantia.
    Itens que não se aplicam saem e a numeração é refeita; os arquivos saem com o número do item.
    """
    m, l14 = c["mod"], c["l14"]
    cond = c["cond"]
    uni, ami, sc = m == "unilateral", m == "amigavel", m == "sem_credito"
    inic_adm = r(d, "iniciativa", "administracao") == "administracao"
    gmod = (g(d, "garantia.modalidade") or "").lower()
    evento = "rescisão" if m != "sem_credito" else "extinção"
    data_fim_txt = "da rescisão do contrato" if m != "sem_credito" else "da extinção do contrato"
    it = []

    def add(chave, texto, base, gerador=None, arquivo=None):
        it.append((chave, texto, base, gerador, arquivo))

    if uni and c["culpa"]:
        add("ocorrencias", "Registros das ocorrências e notificações prévias de não conformidade, com comprovante de recebimento",
            "Manual I, itens 4.4.5 e 4.4.12")
    if ami:
        if inic_adm:
            add("proposta", "Ofício de proposta de rescisão amigável à contratada",
                "Lei 14.133, art. 138, II" if l14 else "Lei 8.666, art. 79, II",
                lambda p, n: oficio_proposta_amigavel(d, c, p, n), "Oficio - Proposta de Rescisao Amigavel")
            add("anuencia", "Anuência formal da contratada", "Lei 14.133, art. 138, II" if l14 else "Lei 8.666, art. 79, II")
        else:
            add("pedido", "Pedido de rescisão apresentado pela contratada", "Lei 14.133, art. 138, II" if l14 else "Lei 8.666, art. 79, II")
    if sc:
        add("elementos", "Elementos objetivos da ausência de crédito (comunicação orçamentária) ou da perda de vantajosidade "
                         "(pesquisa de preços)", "ON AGU 98/2025, item II")
    add("parecer", "Parecer Técnico para Rescisão Contratual, aprovado pelo Ordenador de Despesas",
        "Manual I, itens 4.2.32 e 4.3.25, “c”", lambda p, n: parecer_tecnico(d, c, p, n), "Parecer Tecnico para Rescisao Contratual")
    add("balanco", "Relatório de Balanço Contratual (eventos cumpridos, pagamentos feitos e devidos, multas e indenizações)",
        "Cláusula de extinção do contrato (modelo AGU)", lambda p, n: balanco(d, c, p, n), "Relatorio de Balanco Contratual")
    # ---- condição: executado e não pago
    if cond["exec_np"]:
        add("exec_np", f"Relação dos serviços executados até a data da {evento} e não pagos (NF/medição, competência, NE, valor)",
            "Lei 4.320/1964, arts. 62 e 63",
            lambda p, n: dc.relacao_executado_nao_pago(d, cond, p, n, data_ref_txt=f"até a data da {evento}"),
            "Relacao de Servicos Executados e Nao Pagos")
    else:
        add("sem_pendencia", "Declaração de inexistência de serviços executados e não pagos", "Lei 4.320/1964, art. 63",
            lambda p, n: dc.declaracao_sem_pendencia(d, p, n, evento=evento), "Declaracao de Inexistencia de Pendencia de Pagamento")
    add("despacho_aut", "Despacho do Ordenador de Despesas que instaura o procedimento" if uni else
        "Despacho do Ordenador de Despesas que autoriza a rescisão",
        "Lei 14.133, art. 138, § 1º" if l14 else "Lei 8.666, art. 79, § 1º",
        lambda p, n: despacho_autorizacao(d, c, p, n), "Despacho de Instauracao" if uni else "Despacho de Autorizacao")
    if uni:
        add("notif_previa", f"Ofício de notificação prévia (intenção de rescindir; defesa em {c['prazo_defesa']} dias úteis) e "
                            "comprovante de recebimento (e-mail com confirmação, AR, recibo ou DOU)",
            ("Lei 14.133, art. 137, caput" if l14 else "Lei 8.666, art. 78, parágrafo único") + "; Manual I, 4.4.12 e 4.4.13",
            lambda p, n: oficio_notificacao_previa(d, c, p, n), "Oficio - Notificacao Previa de Rescisao")
        if cond["garantia"]:
            add("emitente", "Ofício de comunicação ao emitente da garantia (início do processo)",
                "Lei 14.133, art. 137, § 4º" if l14 else "Condições da apólice/carta-fiança",
                lambda p, n: oficio_emitente(d, c, p, n), "Oficio - Comunicacao ao Emitente da Garantia")
    if sc:
        add("comunic_106", "Ofício de comunicação da extinção com antecedência mínima de 2 meses do aniversário",
            "Lei 14.133, art. 106, § 1º; ON AGU 98/2025, item III",
            lambda p, n: oficio_comunicacao_106(d, c, p, n), "Oficio - Comunicacao de Extincao art 106")
    if uni:
        add("defesa", "Defesa prévia da contratada ou certidão de decurso do prazo sem manifestação", "Manual I, itens 4.4.27 e 4.4.30")
        add("analise_defesa", "Análise da defesa pelo gestor do contrato (complemento do Parecer Técnico)", "Manual I, item 4.4.28")
    add("minuta", "Minuta do Termo de Rescisão (gerada pelo fiscal) e manifestação jurídica específica da CJU",
        "Manual I, item 4.2.30; Parecer nº 00029/2023/CGGP/DECOR/CGU/AGU",
        lambda p, n: termo_rescisao(d, c, p, n),
        {"unilateral": "Termo de Rescisao Unilateral (MINUTA)", "amigavel": "Termo de Rescisao Amigavel (MINUTA)",
         "sem_credito": "Termo de Extincao art 106 (MINUTA)"}[m])
    if uni:
        add("decisao", "Despacho Decisório do Ordenador de Despesas", "Manual I, itens 4.4.30 e 4.4.31",
            lambda p, n: despacho_decisorio(d, c, p, n), "Despacho Decisorio")
        add("notif_decisao", f"Ofício de notificação da decisão (recurso em {c['prazo_recurso']} dias úteis) e comprovante",
            "Lei 14.133, arts. 165, I, “e”, e 168" if l14 else "Lei 8.666, art. 109, I, “e”",
            lambda p, n: oficio_decisao(d, c, p, n), "Oficio - Notificacao da Decisao")
        add("recurso", "Recurso e decisão (reconsideração ou autoridade superior), se houver",
            "Lei 14.133, art. 165, § 2º" if l14 else "Lei 8.666, art. 109, § 4º")
    add("termo", "Termo de Rescisão assinado pelo Ordenador de Despesas e pela contratada (data = assinatura, dentro da "
                 "vigência)", "Manual I, item 4.2.31")
    add("publicacao", "Termo de Extinção no Contratos.gov.br (Data Vig. Fim = data da rescisão), extrato no DOU"
        + (" e envio ao PNCP" if l14 else ""), "Manual I, item 4.2.33",
        lambda p, n: roteiro(d, c, p, n), "Extrato e roteiro do Contratos.gov.br")
    add("siafi", "Anulação dos saldos de empenho no SIAFI, apropriação e baixa na conta 8.1.2.3.1.02.01", "Manual I, item 4.2.34")
    add("siloms_portal", f"Registro da {evento} do contrato no SILOMS e no Portal da FAB", "Manual I, item 4.2.35")
    # ---- condição: executado e não pago (depois da rescisão)
    if cond["exec_np"]:
        add("pagamento", "Liquidação e pagamento das parcelas executadas" + (" – ou retenção até o limite dos prejuízos e multas"
                                                                          if uni and c["culpa"] else ""),
            ("Lei 14.133, art. 139, IV" if l14 else "Lei 8.666, art. 80, IV") if uni and c["culpa"] else "Lei 4.320/1964, art. 63")
    elif uni and c["culpa"]:
        add("retencao", "Retenção dos créditos até o limite dos prejuízos e das multas",
            "Lei 14.133, art. 139, IV" if l14 else "Lei 8.666, art. 80, IV")
    # ---- condição: DEMO (+ conta vinculada)
    if cond["demo"]:
        add("checklist_trab", "Lista de Verificação para liberação do saldo da Conta-Depósito Vinculada (documentos que a empresa "
                              "deve apresentar e conferência)" if cond["conta"] else
            "Lista de Verificação de comprovação das obrigações trabalhistas (documentos que a empresa deve apresentar)",
            "IN 5/2017, art. 64 e Anexo VIII-B, 2.1, “d”" + ("; Anexo XII" if cond["conta"] else ""),
            lambda p, n: dc.checklist_conta_vinculada(d, cond, p, n, evento=evento),
            "Lista de Verificacao - Liberacao da Conta Vinculada" if cond["conta"] else "Lista de Verificacao - Obrigacoes Trabalhistas")
        if not cond["verbas_ok"]:
            add("oficio_verbas", "Ofício à contratada solicitando a comprovação (com a Lista de Verificação anexa)",
                "IN 5/2017, arts. 64 e 65", lambda p, n: dc.oficio_verbas(d, cond, p, n, evento=evento),
                "Oficio - Comprovacao das Obrigacoes Trabalhistas")
        add("verbas", "Comprovantes entregues pela empresa e conferência pelo gestor do contrato",
            "IN 5/2017, Anexo VIII-B, 2.1, “d”; item 5")
        if cond["conta"]:
            if cond["verbas_ok"]:
                add("conta_banco", "Ofício ao banco autorizando a liberação do saldo da Conta-Depósito Vinculada e registro no "
                                   "Contratos.gov.br", "IN 5/2017, Anexo XII e Anexo XII-A",
                    lambda p, n: dc.oficio_banco_conta_vinculada(d, cond, p, n, evento=evento),
                    "Oficio ao Banco - Liberacao da Conta Vinculada")
            else:
                add("conta_retida", "Saldo da Conta-Depósito Vinculada mantido bloqueado até a comprovação (ou usado no pagamento "
                                    "direto aos trabalhadores)", "Lei 14.133, art. 121, § 3º; IN 5/2017, art. 65"
                    if l14 else "IN 5/2017, art. 65")
    # ---- condição: garantia
    if cond["garantia"]:
        if c["gar"] == "executar":
            gv = float(g(d, "garantia.valor", 0) or 0)
            valor = round(min(gv, -c["saldo"]), 2) if c["saldo"] < 0 else gv
            add("garantia_exec", "Ofício ao emitente – comunicação de sinistro / execução da garantia",
                "Lei 14.133, art. 139, III" if l14 else "Lei 8.666, art. 80, III",
                lambda p, n: dc.oficio_execucao_garantia(d, cond, p, n, valor), "Oficio ao Emitente - Execucao da Garantia")
        elif c["gar"] == "liberar":
            add("garantia_aut", "Autorização do Ordenador de Despesas para liberação da garantia",
                ("Lei 14.133, arts. 100 e 138, § 2º, I" if l14 else "Lei 8.666, art. 56, § 4º") + "; Manual I, item 4.1.25, “c”",
                lambda p, n: dc.autorizacao_garantia(d, cond, p, n, data_fim_txt), "Autorizacao de Liberacao da Garantia")
            add("garantia_of", "Ofício à contratada comunicando a liberação da garantia", "Manual I, item 4.1.25, “c”",
                lambda p, n: dc.oficio_garantia_contratada(d, cond, p, n, data_fim_txt), "Oficio - Liberacao da Garantia")
            if any(k in gmod for k in ("seguro", "fian", "cau", "dinheiro")):
                add("garantia_emit", "Ofício ao emitente da garantia – liberação", "Condições da garantia",
                    lambda p, n: dc.oficio_garantia_emitente(d, cond, p, n, data_fim_txt), "Oficio ao Emitente - Liberacao da Garantia")
        else:
            add("garantia_ret", "Retenção da garantia até a solução das pendências (PAAI/multas ou obrigações trabalhistas)",
                "Lei 14.133, arts. 139, III, e 156, § 8º" if l14 else "Lei 8.666, arts. 80, III, e 87, § 1º")
    if uni and c["culpa"]:
        add("paai", "Abertura de PAAI para as sanções cabíveis (autos próprios)", "Manual I, itens 4.4.25 a 4.4.32")
    if r(d, "plurianual_emaer"):
        add("emaer", "Comunicação ao EMAER (contrato plurianual ou projeto/atividade a cargo do EMAER)", "Manual I, item 4.2.36")
    add("continuidade", "Providência para a continuidade (convocação dos remanescentes, nova contratação ou justificativa)",
        "Lei 14.133, art. 90, § 7º" if l14 else "Lei 8.666, art. 24, XI; ON AGU 79/2023")
    add("relatorio_final", "Relatório Final no Contratos.gov.br (depois do Termo de Extinção"
        + (" e do último pagamento)" if cond["exec_np"] else ")"), "Decreto 11.246/2022, art. 21, VI")
    return fluxo_scon(it, evento)


# ---------------------------------------------------------------------------- fluxo fiscal → SCON (rev4)
# O fiscal (Gestor do Contrato) gera TODOS os documentos – inclusive a minuta do Termo de Rescisão –, monta o subprocesso e
# envia à Seção de Contratos. A SCON confere, encaminha a minuta à CJU e, estando tudo certo e assinado, retira os saldos
# (SILOMS e SIAFI) e registra a extinção nos sistemas (Contratos.gov.br e SILOMS).
RESP = {
    "ocorrencias": "Fiscal", "proposta": "Fiscal / OD", "anuencia": "Empresa", "pedido": "Empresa", "elementos": "Fiscal",
    "parecer": "Fiscal / OD", "balanco": "Fiscal", "exec_np": "Fiscal", "sem_pendencia": "Fiscal", "despacho_aut": "OD",
    "notif_previa": "Fiscal / OD", "emitente": "Fiscal / OD", "comunic_106": "Fiscal / OD", "defesa": "Empresa",
    "analise_defesa": "Fiscal", "subprocesso": "Fiscal", "conferencia_scon": "SCON", "minuta": "Fiscal / SCON",
    "decisao": "OD", "notif_decisao": "Fiscal / OD", "recurso": "Empresa / OD", "termo": "OD / Empresa",
    "pagamento": "Setor Financeiro", "retencao": "Setor Financeiro", "checklist_trab": "Fiscal", "oficio_verbas": "Fiscal / OD",
    "verbas": "Empresa / Fiscal", "conta_banco": "Fiscal / Setor Financeiro", "conta_retida": "Fiscal",
    "garantia_exec": "Fiscal / OD", "garantia_aut": "OD", "garantia_of": "Fiscal / OD", "garantia_emit": "Fiscal / OD",
    "garantia_ret": "Fiscal", "continuidade": "Fiscal", "publicacao": "SCON", "saldo_siloms": "SCON", "siafi": "SCON",
    "siloms_portal": "SCON", "relatorio_final": "SCON", "paai": "SCON", "emaer": "SCON",
}
ORDEM_SCON = ["publicacao", "saldo_siloms", "siafi", "siloms_portal", "relatorio_final", "paai", "emaer"]


def fluxo_scon(it, evento="rescisão"):
    """Reordena: rito (fiscal/OD) → subprocesso → conferência da SCON → minuta/CJU → decisão/termo → providências do
    fiscal → sistemas (SCON); põe o responsável."""
    por_chave = {x[0]: x for x in it}
    seq = []
    for x in it:
        if x[0] in ORDEM_SCON:
            continue
        if x[0] == "minuta":
            seq.append(("subprocesso", "Subprocesso montado pelo fiscal com a documentação acima e a minuta do Termo, enviado "
                        "à Seção de Contratos", "Rotina SCON/GAP-MN", None, None))
            seq.append(("conferencia_scon", "Conferência pela Seção de Contratos (havendo pendência, devolve ao fiscal) e envio "
                        "da minuta à CJU", "Manual I, item 4.2.30", None, None))
        seq.append(x)
    saldo = ("saldo_siloms", "Retirada do saldo remanescente do contrato no SILOMS", "Manual I, itens 4.2.34 e 4.2.35",
             None, None)
    cauda = []
    for k in ORDEM_SCON:
        if k in por_chave:
            cauda.append(por_chave[k])
            if k == "publicacao":
                cauda.append(saldo)
    if saldo not in cauda:
        cauda.insert(0, saldo)
    seq += cauda
    return [(ch, texto, RESP.get(ch, "Fiscal"), base, ger, arq) for ch, texto, base, ger, arq in seq]


def lista_verificacao(d, c, itens, pasta, nome):
    doc = novo_documento()
    om = d.get("om_signataria", {})
    cond = c["cond"]
    cabecalho_om(doc, om)
    titulo(doc, f"LISTA DE VERIFICAÇÃO PARA RESCISÃO {MOD_NOME[c['mod']].upper()} DE CONTRATO", depois=8)
    sn = lambda b: "Sim" if b else "Não"
    tabela_rotulo_valor(doc, [
        ("OM responsável", (d.get("om_responsavel") or om).get("nome") or marcador("OM")),
        ("Processo (PAG)", d.get("pag") or marcador("PAG")),
        ("Contrato", nome_contrato(d)),
        ("Contratada", f"{g(d, 'contratada.razao_social') or marcador('empresa')} – CNPJ {g(d, 'contratada.cnpj') or marcador('CNPJ')}"),
        ("Regime legal", lei_nome(d, curta=False)),
        ("Vigência atual", f"{fdata(c['vig_ini'])} a {fdata(c['vig_fim'])}"),
        ("Fundamento", fund_termo(d, c)),
        ("Condições", f"Executado e não pago: {sn(cond['exec_np'])} · DEMO: {sn(cond['demo'])}"
                      + (f" (verbas comprovadas: {sn(cond['verbas_ok'])}; conta vinculada: {sn(cond['conta'])})" if cond["demo"] else "")
                      + f" · Garantia: {sn(cond['garantia'])}"
                      + ({"executar": " (executar)", "liberar": " (liberar)", "reter": " (reter)"}.get(c["gar"], ""))),
    ])
    sit = d.get("lista", {}) or {}
    linhas, nao = [], []
    for n, (ch, texto, resp, base, ger, _arq) in enumerate(itens, 1):
        val = sit.get(ch, None)
        if val is False:
            nao.append(f"item {n} – {(d.get('nao_anexados') or {}).get(ch, marcador('justificativa'))}")
        linhas.append([str(n), texto + (f" (modelo gerado – arquivo {n:02d})" if ger else ""), resp, base,
                       "X" if val is True else "", "X" if val is False else ""])
    tabela(doc, ["Nº", "Documento / providência", "Responsável", "Fundamento", "SIM", "NÃO"], linhas,
           [0.9, 7.6, 2.4, 3.9, 1.1, 1.1], size=8.5, alinhar=["c", "e", "c", "e", "c", "c"])
    par(doc, "Fluxo: o fiscal gera os documentos (inclusive a minuta do Termo), monta o subprocesso e envia à Seção de "
             "Contratos; a SCON confere, encaminha a minuta à CJU e, estando tudo certo e assinado, retira os saldos no SILOMS e "
             "no SIAFI e registra a extinção no Contratos.gov.br e no SILOMS.", size=8, italic=True, depois=4)
    if c["mod"] == "unilateral":
        par(doc, "Controle de prazos", bold=True, depois=2, manter=True)
        tabela(doc, ["Etapa", "Prazo", "Data"], [
            ["Defesa prévia", f"{c['prazo_defesa']} dias úteis do recebimento da notificação",
             fdata(c["fim_defesa"]) if c["fim_defesa"] else "informar a data de recebimento"],
            ["Recurso da decisão", f"{c['prazo_recurso']} dias úteis da intimação"
             + (" – efeito suspensivo (art. 168)" if c["l14"] else ""), "—"],
            ["Reconsideração / decisão superior", "3 e 10 dias úteis (art. 165, § 2º)" if c["l14"]
             else "5 e 5 dias úteis (art. 109, § 4º)", "—"],
            ["Assinatura do termo", "dentro da vigência", f"até {fdata(c['vig_fim'])}"],
        ], [5.0, 8.0, 4.0], size=9, alinhar=["e", "e", "c"])
    obs = nao + [t for cor, t in c["alertas"] if cor == "🔴"]
    if d.get("observacao"):
        obs.append(d["observacao"])
    par(doc, "Observação: " + ("; ".join(obs) + "." if obs else "não há."), size=10, depois=4, manter=True)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato", cargo_aci(om)], colunas=2)
    return salvar(doc, pasta, nome)


# ============================================================================ 02 – Parecer Técnico

def parecer_tecnico(d, c, pasta, nome=None):
    doc = novo_documento()
    om = d.get("om_signataria", {})
    cabecalho_om(doc, om)
    titulo(doc, f"PARECER TÉCNICO Nº {r(d, 'parecer_numero') or marcador('nº')} – RESCISÃO CONTRATUAL", depois=6)
    par(doc, f"**Processo nº:** {d.get('pag') or marcador('PAG')}", depois=0)
    par(doc, f"**Assunto:** Rescisão {MOD_NOME[c['mod']]} do {nome_contrato(d)}.", depois=0)
    refs = [n.get("documento") for n in r(d, "notificacoes_previas", []) or []]
    if refs:
        par(doc, f"**Referência:** {'; '.join(refs)}.", depois=8)
    else:
        par(doc, "", depois=4)
    ct = d.get("contratada", {})
    n = 0

    def item(t):
        nonlocal n
        n += 1
        par(doc, f"{n}. {t}", depois=4)

    item(f"**Contrato:** {nome_contrato(d)}.")
    item(f"**OM contratante:** {om.get('nome') or marcador('OM')} (UG {om.get('ug') or marcador('UG')}).")
    item(f"**Contratada:** {ct.get('razao_social') or marcador('empresa')}, CNPJ {ct.get('cnpj') or marcador('CNPJ')}.")
    item(f"**Objeto:** {d.get('objeto') or marcador('objeto')}.")
    item(f"**Vigência atual:** {fdata(c['vig_ini'])} a {fdata(c['vig_fim'])}. **Valor global atualizado:** {brl(c['global'])}.")
    item(f"**Modalidade e fundamento legal:** rescisão {MOD_NOME[c['mod']]}, com fundamento {com_fund(d, c)}.")
    # Fatos / motivação
    n += 1
    par(doc, f"{n}. **Dos fatos e da motivação:**", depois=2, manter=True)
    fatos = r(d, "fatos", []) or [marcador("descrever os fatos, com datas e documentos")]
    for i, f in enumerate(fatos):
        par(doc, f"{chr(97 + i)}) {f}", recuo_esq=0.8, depois=2)
    if c["mod"] == "unilateral":
        par(doc, f"Os fatos acima enquadram-se em: {lista_hipoteses_texto(c)}.", recuo_esq=0.8, depois=2)
        cls = r(d, "clausulas_descumpridas") or []
        if cls:
            par(doc, f"Cláusulas descumpridas: {'; '.join(cls)}.", recuo_esq=0.8, depois=4)
    elif c["mod"] == "amigavel":
        par(doc, f"Interesse da Administração: {r(d, 'interesse_administracao') or marcador('demonstrar a conveniência')}. "
                 "Não há, nos autos, hipótese de rescisão unilateral por culpa da contratada configurada.",
            recuo_esq=0.8, depois=4)
    else:
        par(doc, f"Elementos objetivos: {r(d, 'elementos_objetivos') or marcador('comunicação orçamentária / pesquisa de preços')}. "
                 f"Data de aniversário: {fdata(c.get('aniversario'))}; ciência mínima até {fdata(c.get('prazo_ciencia'))} "
                 f"(art. 106, § 1º). Extinção {'com' if c.get('com_onus') else 'sem'} ônus para a Administração.",
            recuo_esq=0.8, depois=4)
    # notificações e defesa
    if c["mod"] == "unilateral":
        n += 1
        par(doc, f"{n}. **Das notificações e da defesa:**", depois=2, manter=True)
        for i, nt in enumerate(r(d, "notificacoes_previas", []) or []):
            par(doc, f"{chr(97 + i)}) {nt.get('documento')}, de {nt.get('data')}: {nt.get('resumo')}", recuo_esq=0.8, depois=2)
        dfs = r(d, "defesa") or {}
        if dfs.get("apresentada"):
            par(doc, f"A contratada apresentou defesa prévia em {dfs.get('data')}, alegando, em síntese: {dfs.get('resumo')}. "
                     f"Análise do gestor do contrato: {dfs.get('analise') or marcador('análise das alegações')}.",
                recuo_esq=0.8, depois=4)
        elif dfs.get("apresentada") is False:
            par(doc, "Decorrido o prazo, a contratada não apresentou defesa (certidão nos autos). O silêncio não implica "
                     "reconhecimento dos fatos (Manual I, item 4.4.27), razão pela qual a análise se baseia nas provas dos autos.",
                recuo_esq=0.8, depois=4)
        else:
            par(doc, f"A defesa prévia será solicitada com prazo de {c['prazo_defesa']} dias úteis e analisada em "
                     "complemento a este parecer.", recuo_esq=0.8, depois=4)
    # balanço
    item(f"**Do balanço contratual:** executado {brl(c['executado'])}; pago {brl(c['pago'])}; a pagar "
         f"{brl(c['a_pagar'])}; multas e prejuízos {brl(c['debitos'])}; saldo apurado {brl(abs(c['saldo']))} {'a favor da contratada' if c['saldo'] >= 0 else 'a favor da Administração'} "
         "(Relatório de Balanço Contratual anexo).")
    # consequências
    cons = []
    gtxt = {"executar": "execução da garantia contratual", "reter": "retenção da garantia até a solução das pendências",
            "liberar": "liberação da garantia", "nao_exigida": None}[c["gar"]]
    if gtxt:
        cons.append(gtxt)
    if c["mod"] == "unilateral" and c["culpa"]:
        cons.append("retenção dos créditos até o limite dos prejuízos e das multas")
        cons.append("abertura de PAAI para aplicação das sanções cabíveis, em autos próprios")
    if r(d, "consequencias.assuncao_objeto"):
        cons.append("assunção imediata do objeto no estado e local em que se encontrar")
    if r(d, "consequencias.ocupacao"):
        cons.append("ocupação provisória de local, instalações, equipamentos, material e pessoal (depende de autorização do Ministro de Estado)")
    if r(d, "indenizacao_devida"):
        cons.append("ressarcimento à contratada dos prejuízos comprovados e do custo de desmobilização (art. 138, § 2º)")
    item("**Das consequências propostas:** " + ("; ".join(cons) if cons else "não há") + ".")
    item(f"**Da continuidade:** {r(d, 'continuidade') or marcador('convocação dos remanescentes (art. 90, § 7º) / nova licitação / não há necessidade')}.")
    item(f"**Conclusão:** diante do exposto, o gestor do contrato manifesta-se favoravelmente à rescisão {MOD_NOME[c['mod']]} do "
         f"{nome_contrato(d)}, com efeitos a partir da assinatura do respectivo termo, e às medidas indicadas no item anterior, "
         "submetendo o presente parecer à apreciação do Ordenador de Despesas e a minuta do termo à Consultoria Jurídica da União.")
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    par(doc, "Aprovo o presente Parecer Técnico.", bold=True, align="c", antes=10, depois=0, manter=True)
    assinaturas(doc, [cargo_od(om)])
    return salvar(doc, pasta, nome or "02 - Parecer Tecnico para Rescisao Contratual.docx")


# ============================================================================ 03 – Balanço

def balanco(d, c, pasta, nome=None):
    doc = novo_documento()
    cabecalho_om(doc, d.get("om_signataria", {}))
    titulo(doc, "RELATÓRIO DE BALANÇO CONTRATUAL PARA RESCISÃO", depois=4)
    par(doc, f"{nome_contrato(d)} – PAG {d.get('pag') or marcador('PAG')}", align="c", depois=6)
    par(doc, "Relatório indicativo que precede o termo de rescisão: balanço dos eventos contratuais já cumpridos ou "
             "parcialmente cumpridos, relação dos pagamentos já efetuados e ainda devidos, e indenizações e multas.",
        size=9, italic=True, depois=6)
    clausula(doc, "1. EVENTOS CONTRATUAIS")
    ev = r(d, "eventos", []) or []
    tabela(doc, ["Evento / item", "Previsto", "Executado", "Situação"],
           [[e.get("evento"), e.get("previsto"), e.get("executado"), e.get("situacao")] for e in ev] or
           [[marcador("item/etapa"), "", "", ""]], [6.5, 3.5, 3.5, 3.5], size=9, alinhar=["e", "c", "c", "e"])
    clausula(doc, "2. PAGAMENTOS EFETUADOS E DEVIDOS")
    t = c["tot"]
    linhas = [[e.get("numero", ""), fmt_brl(e.get("empenhado")), fmt_brl(e.get("liquidado")), fmt_brl(e.get("pago")),
               fmt_brl(e.get("executado_nao_pago", 0)), fmt_brl(e.get("anular"))] for e in c["empenhos"]]
    linhas.append(["TOTAL", fmt_brl(t["empenhado"]), fmt_brl(t["liquidado"]), fmt_brl(t["pago"]), fmt_brl(t["exec_np"]),
                   fmt_brl(t["anular"])])
    tabela(doc, ["Nota de Empenho", "Empenhado", "Liquidado", "Pago", "Executado não pago", "A anular"], linhas,
           [3.2, 2.8, 2.8, 2.8, 2.8, 2.6], size=8, negrito_ultima=True, alinhar=["e", "d", "d", "d", "d", "d"])
    clausula(doc, "3. MULTAS, PREJUÍZOS E INDENIZAÇÕES")
    mp = r(d, "multas_prejuizos", []) or []
    rot = {"multa": "Multa", "prejuizo": "Prejuízo à Administração", "indenizacao": "Indenização à contratada",
           "desmobilizacao": "Custo de desmobilização"}
    tabela(doc, ["Tipo", "Descrição / fundamento", "Situação", "Valor (R$)"],
           [[rot.get(m.get("tipo"), m.get("tipo")), m.get("descricao", ""), m.get("situacao", ""), fmt_brl(m.get("valor"))] for m in mp]
           or [["—", "não há", "—", "0,00"]], [3.5, 7.5, 3.0, 3.0], size=9, alinhar=["e", "e", "c", "d"])
    clausula(doc, "4. GARANTIA CONTRATUAL")
    gar = d.get("garantia") or {}
    if c["cond"]["garantia"]:
        par(doc, f"Modalidade: {gar.get('modalidade')}; valor: R$ {fmt_brl(gar.get('valor'))}; emitente: "
                 f"{gar.get('emitente') or '—'}; documento: {gar.get('apolice') or '—'}; validade: {gar.get('validade') or marcador('validade')}. "
                 f"Situação proposta: **{ {'executar': 'executar', 'reter': 'reter', 'liberar': 'liberar'}[c['gar']] }**.")
    else:
        par(doc, "Não houve exigência de garantia contratual.")
    clausula(doc, "5. RESULTADO")
    tabela_rotulo_valor(doc, [
        ("(A) Créditos da contratada (executado não pago + indenizações)", f"R$ {fmt_brl(c['creditos'])}"),
        ("(B) Débitos da contratada (multas + prejuízos)", f"R$ {fmt_brl(c['debitos'])}"),
        ("(A − B) Saldo", f"R$ {fmt_brl(abs(c['saldo']))} – " + ("a pagar à contratada" if c["saldo"] >= 0 else
                                                          "a ressarcir pela contratada (garantia / cobrança)")),
    ], larguras=(10.5, 6.5))
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    return salvar(doc, pasta, nome or "03 - Relatorio de Balanco Contratual.docx")


# ============================================================================ despachos

def _despacho(doc, d, titulo_doc, numero, paragrafos, ref=None, decisorio=False):
    om = d.get("om_signataria", {})
    par(doc, f"MINISTÉRIO DA DEFESA - COMANDO DA AERONÁUTICA - {(om.get('nome') or marcador('OM')).upper()}",
        bold=True, align="c", size=10, depois=2)
    data_txt = marcador("d de mês de aaaa")
    if decisorio:
        titulo(doc, f"{titulo_doc} Nº {numero or marcador('nº')}/{marcador('SETOR')}/{marcador('nº de ordem')}", antes=6, depois=2)
        par(doc, f"{om.get('cidade', 'Manaus')}, {data_txt}.", align="d", depois=4)
        par(doc, f"(Proc nº {d.get('pag') or marcador('NUP')}" + (f" - Ref {ref}" if ref else "") + ")", align="c", depois=10)
    else:
        par(doc, f"(Proc nº {d.get('pag') or marcador('NUP')}" + (f" - Ref {ref}" if ref else "") + ")", align="c", depois=6)
        titulo(doc, titulo_doc, depois=2)
        par(doc, f"Nº {numero or marcador('nº')}/{marcador('SETOR')}/{marcador('nº de ordem')}\t\t\t\t"
                 f"{om.get('cidade', 'Manaus')}, {data_txt}.", align="e", depois=8)
        par(doc, f"Do {cargo_od(om)}", align="e", depois=0)
        par(doc, "Ao Chefe da Seção de Contratos do GAP-MN", align="e", depois=10)
    for i, p in enumerate(paragrafos, 1):
        par(doc, p if decisorio else f"{i}. {p}", recuo=2.5, depois=6, manter=(i == len(paragrafos)))
    assinaturas(doc, [cargo_od(om)])


def despacho_autorizacao(d, c, pasta, nome=None):
    doc = novo_documento()
    nc = nome_contrato(d)
    pt = f"Parecer Técnico nº {r(d, 'parecer_numero') or marcador('nº')}"
    if c["mod"] == "unilateral":
        tit = "DESPACHO DE INSTAURAÇÃO"
        ps = [
            f"Trata o presente processo do {nc}, firmado com a empresa {g(d, 'contratada.razao_social') or marcador('empresa')}, "
            f"cujo objeto é {objeto_txt(d)}.",
            f"Considerando o {pt}, que relata {r(d, 'resumo_fatos') or marcador('resumo dos fatos')}, situação que se enquadra "
            f"no {lista_hipoteses_texto(c)}, AUTORIZO, com fundamento no "
            + ("art. 138, § 1º, da Lei nº 14.133, de 1º de abril de 2021" if c["l14"] else "art. 79, § 1º, da Lei nº 8.666, de 21 de junho de 1993")
            + ", a instauração do procedimento de rescisão unilateral do contrato, assegurados o contraditório e a ampla defesa.",
            "Determino à Seção de Contratos: a) notificar a contratada da intenção de rescindir, concedendo o prazo de "
            f"{numero_extenso(c['prazo_defesa'])} dias úteis para defesa prévia"
            + ("; b) comunicar o emitente da garantia contratual (art. 137, § 4º)" if c["cond"]["garantia"] and c["l14"] else
               ("; b) comunicar o emitente da garantia, conforme as condições da apólice" if c["cond"]["garantia"] else ""))
            + "; e c) juntar aos autos a defesa ou a certidão de decurso do prazo e devolver o processo ao gestor do contrato para "
              "análise.",
        ]
    else:
        tit = "DESPACHO DE AUTORIZAÇÃO"
        if c["mod"] == "amigavel":
            base = ("art. 138, inciso II e § 1º, da Lei nº 14.133, de 1º de abril de 2021" if c["l14"]
                    else "art. 79, inciso II e § 1º, da Lei nº 8.666, de 21 de junho de 1993")
            motivo = r(d, "interesse_administracao") or marcador("motivo e conveniência para a Administração")
            corpo = (f"Considerando o {pt}, que demonstra o interesse da Administração ({motivo}) e a inexistência de "
                     "hipótese de rescisão unilateral por culpa da contratada, AUTORIZO, com fundamento no " + base +
                     ", a rescisão amigável do contrato, condicionada à aprovação da minuta do termo pela Consultoria "
                     "Jurídica da União.")
        else:
            corpo = (f"Considerando o {pt} e os elementos objetivos juntados aos autos "
                     f"({r(d, 'elementos_objetivos') or marcador('ausência de crédito / perda de vantajosidade')}), AUTORIZO, com "
                     "fundamento no art. 106, inciso III e § 1º, da Lei nº 14.133, de 1º de abril de 2021, e na Orientação "
                     f"Normativa AGU nº 98, de 8 de agosto de 2025, a extinção do contrato em {fdata(c.get('aniversario'))}, "
                     f"{'com' if c.get('com_onus') else 'sem'} ônus para a Administração, condicionada à aprovação da minuta "
                     "do termo pela Consultoria Jurídica da União.")
        ps = [f"Trata o presente processo do {nc}, firmado com a empresa {g(d, 'contratada.razao_social') or marcador('empresa')}.",
              corpo,
              "Determino à Seção de Contratos que providencie a minuta do Termo de Rescisão, o encaminhamento à CJU e, após a "
              "aprovação, a assinatura, a publicação e os registros no Contratos.gov.br, no SIAFI e no SILOMS."]
    _despacho(doc, d, tit, r(d, "despacho_numero"), ps, ref=pt)
    padrao = "04 - Despacho de Instauracao.docx" if c["mod"] == "unilateral" else "04 - Despacho de Autorizacao.docx"
    return salvar(doc, pasta, nome or padrao)


def despacho_decisorio(d, c, pasta, nome=None):
    doc = novo_documento()
    dfs = r(d, "defesa") or {}
    defesa_txt = (f"a defesa prévia apresentada em {dfs.get('data')}, cujas alegações ({dfs.get('resumo')}) não afastam os fatos, "
                  f"conforme a análise do gestor do contrato ({dfs.get('analise') or marcador('síntese da análise')})"
                  if dfs.get("apresentada") else "o decurso do prazo de defesa sem manifestação da contratada")
    cju = r(d, "manifestacao_cju") or marcador("nº da manifestação da CJU")
    texto = [
        f"DEFERIDA a proposta de rescisão unilateral do {nome_contrato(d)}, firmado com a empresa "
        f"{g(d, 'contratada.razao_social') or marcador('empresa')}, CNPJ {g(d, 'contratada.cnpj') or marcador('CNPJ')}, "
        f"com fundamento {com_fund(d, c)}, tendo em vista os fatos relatados no Parecer Técnico nº "
        f"{r(d, 'parecer_numero') or marcador('nº')} ({r(d, 'resumo_fatos') or marcador('resumo dos fatos')}), {defesa_txt}, e "
        f"a manifestação jurídica nº {cju}.",
        "Determino: a) a notificação da contratada desta decisão, com abertura do prazo de recurso de "
        f"{numero_extenso(c['prazo_recurso'])} dias úteis"
        + (", com efeito suspensivo (arts. 165, I, “e”, e 168 da Lei nº 14.133, de 2021)" if c["l14"] else
           " (art. 109, I, “e”, da Lei nº 8.666, de 1993)")
        + "; b) após a decisão do recurso ou o decurso do prazo, a assinatura do Termo de Rescisão e sua publicação; c) "
        + {"executar": "a execução da garantia contratual", "reter": "a retenção da garantia contratual",
           "liberar": "a liberação da garantia contratual", "nao_exigida": "o registro de que não há garantia"}[c["gar"]]
        + ("; d) a retenção dos créditos da contratada até o limite dos prejuízos e das multas; e e) a abertura de PAAI para "
           "apuração de responsabilidade, em autos próprios." if c["culpa"] else "."),
    ]
    _despacho(doc, d, "DESPACHO DECISÓRIO", r(d, "decisorio_numero"), texto,
              ref=f"Parecer Técnico nº {r(d, 'parecer_numero') or marcador('nº')}", decisorio=True)
    return salvar(doc, pasta, nome or "08 - Despacho Decisorio.docx")


# ============================================================================ ofícios

def oficio_notificacao_previa(d, c, pasta, nome=None):
    doc = novo_documento("oficio")
    om = d.get("om_signataria", {})
    a = artigo_om(om)
    nc = nome_contrato(d)
    fatos = r(d, "fatos", []) or [marcador("fato")]
    lista_fatos = "; ".join(f"{chr(97 + i)}) {f.rstrip('.')}" for i, f in enumerate(fatos))
    notifs = r(d, "notificacoes_previas", []) or []
    base_l = "arts. 104, II, 137 e 138, I, da Lei nº 14.133, de 1º de abril de 2021" if c["l14"] else \
        "arts. 58, II, 78 e 79, I, da Lei nº 8.666, de 21 de junho de 1993"
    end_prot = r(d, "endereco_protocolo") or (om.get("endereco_postal") or marcador("endereço do protocolo"))
    mail_prot = r(d, "email_protocolo") or om.get("email") or marcador("e-mail do protocolo")
    paras = [
        f"passo a tratar da notificação dessa empresa sobre a intenção desta Administração de rescindir unilateralmente o {nc}, "
        f"cujo objeto é {objeto_txt(d)}.",
        f"Sobre o tema, a fiscalização do contrato registrou as seguintes ocorrências: {lista_fatos}. Os fatos caracterizam descumprimento "
        f"contratual{(' (' + '; '.join(r(d, 'clausulas_descumpridas')) + ')') if r(d, 'clausulas_descumpridas') else ''} "
        f"e enquadram-se no {lista_hipoteses_texto(c)}.",
    ]
    if notifs:
        paras.append("Registro que essa empresa foi previamente notificada por meio de "
                     + "; ".join(f"{n_.get('documento')}, de {n_.get('data')}" for n_ in notifs)
                     + ", sem que as irregularidades fossem sanadas.")
    paras += [
        f"Desse modo, com fundamento nos {base_l}, e em respeito ao contraditório e à ampla defesa, concedo o prazo de "
        f"{numero_extenso(c['prazo_defesa'])} dias úteis, contados do recebimento desta notificação, para apresentação de defesa "
        "prévia, por escrito, assinada por sócio ou por representante legal constituído por procuração, que deverá ser juntada, "
        f"endereçada ao {cargo_od(om)}, no endereço {end_prot} ou pelo e-mail {mail_prot}.",
        "Informo que, confirmada a rescisão, poderão ser adotadas as medidas do "
        + ("art. 139 da Lei nº 14.133, de 2021" if c["l14"] else "art. 80 da Lei nº 8.666, de 1993")
        + ", entre elas a execução da garantia contratual e a retenção dos créditos decorrentes do contrato até o limite dos "
          "prejuízos causados à Administração e das multas aplicadas, sem prejuízo da apuração de responsabilidade e da aplicação "
          "das sanções previstas "
        + ("nos arts. 155 e 156 da mesma Lei" if c["l14"] else "nos arts. 86 e 87 da mesma Lei") + ", em processo próprio.",
        f"Informo, ainda, que o Processo nº {d.get('pag') or marcador('PAG')} está à disposição dessa empresa para vista na Seção "
        "de Contratos e que a falta de resposta não implica reconhecimento dos fatos nem renúncia ao direito de defesa, mas o "
        "processo seguirá com base nos elementos dos autos.",
    ]
    oficio_externo(doc, d, f"Notificação prévia de rescisão unilateral – {nc}.", paras)
    recibo_entrega(doc)
    return salvar(doc, pasta, nome or "05 - Oficio - Notificacao Previa de Rescisao.docx")


def oficio_proposta_amigavel(d, c, pasta, nome=None):
    doc = novo_documento("oficio")
    nc = nome_contrato(d)
    prazo = int(r(d, "prazo_resposta_dias_uteis", 5))
    paras = [
        f"passo a tratar da proposta de rescisão amigável do {nc}, cujo objeto é {objeto_txt(d)}.",
        "Sobre o tema, a Administração tem interesse na extinção consensual do contrato, nos termos do "
        + ("art. 138, inciso II, da Lei nº 14.133, de 1º de abril de 2021" if c["l14"] else "art. 79, inciso II, da Lei nº 8.666, de 21 de junho de 1993")
        + f", pelo seguinte motivo: {r(d, 'interesse_administracao') or marcador('motivo')}.",
        f"A proposta prevê a extinção na data de assinatura do termo, prevista para {r(d, 'data_prevista') or marcador('dd/mm/aaaa')}, "
        "com o pagamento dos serviços ou fornecimentos executados até essa data"
        + ((", a liberação da garantia após a verificação das obrigações" + (" trabalhistas" if c["cond"]["demo"] else ""))
           if c["cond"]["garantia"] else "")
        + ", sem indenização a qualquer título e com mútua quitação, ressalvadas as responsabilidades legais da contratada.",
        f"Assim, solicito que essa empresa manifeste, no prazo de {numero_extenso(prazo)} dias úteis, sua concordância ou "
        "discordância com a proposta, por escrito e assinada pelo representante legal.",
    ]
    oficio_externo(doc, d, f"Proposta de rescisão amigável – {nc}.", paras)
    return salvar(doc, pasta, nome or "05 - Oficio - Proposta de Rescisao Amigavel.docx")


def oficio_comunicacao_106(d, c, pasta, nome=None):
    doc = novo_documento("oficio")
    nc = nome_contrato(d)
    paras = [
        f"passo a tratar da extinção do {nc}, cujo objeto é {objeto_txt(d)}.",
        f"Sobre o tema, comunico que esta Administração extinguirá o contrato em {fdata(c.get('aniversario'))}, data de seu "
        "aniversário, com fundamento no art. 106, inciso III e § 1º, da Lei nº 14.133, de 1º de abril de 2021, e na Orientação "
        f"Normativa AGU nº 98, de 8 de agosto de 2025, em razão de {r(d, 'motivo_106') or marcador('ausência de créditos orçamentários / perda de vantajosidade')}.",
        "A presente comunicação observa a antecedência mínima de dois meses prevista no § 1º do art. 106 da mesma Lei"
        + (", e a extinção ocorrerá sem ônus para a Administração." if not c.get("com_onus") else
           ". Por ocorrer antes do aniversário, a extinção será com ônus, nos termos do art. 138, § 2º, da mesma Lei."),
        "Até a data da extinção, o contrato deve ser executado normalmente, e serão pagos os serviços ou fornecimentos executados "
        "até essa data.",
    ]
    oficio_externo(doc, d, f"Comunicação de extinção – {nc}.", paras)
    recibo_entrega(doc)
    return salvar(doc, pasta, nome or "05 - Oficio - Comunicacao de Extincao art 106.docx")


def oficio_emitente(d, c, pasta, nome=None):
    doc = novo_documento("oficio")
    gar = d.get("garantia") or {}
    nc = nome_contrato(d)
    ct = d.get("contratada", {})
    dest = [
        "A Sua Senhoria o Senhor",
        g(d, "garantia.responsavel_emitente") or marcador("NOME / setor de sinistros"),
        gar.get("emitente") or marcador("SEGURADORA / BANCO"),
        g(d, "garantia.endereco_emitente") or marcador("endereço"),
    ]
    paras = [
        f"passo a tratar da instauração de processo administrativo de apuração de descumprimento contratual, com vistas à "
        f"rescisão do {nc}, firmado com a empresa {ct.get('razao_social') or marcador('empresa')}, CNPJ {ct.get('cnpj') or marcador('CNPJ')}, "
        "tomadora da garantia emitida por essa instituição.",
        f"Sobre o tema, informo que a garantia contratual foi prestada na modalidade {gar.get('modalidade') or marcador('modalidade')}, "
        f"documento nº {gar.get('apolice') or marcador('nº')}, no valor de {brl(gar.get('valor'), maiuscula=True)}, com validade até "
        f"{gar.get('validade') or marcador('dd/mm/aaaa')}.",
        "A presente comunicação é feita "
        + ("nos termos do art. 137, § 4º, da Lei nº 14.133, de 1º de abril de 2021" if c["l14"] else "nos termos das condições da garantia")
        + ", para ciência e registro de expectativa de sinistro. Concluído o processo, essa instituição será informada da decisão e, "
          "se for o caso, do valor a ser indenizado.",
    ]
    oficio_externo(doc, d, f"Comunicação de instauração de processo – garantia do {nc}.", paras, destinatario=dest,
                   vocativo="Senhor Responsável,", tratamento="Senhor")
    return salvar(doc, pasta, nome or "06 - Oficio - Comunicacao ao Emitente da Garantia.docx")


def oficio_decisao(d, c, pasta, nome=None):
    doc = novo_documento("oficio")
    om = d.get("om_signataria", {})
    nc = nome_contrato(d)
    sup = r(d, "autoridade_superior") or ("Diretor de Administração da Aeronáutica" if om.get("sigla") in ("GAP-MN", "PAMN")
                                          else marcador("autoridade superior"))
    if c["l14"]:
        rec = (f"Dessa decisão cabe recurso no prazo de três dias úteis, contados do recebimento deste ofício (art. 165, inciso I, "
               f"alínea “e”, da Lei nº 14.133, de 2021), dirigido ao {cargo_od(om)}, que poderá reconsiderar a decisão em três "
               f"dias úteis ou encaminhá-lo ao {sup}, para decisão em dez dias úteis (art. 165, § 2º). O recurso tem efeito "
               "suspensivo (art. 168).")
    else:
        rec = (f"Dessa decisão cabe recurso no prazo de cinco dias úteis, contados do recebimento deste ofício (art. 109, inciso I, "
               f"alínea “e”, da Lei nº 8.666, de 1993), dirigido ao {sup} por intermédio do {cargo_od(om)}, que poderá "
               "reconsiderar a decisão no mesmo prazo (art. 109, § 4º).")
    cons = {"executar": "a execução da garantia contratual", "reter": "a retenção da garantia contratual",
            "liberar": "a liberação da garantia contratual após as verificações finais", "nao_exigida": None}[c["gar"]]
    paras = [
        f"passo a tratar da decisão proferida no processo de rescisão do {nc}.",
        f"Sobre o tema, comunico que, analisada {'a defesa prévia apresentada por essa empresa' if g(d, 'rescisao.defesa.apresentada') else 'a ausência de defesa no prazo concedido'}, "
        f"o {cargo_od(om)} decidiu rescindir unilateralmente o contrato, por meio do Despacho Decisório nº "
        f"{r(d, 'decisorio_numero') or marcador('nº')}, com fundamento {com_fund(d, c)}.",
        "Em decorrência, serão adotadas "
        + "; ".join(x for x in [cons, "a retenção dos créditos até o limite dos prejuízos e das multas" if c["culpa"] else None,
                                "a apuração de responsabilidade em processo próprio" if c["culpa"] else None] if x)
        + ", e os valores devidos pela execução até a data da rescisão serão apurados no balanço final.",
        rec,
    ]
    oficio_externo(doc, d, f"Decisão de rescisão unilateral – {nc}.", paras)
    recibo_entrega(doc)
    return salvar(doc, pasta, nome or "09 - Oficio - Notificacao da Decisao.docx")


# ============================================================================ 10 – Termo de Rescisão

def termo_rescisao(d, c, pasta, nome=None):
    doc = novo_documento()
    om = d.get("om_signataria", {})
    a = artigo_om(om)
    nc = nome_contrato(d)
    mod = c["mod"]
    palavra = "extinção" if mod == "sem_credito" else "rescisão"
    nome_termo = {"unilateral": "TERMO DE RESCISÃO UNILATERAL", "amigavel": "TERMO DE RESCISÃO AMIGÁVEL",
                  "sem_credito": "TERMO DE EXTINÇÃO"}[mod]
    cabecalho_paginado(doc, f"{nome_termo.title().replace(' De ', ' de ')} do {nc}")
    if r(d, "minuta", True):
        minuta(doc)
    cabecalho_om(doc, om)
    num = r(d, "numero_termo")
    titulo(doc, f"{nome_termo}{(' Nº ' + num) if num else ''}", size=12, depois=2)
    if c["l14"]:
        sub = {"unilateral": "(EXTINÇÃO POR ATO UNILATERAL DA ADMINISTRAÇÃO – LEI Nº 14.133, DE 2021)",
               "amigavel": "(EXTINÇÃO CONSENSUAL – LEI Nº 14.133, DE 2021)",
               "sem_credito": "(ART. 106, III, DA LEI Nº 14.133, DE 2021)"}[mod]
        par(doc, sub, align="c", size=9, depois=8)
    rel = "QUE FAZEM ENTRE SI" if mod == "amigavel" else "FIRMADO ENTRE"
    ementa = (f"{nome_termo} DO {nc.upper()}, {rel} A UNIÃO, POR INTERMÉDIO DO COMANDO DA AERONÁUTICA – "
              f"{(om.get('nome') or marcador('OM')).upper()}, E A EMPRESA {(g(d, 'contratada.razao_social') or marcador('EMPRESA')).upper()}.")
    par(doc, ementa, bold=True, align="just", recuo_esq=8.0, size=10, depois=10)
    c1, c2 = qualificacao_partes(d)
    par(doc, c1, depois=4)
    par(doc, c2, depois=8)
    pt = f"Parecer Técnico nº {r(d, 'parecer_numero') or marcador('nº')}"
    cju = f"manifestação jurídica nº {r(d, 'manifestacao_cju') or marcador('nº – CJU')}"
    if mod == "amigavel":
        par(doc, f"As partes acima qualificadas, tendo em vista o que consta no Processo nº {d.get('pag') or marcador('PAG')}, em "
                 f"especial o {pt}, o Despacho de Autorização nº {r(d, 'despacho_numero') or marcador('nº')} e a {cju}, resolvem, "
                 f"de comum acordo, celebrar o presente Termo de Rescisão Amigável do {nc}, com fundamento {com_fund(d, c)}, "
                 "mediante as cláusulas e condições a seguir.")
    elif mod == "unilateral":
        dfs = r(d, "defesa") or {}
        df_txt = (f"a defesa prévia apresentada pela CONTRATADA em {dfs.get('data')}" if dfs.get("apresentada")
                  else "o decurso do prazo de defesa sem manifestação da CONTRATADA")
        rec = r(d, "recurso_decisao")
        par(doc, f"A CONTRATANTE, tendo em vista o que consta no Processo nº {d.get('pag') or marcador('PAG')}, em especial o {pt}, "
                 f"a notificação prévia, {df_txt}, a {cju} e o Despacho Decisório nº {r(d, 'decisorio_numero') or marcador('nº')}"
                 + (f", mantido pela decisão do recurso ({rec})" if rec else "")
                 + f", RESOLVE RESCINDIR UNILATERALMENTE o {nc}, com fundamento {com_fund(d, c)}, mediante as cláusulas "
                   "e condições a seguir.")
    else:
        par(doc, f"A CONTRATANTE, tendo em vista o que consta no Processo nº {d.get('pag') or marcador('PAG')}, em especial o {pt}, "
                 f"a comunicação prévia à CONTRATADA, a {cju} e o Despacho de Autorização nº {r(d, 'despacho_numero') or marcador('nº')}, "
                 f"RESOLVE EXTINGUIR o {nc}, com fundamento {com_fund(d, c)}, mediante as cláusulas e condições a seguir.")
    k = 0

    def cl(t):
        nonlocal k
        k += 1
        clausula(doc, f"CLÁUSULA {ORD[k]} – {t}")
        return k

    n = cl("DO OBJETO")
    acao = {"unilateral": "a rescisão unilateral", "amigavel": "a rescisão amigável", "sem_credito": "a extinção antecipada"}[mod]
    par(doc, f"{n}.1. O presente Termo tem por objeto {acao} do {nc}, cujo objeto é {objeto_txt(d)}, "
             f"decorrente do {d.get('licitacao') or marcador('licitação')}.")
    n = cl("DA MOTIVAÇÃO")
    par(doc, f"{n}.1. {r(d, 'motivacao') or marcador('justificativa da rescisão, com remissão aos documentos do processo')}")
    if mod == "unilateral":
        par(doc, f"{n}.2. Os fatos enquadram-se no {lista_hipoteses_texto(c)}, tendo sido assegurados à CONTRATADA o contraditório e a "
                 "ampla defesa.")
    elif mod == "amigavel":
        par(doc, f"{n}.2. A rescisão atende ao interesse da Administração, conforme o {pt}, e não há nos autos hipótese de rescisão "
                 "unilateral por culpa da CONTRATADA.")
    else:
        par(doc, f"{n}.2. A extinção está fundamentada em elementos objetivos e documentados: {r(d, 'elementos_objetivos') or marcador('elementos')}.")
    n = cl(f"DA DATA DA {palavra.upper()}")
    if mod == "sem_credito" and not c.get("com_onus"):
        par(doc, f"{n}.1. A extinção produz efeitos na data de assinatura deste Termo, que coincide com a data de aniversário do "
                 f"contrato, {fdata(c.get('aniversario'))}, tendo a CONTRATADA sido cientificada em "
                 f"{r(d, 'data_ciencia') or marcador('dd/mm/aaaa')}, com a antecedência mínima de dois meses (art. 106, § 1º).")
    else:
        par(doc, f"{n}.1. A {palavra} produz efeitos a partir da data de assinatura deste Termo"
                 + (" pela CONTRATANTE" if mod != "amigavel" else "") + ".")
    n = cl("DO BALANÇO E DOS PAGAMENTOS")
    par(doc, f"{n}.1. Conforme o Relatório de Balanço Contratual, o valor executado até a data da {palavra} é de {brl(c['executado'])}, "
             f"dos quais {brl(c['pago'])} já foram pagos.")
    sub = 2
    if mod == "unilateral" and c["debitos"] > 0:
        par(doc, f"{n}.{sub}. Os valores devidos à CONTRATADA pela execução até a data da {palavra}, no montante de {brl(c['a_pagar'])}, "
                 f"ficam retidos até o limite dos prejuízos e das multas apurados, que somam {brl(c['debitos'])}, nos termos do "
                 + ("art. 139, IV, da Lei nº 14.133, de 2021." if c["l14"] else "art. 80, IV, da Lei nº 8.666, de 1993."))
    else:
        par(doc, f"{n}.{sub}. Serão pagos à CONTRATADA os valores devidos pela execução até a data da {palavra}, no montante de "
                 f"{brl(c['a_pagar'])}, após a regular liquidação.")
    sub += 1
    imprimiu = True
    if r(d, "indenizacao_devida") or (mod == "sem_credito" and c.get("com_onus")):
        ind = sum(float(m.get("valor", 0)) for m in r(d, "multas_prejuizos", []) or [] if m.get("tipo") in ("indenizacao", "desmobilizacao"))
        par(doc, f"{n}.{sub}. A CONTRATADA será ressarcida dos prejuízos regularmente comprovados e do custo de desmobilização, no "
                 f"valor de {brl(ind)}, nos termos do art. 138, § 2º, da Lei nº 14.133, de 2021.")
    elif mod in ("amigavel", "sem_credito"):
        par(doc, f"{n}.{sub}. A CONTRATADA não fará jus a indenização de qualquer natureza além dos valores previstos nesta cláusula.")
    else:
        imprimiu = False
    if imprimiu:
        sub += 1
    if c["tot"]["anular"] > 0:
        par(doc, f"{n}.{sub}. Os saldos de empenho não utilizados, no valor de {brl(c['tot']['anular'])}, serão anulados.")
    n = cl("DA GARANTIA CONTRATUAL")
    gar = d.get("garantia") or {}
    gdesc = f"prestada na modalidade {gar.get('modalidade') or marcador('modalidade')}, no valor de {brl(gar.get('valor'))}"
    if c["gar"] == "nao_exigida":
        par(doc, f"{n}.1. Não houve exigência de garantia contratual.")
    elif c["gar"] == "executar":
        par(doc, f"{n}.1. Fica a CONTRATANTE autorizada a executar a garantia contratual, {gdesc}, para ressarcimento dos prejuízos e "
                 "pagamento das multas" + (" e das verbas trabalhistas, fundiárias e previdenciárias" if c["cond"]["demo"] else "")
                 + (", nos termos do art. 139, III, da Lei nº 14.133, de 2021." if c["l14"] else ", nos termos do art. 80, III, da Lei nº 8.666, de 1993."))
    elif c["gar"] == "reter":
        par(doc, f"{n}.1. A garantia contratual, {gdesc}, permanece retida até a solução das pendências registradas no Relatório de "
                 "Balanço Contratual" + (" e a comprovação das verbas rescisórias" if c["cond"]["demo"] else "") + ".")
    else:
        par(doc, f"{n}.1. A garantia contratual, {gdesc}, será liberada à CONTRATADA"
                 + (" após a comprovação do pagamento das verbas rescisórias" if c["cond"]["demo"] else "")
                 + (", nos termos do art. 100 da Lei nº 14.133, de 2021." if c["l14"] else ", nos termos do art. 56, § 4º, da Lei nº 8.666, de 1993."))
    if c["cond"]["demo"]:
        n = cl("DAS OBRIGAÇÕES TRABALHISTAS")
        par(doc, f"{n}.1. A CONTRATADA deverá comprovar o pagamento das verbas rescisórias dos empregados alocados ou a sua realocação "
                 "sem interrupção dos contratos de trabalho; até a comprovação, ficam retidos a garantia e os valores devidos, que "
                 "poderão ser utilizados para o pagamento direto aos trabalhadores (IN SEGES/MP nº 5, de 2017, arts. 64 e 65).")
        if g(d, "demo.conta_vinculada.existe"):
            par(doc, f"{n}.2. O saldo da Conta-Depósito Vinculada será liberado após essa comprovação.")
    n = cl("DAS SANÇÕES E RESSALVAS" if mod == "unilateral" else "DAS RESSALVAS")
    sub = 1
    if mod == "unilateral" and c["culpa"]:
        par(doc, f"{n}.{sub}. A rescisão não afasta a apuração de responsabilidade e a aplicação das sanções previstas "
                 + ("nos arts. 155 e 156 da Lei nº 14.133, de 2021" if c["l14"] else "nos arts. 86 e 87 da Lei nº 8.666, de 1993")
                 + ", em processo próprio, assegurados o contraditório e a ampla defesa.")
        sub += 1
    if r(d, "consequencias.assuncao_objeto") or r(d, "consequencias.ocupacao"):
        med = []
        if r(d, "consequencias.assuncao_objeto"):
            med.append("a assunção imediata do objeto, no estado e local em que se encontrar")
        if r(d, "consequencias.ocupacao"):
            med.append("a ocupação e utilização do local, das instalações, dos equipamentos, do material e do pessoal necessários à "
                       "continuidade, mediante autorização expressa do Ministro de Estado")
        par(doc, f"{n}.{sub}. Ficam determinadas " + " e ".join(med)
            + (" (art. 139, I e II, e § 2º, da Lei nº 14.133, de 2021)." if c["l14"] else " (art. 80, I e II, da Lei nº 8.666, de 1993)."))
        sub += 1
    par(doc, f"{n}.{sub}. A {palavra} não exime a CONTRATADA da responsabilidade por vícios ocultos, pela garantia legal ou contratual "
             "do objeto, por danos causados à Administração ou a terceiros, nem pelas obrigações trabalhistas, previdenciárias e "
             "fiscais decorrentes da execução.")
    if mod == "amigavel" and r(d, "quitacao_mutua", True):
        n = cl("DA QUITAÇÃO")
        par(doc, f"{n}.1. Cumpridas as obrigações previstas neste Termo, as partes dão-se mútua quitação quanto às obrigações decorrentes "
                 f"do contrato, ressalvado o disposto na Cláusula {ORD[n - 1].capitalize()}.")
    n = cl("DA PUBLICAÇÃO")
    if c["l14"]:
        par(doc, f"{n}.1. Incumbe à CONTRATANTE divulgar este Termo no Portal Nacional de Contratações Públicas e publicar o seu extrato "
                 "no Diário Oficial da União, por meio do Contratos.gov.br, e no sítio oficial do Comando da Aeronáutica.")
    else:
        par(doc, f"{n}.1. Incumbe à CONTRATANTE providenciar a publicação resumida deste Termo no Diário Oficial da União, por meio do "
                 "Contratos.gov.br, nos termos do art. 61, parágrafo único, da Lei nº 8.666, de 1993.")
    if mod == "amigavel":
        par(doc, "E, por estarem de acordo, as partes assinam o presente Termo, juntamente com as testemunhas abaixo.", manter=True)
    data_assinatura(doc, om.get("cidade", "Manaus"), f"{om.get('cidade', 'Manaus')}, data conforme assinatura digital.")
    if r(d, "assinaturas_padrao_ta"):
        esq = ["Gestor do Contrato", cargo_aci(om), cargo_od(om)]
    else:
        esq = [cargo_od(om)]
    if mod == "amigavel":
        rep = (g(d, "contratada.representante.nome") or marcador("NOME DO REPRESENTANTE")).upper()
        assinaturas(doc, esq[:1] + [(rep, "Representante da CONTRATADA")] + esq[1:], colunas=2)
    else:
        assinaturas(doc, esq, colunas=2 if len(esq) > 1 else 1)
    assinaturas(doc, ["Chefe da Seção de Contratos (Gerência Contratual)", "Gestor do Contrato"], colunas=2,
                titulo_bloco="TESTEMUNHAS:")
    padrao = {"unilateral": "10 - Termo de Rescisao Unilateral (MINUTA).docx", "amigavel": "10 - Termo de Rescisao Amigavel (MINUTA).docx",
            "sem_credito": "10 - Termo de Extincao art 106 (MINUTA).docx"}[mod]
    return salvar(doc, pasta, nome or padrao)


# ============================================================================ 11 – Extrato e roteiro

def roteiro(d, c, pasta, nome=None):
    doc = novo_documento()
    om = d.get("om_signataria", {})
    cabecalho_om(doc, om)
    titulo(doc, "EXTRATO E ROTEIRO DE LANÇAMENTO – CONTRATOS.GOV.BR", depois=6)
    nc = nome_contrato(d)
    ct = d.get("contratada", {})
    acao = {"unilateral": "Rescisão unilateral", "amigavel": "Rescisão amigável", "sem_credito": "Extinção antecipada (art. 106, III)"}[c["mod"]]
    clausula(doc, "1. TEXTO DO EXTRATO (campo “Observação” do Termo de Extinção)")
    par(doc, f"{acao} do {nc}. Contratante: {om.get('nome') or marcador('OM')} (UASG {om.get('ug') or marcador('UG')}). Contratada: "
             f"{ct.get('razao_social') or marcador('empresa')}, CNPJ {ct.get('cnpj') or marcador('CNPJ')}. Objeto do contrato: "
             f"{d.get('objeto') or marcador('objeto')}. Fundamento legal: {fund_termo(d, c)}. Processo: {d.get('pag') or marcador('PAG')}. "
             "Data da rescisão: data de assinatura do termo.", size=10)
    clausula(doc, "2. TERMO DE EXTINÇÃO (antigo “Termo de Rescisão”)")
    tabela(doc, ["Campo", "Preenchimento"], [
        ["Caminho", "Gestão Contratual > Contratos > pesquisar > engrenagem (Mais) > Termo de Extinção > Adicionar Termo de Extinção"],
        ["Observação", "texto do extrato (item 1)"],
        ["Número Processo", d.get("pag") or marcador("PAG")],
        ["Data Assinatura Extinção", "data da última assinatura do termo"],
        ["Data Publicação", "próximo dia útil (futuro) – cria a publicação no DOU automaticamente"],
        ["Data Vig. Fim", "data da rescisão (= data de assinatura)"],
        ["Salvar e voltar", "na tela Publicações, status “A PUBLICAR/PENDENTE”: clicar no ícone de envio; acompanhar até “PUBLICADO”"],
        ["Arquivos", "tipo “Termo Extinção”, vincular ao termo, PDF assinado, Restrito = Não"
                     + (" (segue para o PNCP)" if c["l14"] else "")],
    ], [4.5, 12.5], size=9, alinhar=["e", "e"])
    clausula(doc, "3. DEMAIS REGISTROS")
    for i, t in enumerate(x for x in [
        "SIAFI: apropriação do termo, anulação dos saldos de empenho e baixa do saldo na conta 8.1.2.3.1.02.01 (Manual I, item 4.2.34).",
        "SILOMS: registro do termo no módulo Aquisição; Portal da FAB: publicar o termo assinado (Manual I, item 4.2.35).",
        "EMAER: comunicar se o contrato for plurianual ou de projeto/atividade a cargo do EMAER (Manual I, item 4.2.36)."
        if r(d, "plurianual_emaer") else None,
        "Relatório Final (depois do Termo de Extinção e dos pagamentos): Data Encerramento = data da rescisão; objeto entregue "
        "em sua totalidade = Não; valores executado e pago do balanço; garantia = "
        + {"executar": "Não (executada – justificar)", "reter": "Não (retida – justificar)", "liberar": "Sim",
           "nao_exigida": "Não aplicável"}[c["gar"]]
        + "; necessidade atendida e grau de satisfação conforme o caso; consecução e lições aprendidas com o motivo da rescisão.",
    ] if x):
        par(doc, f"{chr(97 + i)}) {t}", recuo_esq=0.6, depois=3)
    return salvar(doc, pasta, nome or "11 - Extrato e roteiro do Contratos.gov.br.docx")


# ============================================================================ principal

def gerar(dados_json, pasta):
    d = carregar(dados_json)
    c = calcular(d)
    m = c["mod"]
    itens = montar_itens(d, c)
    os.makedirs(pasta, exist_ok=True)
    arq = [lista_verificacao(d, c, itens, pasta, "00 - Lista de Verificacao da Rescisao.docx")]
    for n, (_ch, _t, _r, _b, ger, nome) in enumerate(itens, 1):
        if ger:
            arq.append(ger(pasta, f"{n:02d} - {nome}.docx"))
    cond = c["cond"]
    resumo = [f"RESCISÃO {MOD_NOME[m].upper()} – {nome_contrato(d)} – PAG {d.get('pag')}", "",
              f"Condições: executado não pago={cond['exec_np']} | DEMO={cond['demo']} | verbas comprovadas={cond['verbas_ok']}"
              f" | conta vinculada={cond['conta']} | garantia={cond['garantia']} ({c['gar']})", ""]
    resumo += [f"{cor} {t}" for cor, t in c["alertas"]]
    if m == "sem_credito":
        resumo += ["", f"Aniversário: {fdata(c.get('aniversario'))} – ciência até {fdata(c.get('prazo_ciencia'))}."]
    resumo += ["", "Arquivos gerados (numerados pelo item da Lista):"] + ["  " + os.path.basename(a) for a in arq]
    caminho = os.path.join(pasta, "Resumo e alertas.txt")
    with open(caminho, "w", encoding="utf-8") as f:
        f.write("\n".join(resumo) + "\n")
    nome_zip = os.path.join(pasta, f"Rescisao CT {str(d.get('contrato', 'contrato')).replace('/', '-')}.zip")
    with zipfile.ZipFile(nome_zip, "w", zipfile.ZIP_DEFLATED) as z:
        for a in arq + [caminho]:
            z.write(a, os.path.basename(a))
    print("\n".join(resumo))
    return arq


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    gerar(sys.argv[1], sys.argv[2])
