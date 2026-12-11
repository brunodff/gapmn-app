# -*- coding: utf-8 -*-
"""
docs_comuns.py – condições e documentos condicionais compartilhados pelos kits de Encerramento e Rescisão
(SCON/GAP-MN). Mesma lógica da Automação-Aditivos: uma pergunta por condição; cada resposta liga ou desliga
itens da Lista de Verificação e os documentos gerados.

Condições (bloco "condicoes" do dados.json – se vier vazio, o kit deduz dos demais dados):
    demo                 – contrato com dedicação exclusiva de mão de obra?
    verbas_comprovadas   – (DEMO) a empresa já comprovou verbas rescisórias / realocação?
    conta_vinculada      – (DEMO) há Conta-Depósito Vinculada – bloqueada para movimentação?
    garantia             – o contrato exigiu garantia?
    executado_nao_pago   – há serviço executado (ou bem entregue) e ainda não pago?

Documentos daqui: Relação de serviços executados e não pagos · Declaração de inexistência de pendência de pagamento ·
Lista de Verificação para liberação da Conta-Depósito Vinculada (checklist da empresa) · Ofício de comprovação das
verbas rescisórias · Ofício ao banco (liberação do saldo da conta vinculada) · Autorização do OD para liberação da
garantia · Ofício à contratada (liberação da garantia) · Ofício ao emitente (liberação) · Ofício ao emitente
(execução da garantia / sinistro).
"""
from scon_comum import (artigo_om, assinaturas, brl, cabecalho_om, cargo_dirigente, cargo_od, data_assinatura, eh_14133,
                        eh_demo, fdata, fmt_brl, g, marcador, nome_contrato, novo_documento, numero_extenso,
                        oficio_externo, par, salvar, tabela, tabela_rotulo_valor, tem_garantia, titulo, clausula)


# ============================================================================ condições

def condicoes(d, executado, pago, exec_np_empenhos=0.0):
    """Resolve as 5 condições (resposta explícita vence a dedução) e aponta divergências."""
    cd = d.get("condicoes") or {}
    al = []

    def resp(chave, deduzido):
        v = cd.get(chave)
        return deduzido if v is None else bool(v)

    demo = resp("demo", eh_demo(d))
    verbas_ok = resp("verbas_comprovadas", bool(g(d, "demo.verbas_rescisorias_comprovadas"))) if demo else True
    conta = resp("conta_vinculada", bool(g(d, "demo.conta_vinculada.existe"))) if demo else False
    garantia = resp("garantia", tem_garantia(d))

    itens = g(d, "execucao.pendentes") or []
    soma_itens = round(sum(float(i.get("valor", 0)) for i in itens), 2)
    calc = round(max((executado or 0) - (pago or 0), 0.0), 2) if executado is not None and pago is not None else 0.0
    valor_np = soma_itens or calc or round(exec_np_empenhos, 2)
    exec_np = resp("executado_nao_pago", valor_np > 0)

    if cd.get("executado_nao_pago") is False and valor_np > 0:
        al.append(("🔴", f"Resposta “não há executado não pago”, mas os valores indicam R$ {fmt_brl(valor_np)} "
                         "(executado − pago). Conferir com o fiscal antes de gerar."))
    if exec_np and valor_np == 0:
        al.append(("🟡", "Marcado que há serviço executado e não pago, sem valor informado: preencher a relação de pendências."))
    if exec_np and soma_itens and calc and abs(soma_itens - calc) > 0.01:
        al.append(("🟡", f"A relação de pendências soma R$ {fmt_brl(soma_itens)}, mas executado − pago = R$ {fmt_brl(calc)}."))
    if cd.get("garantia") is True and not g(d, "garantia.valor"):
        al.append(("🟡", "Marcado que há garantia, mas faltam modalidade/valor/documento."))
    if conta and not g(d, "demo.conta_vinculada.conta"):
        al.append(("🟡", "Conta vinculada sem banco/agência/conta informados (vão como marcador no ofício ao banco)."))
    return {"demo": demo, "verbas_ok": verbas_ok, "conta": conta, "garantia": garantia, "exec_np": exec_np,
            "valor_np": valor_np, "itens_np": itens, "alertas": al}


# ============================================================================ executado e não pago

def relacao_executado_nao_pago(d, cond, pasta, nome, data_ref_txt="até a data do encerramento"):
    doc = novo_documento()
    cabecalho_om(doc, d.get("om_signataria", {}))
    titulo(doc, "RELAÇÃO DE SERVIÇOS EXECUTADOS (OU BENS ENTREGUES) E NÃO PAGOS", depois=4)
    par(doc, f"{nome_contrato(d)} – PAG {d.get('pag') or marcador('PAG')} – {g(d, 'contratada.razao_social') or marcador('empresa')}",
        align="c", depois=8)
    par(doc, f"O gestor do contrato relaciona abaixo as parcelas executadas {data_ref_txt} que ainda não foram pagas, para que o "
             "saldo correspondente permaneça empenhado até a liquidação e o pagamento (e seja inscrito em restos a pagar, se "
             "o pagamento passar para o exercício seguinte).")
    itens = cond["itens_np"] or [{"documento": marcador("NF / medição"), "competencia": marcador("mês/ano"),
                                  "valor": cond["valor_np"] or None, "ne": marcador("NE"), "situacao": marcador("atestada / em liquidação")}]
    linhas = [[i.get("documento", ""), i.get("competencia", ""), i.get("ne", ""), i.get("situacao", ""), fmt_brl(i.get("valor"))]
              for i in itens]
    linhas.append(["TOTAL", "", "", "", fmt_brl(cond["valor_np"])])
    tabela(doc, ["Documento (NF / medição)", "Competência", "Nota de Empenho", "Situação", "Valor (R$)"], linhas,
           [4.2, 2.6, 3.4, 3.8, 3.0], size=9, negrito_ultima=True, alinhar=["e", "c", "c", "e", "d"])
    par(doc, f"Total pendente de pagamento: {brl(cond['valor_np'])}.", bold=True, manter=True)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    return salvar(doc, pasta, nome)


def declaracao_sem_pendencia(d, pasta, nome, evento="encerramento"):
    doc = novo_documento()
    cabecalho_om(doc, d.get("om_signataria", {}))
    titulo(doc, "DECLARAÇÃO DE INEXISTÊNCIA DE PENDÊNCIA DE PAGAMENTO", depois=10)
    par(doc, f"Declaro, para fins de instrução do {evento} do {nome_contrato(d)}, firmado com a empresa "
             f"{g(d, 'contratada.razao_social') or marcador('empresa')}, CNPJ {g(d, 'contratada.cnpj') or marcador('CNPJ')}, que "
             "todos os serviços executados e/ou bens entregues foram atestados, liquidados e pagos, não havendo parcela executada "
             "pendente de pagamento, de modo que os saldos de empenho remanescentes podem ser anulados.", recuo=1.5, linhas=1.5)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    return salvar(doc, pasta, nome)


# ============================================================================ DEMO – checklist da conta vinculada

def checklist_conta_vinculada(d, cond, pasta, nome, evento="encerramento"):
    """
    Lista de Verificação que a EMPRESA deve cumprir para comprovar que está em dia com os empregados, condição para
    a Administração liberar o saldo da Conta-Depósito Vinculada (ou a garantia, quando não há conta vinculada).
    Base: IN SEGES/MP 5/2017, Anexo VIII-B, item 2.1, alíneas "b", "c" e "d", e item 5 (análise em 30 dias,
    prorrogáveis por 30); Anexo XII e Anexo XII-A (conta vinculada); arts. 64 e 65; Lei 14.133, art. 121, § 3º;
    CLT, art. 477, § 6º (prazo de 10 dias para pagar as verbas rescisórias).
    """
    doc = novo_documento()
    om = d.get("om_signataria", {})
    cv = g(d, "demo.conta_vinculada") or {}
    cabecalho_om(doc, om)
    if cond["conta"]:
        titulo(doc, "LISTA DE VERIFICAÇÃO PARA LIBERAÇÃO DO SALDO DA CONTA-DEPÓSITO VINCULADA", depois=2)
    else:
        titulo(doc, "LISTA DE VERIFICAÇÃO DE COMPROVAÇÃO DAS OBRIGAÇÕES TRABALHISTAS", depois=2)
    par(doc, "(documentos a apresentar pela CONTRATADA e conferência do gestor do contrato)", align="c", size=9, depois=8)
    pares = [
        ("Contrato / PAG", f"{nome_contrato(d)} – {d.get('pag') or marcador('PAG')}"),
        ("Contratada", f"{g(d, 'contratada.razao_social') or marcador('empresa')} – CNPJ {g(d, 'contratada.cnpj') or marcador('CNPJ')}"),
        ("Fim da execução", g(d, "_data_fim_execucao") or marcador("dd/mm/aaaa")),
    ]
    if cond["conta"]:
        pares.append(("Conta-Depósito Vinculada", f"{cv.get('banco') or marcador('banco')} – agência {cv.get('agencia') or marcador('agência')} – "
                                                  f"conta {cv.get('conta') or marcador('conta')} – saldo informado R$ {fmt_brl(cv.get('saldo'))}"))
    tabela_rotulo_valor(doc, pares)
    prazo = g(d, "demo.prazo_comprovacao_dias_uteis", 10)
    clausula(doc, "INSTRUÇÕES À CONTRATADA")
    for i, t in enumerate([
        f"Entregar os documentos em até {numero_extenso(prazo)} dias úteis do recebimento do ofício (ou no prazo do contrato, se "
        "diferente), em arquivo PDF legível, organizados na ordem desta lista e, na Parte B/C, por empregado.",
        "Cópias simples assinadas pelo representante legal; a Administração pode pedir os originais para conferência.",
        "Todos os empregados que atuaram no contrato devem constar da relação (item A2), como dispensados (Parte B) ou "
        "realocados (Parte C).",
        "Os valores da Conta-Depósito Vinculada só são liberados depois da conferência integral; sem a comprovação, o saldo "
        "continua bloqueado e pode ser usado para o pagamento direto aos trabalhadores (Lei nº 14.133, de 2021, art. 121, § 3º, "
        "e cláusula do contrato)." if cond["conta"] else
        "A garantia contratual e os valores devidos à empresa ficam retidos até a conferência integral (IN SEGES/MP nº 5, de "
        "2017, arts. 64 e 65).",
        "A Administração analisa os documentos em até 30 dias do recebimento, prorrogáveis por mais 30, justificadamente "
        "(IN SEGES/MP nº 5, de 2017, Anexo VIII-B, item 5).",
    ]):
        par(doc, f"{i + 1}. {t}", size=10, depois=2, recuo_esq=0.3)
    cab = ["Item", "Documento", "Base", "Entregue", "Conferido"]
    larg = [1.0, 9.0, 3.6, 1.7, 1.7]
    al = ["c", "e", "e", "c", "c"]
    clausula(doc, "PARTE A – DOCUMENTOS DA EMPRESA")
    a = [
        ("A1", "Ofício da empresa pedindo a liberação" + (" do saldo da conta vinculada, com os dados de conta corrente de mesma "
                                                          "titularidade (CNPJ do contrato)" if cond["conta"] else " da garantia") +
         ", assinado pelo representante legal (com procuração, se for o caso)", "–"),
        ("A2", "Relação nominal de todos os empregados que atuaram no contrato (nome, CPF, função, admissão), indicando "
               "dispensados e realocados", "Anexo VIII-B, 2.1"),
        ("A3", "Folha de pagamento analítica do último mês de execução e comprovantes de pagamento dos salários (contracheques "
               "assinados ou depósitos bancários)", "Anexo VIII-B, 2.1, “c.2” e “c.3”"),
        ("A4", "Comprovantes do recolhimento do INSS (DCTFWeb/DARF) e do FGTS (FGTS Digital) do último mês de execução",
         "Anexo VIII-B, 2.1, “b” e “d.2”"),
        ("A5", "Certidões válidas: Certidão de Débitos Relativos a Tributos Federais e à Dívida Ativa da União (inclui INSS), "
               "Certificado de Regularidade do FGTS (CRF) e Certidão Negativa de Débitos Trabalhistas (CNDT)",
         "Anexo VIII-B, 2.1, “b”"),
        ("A6", "Comprovantes do vale-transporte, vale-alimentação e demais benefícios da convenção coletiva do último mês",
         "Anexo VIII-B, 2.1, “c.4”"),
    ]
    tabela(doc, cab, [[i, t, b, "", ""] for i, t, b in a], larg, size=8, alinhar=al)
    clausula(doc, "PARTE B – PARA CADA EMPREGADO DISPENSADO")
    b = [
        ("B1", "Termo de Rescisão do Contrato de Trabalho (TRCT) assinado pelo empregado, homologado pelo sindicato quando a "
               "convenção coletiva exigir", "Anexo VIII-B, 2.1, “d.1”"),
        ("B2", "Comprovante do pagamento das verbas rescisórias (saldo de salário, aviso prévio, férias vencidas e proporcionais "
               "+ 1/3, 13º proporcional) em até 10 dias do término do contrato de trabalho", "CLT, art. 477, § 6º"),
        ("B3", "Guia e comprovante do FGTS rescisório e da multa de 40% (FGTS Digital/GRRF)", "Anexo VIII-B, 2.1, “d.2”"),
        ("B4", "Extrato atualizado da conta individual do FGTS do empregado, com os depósitos do período do contrato",
         "Anexo VIII-B, 2.1, “d.3”"),
        ("B5", "Atestado de Saúde Ocupacional (ASO) demissional", "Anexo VIII-B, 2.1, “d.4”"),
        ("B6", "Recibo do evento de desligamento no eSocial (S-2299) e guias do seguro-desemprego, quando cabível", "–"),
    ]
    tabela(doc, cab, [[i, t, bb, "", ""] for i, t, bb in b], larg, size=8, alinhar=al)
    clausula(doc, "PARTE C – PARA CADA EMPREGADO REALOCADO")
    cc = [
        ("C1", "Declaração da empresa de que o empregado foi realocado em outra atividade/contrato, sem interrupção do contrato "
               "de trabalho, com local e data de início", "IN 5/2017, art. 64"),
        ("C2", "Comprovação da continuidade do vínculo (registro do empregado/eSocial ou folha do mês seguinte)", "IN 5/2017, art. 64"),
        ("C3", "Declaração de responsabilidade pelas férias e pelo 13º proporcionais adquiridos durante o contrato", "–"),
    ]
    tabela(doc, cab, [[i, t, bb, "", ""] for i, t, bb in cc], larg, size=8, alinhar=al)
    clausula(doc, "PARTE D – PROVIDÊNCIAS DA ADMINISTRAÇÃO")
    dd = [
        ("D1", "Extrato atualizado da Conta-Depósito Vinculada emitido pelo banco" if cond["conta"] else
         "Situação atualizada da garantia contratual", "Anexo XII-A" if cond["conta"] else "–"),
        ("D2", "Verificação de reclamações ou ações trabalhistas ligadas ao contrato (registros da fiscalização e consulta ao "
               "sindicato da categoria, se o contrato previr)", "–"),
        ("D3", "Conferência dos valores do TRCT com a folha e a planilha de custos (rubricas provisionadas: 13º, férias + 1/3, "
               "multa do FGTS e encargos)", "Anexo XII"),
        ("D4", "Atestação do gestor do contrato (abaixo)", "Anexo VIII-B, item 5"),
        ("D5", "Autorização do Ordenador de Despesas e ofício ao banco para liberação do saldo" if cond["conta"] else
         "Autorização do Ordenador de Despesas para liberação da garantia", "Anexo XII-A" if cond["conta"] else "Manual I, 4.1.25"),
        ("D6", "Registro da liberação no Contratos.gov.br (Conta-Depósito Vinculada) e no Relatório Final (campo 2.5)"
         if cond["conta"] else "Registro no Relatório Final do Contratos.gov.br (campo 2.6)", "–"),
    ]
    tabela(doc, ["Item", "Providência", "Base", "Feito", "Data"], [[i, t, bb, "", ""] for i, t, bb in dd], larg, size=8, alinhar=al)
    clausula(doc, "CONCLUSÃO DO GESTOR DO CONTRATO")
    alvo = "a liberação do saldo da Conta-Depósito Vinculada, no valor de R$ ________________" if cond["conta"] else \
        "a liberação da garantia contratual"
    par(doc, "(  ) A CONTRATADA comprovou a quitação das obrigações trabalhistas, previdenciárias e fundiárias dos empregados "
             f"alocados no contrato. Proponho {alvo}.", size=10, depois=2)
    par(doc, "(  ) A comprovação está incompleta (itens: ______________________). Manter o bloqueio e notificar a empresa.",
        size=10, depois=4, manter=True)
    data_assinatura(doc, texto="Data conforme assinatura eletrônica.")
    assinaturas(doc, ["Gestor do Contrato"])
    return salvar(doc, pasta, nome)


def oficio_verbas(d, cond, pasta, nome, evento="encerramento"):
    doc = novo_documento("oficio")
    prazo = g(d, "demo.prazo_comprovacao_dias_uteis", 10)
    nc = nome_contrato(d)
    retido = "o saldo da Conta-Depósito Vinculada, a garantia contratual" if cond["conta"] else "a garantia contratual"
    paras = [
        f"passo a tratar da comprovação das obrigações trabalhistas dos empregados alocados no {nc}, em razão do seu {evento}.",
        f"Sobre o tema, solicito que essa empresa apresente, no prazo de {numero_extenso(prazo)} dias úteis, contados do "
        "recebimento deste ofício, os documentos relacionados na Lista de Verificação anexa, que comprovam o pagamento das "
        "verbas rescisórias dos empregados dispensados e a realocação dos demais, sem interrupção dos contratos de trabalho, "
        "nos termos do art. 64 e do Anexo VIII-B, item 2.1, alínea “d”, da Instrução Normativa SEGES/MP nº 5, de 26 de maio de 2017.",
        f"Informo que, até a comprovação, ficam retidos {retido} e os valores ainda devidos a essa empresa (art. 65 da mesma "
        "Instrução Normativa"
        + (" e art. 121, § 3º, da Lei nº 14.133, de 1º de abril de 2021" if eh_14133(d) else "")
        + "), que poderão ser utilizados para o pagamento direto aos trabalhadores, conforme o contrato"
        + (", e que o pedido de liberação do saldo da conta vinculada deverá indicar conta corrente de titularidade dessa empresa"
           if cond["conta"] else "") + ".",
    ]
    oficio_externo(doc, d, f"Comprovação das obrigações trabalhistas – {nc}.", paras)
    par(doc, "Anexo: Lista de Verificação "
             + ("para liberação do saldo da Conta-Depósito Vinculada." if cond["conta"] else "de comprovação das obrigações trabalhistas."),
        size=10, antes=6)
    return salvar(doc, pasta, nome)


def oficio_banco_conta_vinculada(d, cond, pasta, nome, evento="encerramento"):
    """Ofício ao banco (modelo de solicitação de movimentação do Termo de Cooperação – Anexo XII-A da IN 5/2017)."""
    doc = novo_documento("oficio")
    cv = g(d, "demo.conta_vinculada") or {}
    c_ = d.get("contratada", {})
    dest = ["A Sua Senhoria o Senhor", cv.get("gerente") or marcador("NOME DO GERENTE"), "Gerente",
            f"{cv.get('banco') or marcador('BANCO')} – Agência {cv.get('agencia') or marcador('nº')}",
            cv.get("endereco_agencia") or marcador("endereço da agência")]
    paras = [
        f"passo a tratar da liberação do saldo da Conta-Depósito Vinculada – bloqueada para movimentação do {nome_contrato(d)}, "
        f"aberta em nome da empresa {c_.get('razao_social') or marcador('empresa')}, CNPJ {c_.get('cnpj') or marcador('CNPJ')}.",
        f"Sobre o tema, em razão do {evento} do contrato e da comprovação, pela empresa, da quitação dos encargos trabalhistas, "
        "previdenciários e fundiários dos empregados alocados, AUTORIZO a movimentação do saldo total da Conta-Depósito "
        f"Vinculada nº {cv.get('conta') or marcador('nº da conta')}, Agência {cv.get('agencia') or marcador('nº')}, mediante "
        f"transferência para a conta corrente nº {cv.get('conta_destino') or marcador('conta de destino')}, Agência "
        f"{cv.get('agencia_destino') or marcador('agência')}, do {cv.get('banco_destino') or marcador('banco')}, de titularidade "
        "da própria empresa, nos termos do Anexo XII da Instrução Normativa SEGES/MP nº 5, de 26 de maio de 2017, e do Termo de "
        "Cooperação Técnica firmado com essa instituição.",
        "Solicito, após a operação, a confirmação por ofício e o extrato final da conta, com saldo zerado.",
    ]
    oficio_externo(doc, d, f"Liberação do saldo da Conta-Depósito Vinculada – {nome_contrato(d)}.", paras, destinatario=dest,
                   vocativo="Senhor Gerente,", tratamento="Senhor")
    return salvar(doc, pasta, nome)


# ============================================================================ garantia

def autorizacao_garantia(d, cond, pasta, nome, data_fim_txt):
    """Despacho do Ordenador de Despesas que autoriza a liberação (Manual I, item 4.1.25, 'c')."""
    doc = novo_documento()
    om = d.get("om_signataria", {})
    gar = d.get("garantia") or {}
    par(doc, f"MINISTÉRIO DA DEFESA - COMANDO DA AERONÁUTICA - {(om.get('nome') or marcador('OM')).upper()}",
        bold=True, align="c", size=10, depois=2)
    par(doc, f"(Proc nº {d.get('pag') or marcador('NUP')})", align="c", depois=6)
    titulo(doc, "AUTORIZAÇÃO DE LIBERAÇÃO DA GARANTIA CONTRATUAL", depois=8)
    base = "art. 100 da Lei nº 14.133, de 1º de abril de 2021" if eh_14133(d) else "art. 56, § 4º, da Lei nº 8.666, de 21 de junho de 1993"
    cons = ["a execução do objeto", "a inexistência de multas, indenizações ou processo de apuração pendentes"]
    if cond["demo"]:
        cons.append("a comprovação do pagamento das verbas rescisórias e/ou da realocação dos empregados")
    par(doc, f"1. Considerando {data_fim_txt} do {nome_contrato(d)}, firmado com a empresa "
             f"{g(d, 'contratada.razao_social') or marcador('empresa')}, e verificadas " + ", ".join(cons[:-1]) + " e " + cons[-1] + ";",
        recuo=2.5)
    par(doc, f"2. AUTORIZO, com fundamento no {base} e no item 4.1.25, alínea “c”, do RADA-e Manual I, a liberação da garantia "
             f"prestada na modalidade {gar.get('modalidade') or marcador('modalidade')}, documento nº {gar.get('apolice') or marcador('nº')}, "
             f"no valor de {brl(gar.get('valor'))}"
             + (", com atualização monetária" if "dinheiro" in (gar.get("modalidade") or "").lower() or "cau" in (gar.get("modalidade") or "").lower() else "")
             + ".", recuo=2.5)
    par(doc, "3. À Seção de Contratos, para comunicar a contratada e o emitente da garantia e registrar no Contratos.gov.br.",
        recuo=2.5, manter=True)
    data_assinatura(doc, texto=f"{om.get('cidade', 'Manaus')}, data conforme assinatura eletrônica.")
    assinaturas(doc, [cargo_od(om)])
    return salvar(doc, pasta, nome)


def oficio_garantia_contratada(d, cond, pasta, nome, data_fim_txt):
    doc = novo_documento("oficio")
    gar = d.get("garantia") or {}
    om = d.get("om_signataria", {})
    a = artigo_om(om)
    mod = (gar.get("modalidade") or "").lower()
    paras = [
        f"passo a tratar da liberação da garantia de execução do {nome_contrato(d)}, firmado entre {a['o']} "
        f"{om.get('nome') or marcador('OM')} e essa empresa.",
        f"Sobre o tema, comunico que, em razão {data_fim_txt}, o Ordenador de Despesas autorizou a liberação da garantia prestada "
        f"na modalidade {gar.get('modalidade') or marcador('modalidade')}, no valor de {brl(gar.get('valor'), maiuscula=True)}, "
        + ("nos termos do art. 100 da Lei nº 14.133, de 1º de abril de 2021." if eh_14133(d) else
           "nos termos do art. 56, § 4º, da Lei nº 8.666, de 21 de junho de 1993."),
    ]
    if "cau" in mod or "dinheiro" in mod:
        paras.append("Para a restituição do valor caucionado, com atualização monetária, solicito que essa empresa informe "
                     "banco, agência e conta corrente de sua titularidade (mesmo CNPJ do contrato).")
    elif "seguro" in mod or "fian" in mod:
        paras.append(f"A {gar.get('emitente') or marcador('seguradora/banco')} será comunicada de que esta Administração não tem "
                     "valores a reclamar sob a garantia.")
    else:
        paras.append("Os títulos dados em garantia ficam à disposição dessa empresa para restituição.")
    oficio_externo(doc, d, f"Liberação da garantia – {nome_contrato(d)}.", paras)
    return salvar(doc, pasta, nome)


def _dest_emitente(d):
    gar = d.get("garantia") or {}
    return ["A Sua Senhoria o Senhor", gar.get("responsavel_emitente") or marcador("NOME / setor responsável"),
            gar.get("emitente") or marcador("SEGURADORA / BANCO / CAIXA"), gar.get("endereco_emitente") or marcador("endereço")]


def oficio_garantia_emitente(d, cond, pasta, nome, data_fim_txt):
    doc = novo_documento("oficio")
    gar = d.get("garantia") or {}
    mod = (gar.get("modalidade") or "").lower()
    c_ = d.get("contratada", {})
    p1 = (f"passo a tratar da garantia do {nome_contrato(d)}, prestada por {c_.get('razao_social') or marcador('empresa')}, "
          f"CNPJ {c_.get('cnpj') or marcador('CNPJ')}, documento nº {gar.get('apolice') or marcador('nº')}, no valor de "
          f"{brl(gar.get('valor'), maiuscula=True)}.")
    if "seguro" in mod:
        p2 = (f"Sobre o tema, em razão {data_fim_txt}, declaro que esta Administração não tem sinistro a reclamar no âmbito da "
              "referida apólice, que fica liberada para todos os efeitos.")
    elif "fian" in mod:
        p2 = (f"Sobre o tema, em razão {data_fim_txt}, comunico que essa instituição fica exonerada da fiança prestada, não "
              "havendo valores a reclamar por esta Administração.")
    else:  # caução em dinheiro (CAIXA)
        p2 = (f"Sobre o tema, em razão {data_fim_txt}, AUTORIZO o levantamento do depósito caução, com atualização monetária, "
              "em favor da empresa depositante, mediante crédito em conta de sua titularidade.")
    oficio_externo(doc, d, f"Liberação da garantia – {nome_contrato(d)}.", [p1, p2], destinatario=_dest_emitente(d),
                   vocativo="Senhor Responsável,", tratamento="Senhor")
    return salvar(doc, pasta, nome)


def oficio_execucao_garantia(d, cond, pasta, nome, valor):
    """Rescisão unilateral com débitos maiores que os créditos: comunicação de sinistro / execução (art. 139, III)."""
    doc = novo_documento("oficio")
    gar = d.get("garantia") or {}
    mod = (gar.get("modalidade") or "").lower()
    c_ = d.get("contratada", {})
    base = "art. 139, inciso III, da Lei nº 14.133, de 1º de abril de 2021" if eh_14133(d) else \
        "art. 80, inciso III, da Lei nº 8.666, de 21 de junho de 1993"
    paras = [
        f"passo a tratar da execução da garantia do {nome_contrato(d)}, prestada por {c_.get('razao_social') or marcador('empresa')}, "
        f"CNPJ {c_.get('cnpj') or marcador('CNPJ')}, documento nº {gar.get('apolice') or marcador('nº')}.",
        "Sobre o tema, comunico que o contrato foi rescindido unilateralmente por inadimplemento da tomadora, conforme o Termo de "
        f"Rescisão e a decisão anexos, e que foram apurados prejuízos e multas superiores aos créditos retidos, no valor de "
        f"{brl(valor, maiuscula=True)}, com fundamento no {base}.",
        ("Desse modo, apresento a reclamação do sinistro e solicito a indenização desse valor, nos termos das condições da apólice."
         if "seguro" in mod else
         "Desse modo, solicito o pagamento desse valor, nos termos da carta-fiança." if "fian" in mod else
         "Desse modo, solicito o resgate desse valor do depósito caução, mediante recolhimento por Guia de Recolhimento da União "
         "(GRU) em favor desta Unidade Gestora, com restituição do eventual saldo à empresa."),
    ]
    oficio_externo(doc, d, f"Execução da garantia – {nome_contrato(d)}.", paras, destinatario=_dest_emitente(d),
                   vocativo="Senhor Responsável,", tratamento="Senhor")
    par(doc, "Anexos: A. Termo de Rescisão; B. Despacho Decisório; C. Relatório de Balanço Contratual.", size=10, antes=6)
    return salvar(doc, pasta, nome)
