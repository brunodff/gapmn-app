#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gerador dos 4 documentos de REAJUSTE (SCON/GAP-MN):
  1) Memória de Cálculo (.xlsx)
  2) Declaração de Disponibilidade Orçamentária (.docx)
  3) Parecer Técnico de Reajustamento (.docx)
  4) Termo de Apostilamento (.docx)

Uso:  python3 gerar_apostilamento.py dados.json PASTA_SAIDA
"""
import sys, json, io, os, re, copy
from decimal import Decimal, ROUND_HALF_UP
from datetime import date

# ---------------------------------------------------------------------------
# CONFIGURAÇÃO GERAL (alterar aqui quando a regra mudar)
# ---------------------------------------------------------------------------
# Período de 12 meses e efeitos financeiros: ver periodo_indice.py (regra única do gerador, do painel e do site).
#   Calculadora do Cidadão (IPCA etc.): 07/2024 a 06/2025 (do mês do orçamento até o mês anterior ao aniversário)
#   INCC (FGV): mês seguinte ao orçamento até o mesmo mês um ano depois (12/2023 -> 01/2024 a 12/2024)
#   Efeitos: dia 1º do mês seguinte ao fim do período (IPCA 06/2025 -> 01/07/2025; INCC 12/2024 -> 01/01/2025)
#   "MESMO_MES" -> 07/2024 a 07/2025 (NÃO usar: conta 13 índices; mantido só para referência histórica)
REGRA_PERIODO = "DOZE_INDICES"

DEFAULTS = {
    "cidade": "Manaus",
    "ug_apoio": {
        "nome": "GRUPAMENTO DE APOIO DE MANAUS",
        "sigla": "GAP-MN",
        "endereco": "Avenida Rodrigo Otávio, 780, Bairro Crespo, CEP 69073-177",
        "cnpj": "00.394.429/0188-24",
    },
    "ordenador": {   # dados reais: tabela apostilamento_config do gapmn.app
        "nome": "«nome do Ordenador de Despesas»", "posto": "«posto»", "feminino": False,
        "portaria": "«portaria de nomeação»", "publicacao": "«publicação»", "matricula": "«matrícula»",
        "om_sigla": "GAP-MN",
    },
    "aci": {"nome": "«nome do ACI»", "posto": "«posto»", "funcao": "Agente de Controle Interno"},
    "enquadramento_legal": "Art. 92, Inciso V da Lei 14.133/2021.",
}

# Textos fixos do "I – CONTRATANTE" (termo de apostilamento), por OM do Ordenador de Despesas que assina.
# Regra SCON: OM cadastrada aqui -> usar SEMPRE este texto (mesmo que o contrato inicial traga outro
# Ordenador/publicação). OM não cadastrada -> usar o texto da 1ª página do contrato inicial
# (dados["contratante_paragrafo"]) e cadastrar aqui quando a SCON aprovar. **...** = negrito.
TEXTOS_FIXOS_OM = {}  # textos fixos por OM: tabela apostilamento_config do gapmn.app

# ---------------------------------------------------------------------------
# Assinaturas: seguem a OM que assina o contrato (OM contratante informada no site)
# ---------------------------------------------------------------------------
def _norm_om(x):
    import unicodedata
    x = unicodedata.normalize("NFKD", str(x or "")).encode("ascii", "ignore").decode().upper()
    return re.sub(r"[^A-Z0-9]", "", x)


def om_signataria(dados):
    """OM que assina o contrato. Ordem: om_assinante (campo "OM que assina o contrato", quando o site/carga
    informar) -> sigla da OM contratante digitada/selecionada no site -> om_ordenador -> GAP-MN."""
    for v in (dados.get("om_assinante"), dados.get("om_contratante_sigla"), dados.get("om_ordenador"),
              (dados.get("ordenador") or {}).get("om_sigla")):
        if str(v or "").strip():
            return str(v).strip()
    return DEFAULTS["ordenador"]["om_sigla"]


def _artigo_om(om, nome=""):
    """'da' para Base Aérea / Ala (BAMN, BAN, ALA 8); 'do' para as demais (GAP-MN, CINDACTA IV, HAMN...)."""
    n = _norm_om(om)
    return "da" if n.startswith(("BA", "ALA")) or re.search(r"\b(BASE|ALA)\b", str(nome or "").upper()) else "do"


def om_texto_fixo(dados):
    """OM do I – CONTRATANTE do termo = OM que assina o contrato, com a grafia da chave de TEXTOS_FIXOS_OM."""
    om = om_signataria(dados)
    return next((k for k in TEXTOS_FIXOS_OM if _norm_om(k) == _norm_om(om)), om)


def assinantes(dados):
    """(om, cargo do ACI, cargo do Ordenador) das assinaturas: SEMPRE da OM que assina o contrato
    ("Agente de Controle Interno da BAMN" / "Ordenador de Despesas da BAMN"). Do cadastro só se aproveita o
    gênero do Ordenador, e só quando ele é da mesma OM."""
    om = om_signataria(dados)
    nom = _norm_om(om)
    nome = dados.get("om_contratante_nome") if _norm_om(dados.get("om_contratante_sigla")) == nom else ""
    art = _artigo_om(om, nome)
    o = dados.get("ordenador") or {}
    if _norm_om(o.get("om_sigla") or dados.get("om_ordenador") or "") == nom and ("feminino" in o or o.get("funcao_assinatura")):
        fem = bool(o.get("feminino")) or str(o.get("funcao_assinatura") or "").startswith("Ordenadora")
    elif nom == _norm_om(DEFAULTS["ordenador"]["om_sigla"]):
        fem = bool(DEFAULTS["ordenador"]["feminino"])
    else:
        fem = False
    return (om, f"Agente de Controle Interno {art} {om}",
            f"{'Ordenadora' if fem else 'Ordenador'} de Despesas {art} {om}")


# Brasão: arquivo "brasao.png" ou "brasao.jpg" ao lado deste script, ou caminho em dados["brasao"].
BRASAO_PATH = None

# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------
D = Decimal
def r2(x):
    return D(x).quantize(D("0.01"), rounding=ROUND_HALF_UP)

def brl(x, prefixo=True):
    v = r2(x)
    s = f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return ("R$ " + s) if prefixo else s

def _modulo(nome):
    """Importa um módulo irmão tanto no pacote (site) quanto com o script solto no kit da skill."""
    import importlib
    try:
        return importlib.import_module(f".{nome}", __package__) if __package__ else importlib.import_module(nome)
    except ImportError:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        return importlib.import_module(nome)


CASAS_PCT = 6          # Calculadora do Cidadão: 6 casas; FGV (INCC): 2 casas, como na tabela da FGV

def pct(p):
    return f"{D(str(p)):.{CASAS_PCT}f}".replace(".", ",") + "%"

UN = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez",
      "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"]
DZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"]
CT = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos",
      "setecentos", "oitocentos", "novecentos"]

def _ate999(n):
    if n == 0: return ""
    if n == 100: return "cem"
    c, r = divmod(n, 100); partes = []
    if c: partes.append(CT[c])
    if r:
        if r < 20: partes.append(UN[r])
        else:
            d, u = divmod(r, 10)
            partes.append(DZ[d] + (" e " + UN[u] if u else ""))
    return " e ".join(partes)

def _inteiro(n):
    if n == 0: return "zero"
    grupos = []
    while n: n, g = divmod(n, 1000); grupos.append(g)
    nomes = [("", ""), ("mil", "mil"), ("milhão", "milhões"), ("bilhão", "bilhões")]
    partes = []
    for i in range(len(grupos) - 1, -1, -1):
        g = grupos[i]
        if not g: continue
        if i == 1 and g == 1: txt = "mil"
        elif i == 0: txt = _ate999(g)
        else: txt = _ate999(g) + " " + (nomes[i][0] if g == 1 else nomes[i][1])
        partes.append((txt, g, i))
    out = ""
    for k, (txt, g, i) in enumerate(partes):
        if k == 0: out = txt
        else:
            # "e" antes do último grupo quando < 100 ou centena redonda
            out += (" e " if (g < 100 or g % 100 == 0) else ", ") + txt
    return out

def extenso_reais(valor):
    v = r2(valor); inteiro = int(v); cent = int((v - inteiro) * 100)
    partes = []
    if inteiro:
        s = _inteiro(inteiro)
        sufixo = "real" if inteiro == 1 else "reais"
        if inteiro % 1000000 == 0: sufixo = "de reais"
        partes.append(f"{s} {sufixo}")
    if cent:
        partes.append(f"{_inteiro(cent)} {'centavo' if cent == 1 else 'centavos'}")
    return " e ".join(partes) if partes else "zero reais"

ORD_M = ["", "PRIMEIRO", "SEGUNDO", "TERCEIRO", "QUARTO", "QUINTO", "SEXTO", "SÉTIMO", "OITAVO",
         "NONO", "DÉCIMO", "DÉCIMO PRIMEIRO", "DÉCIMO SEGUNDO", "DÉCIMO TERCEIRO", "DÉCIMO QUARTO",
         "DÉCIMO QUINTO"]
MESES = ["", "janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto",
         "setembro", "outubro", "novembro", "dezembro"]
NUM_EXT = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"]

def mm_aaaa(s):
    m, a = s.split("/"); return int(m), int(a)

def add_meses(m, a, k):
    t = a * 12 + (m - 1) + k
    return t % 12 + 1, t // 12

def fmt_ma(m, a): return f"{m:02d}/{a}"

def fmt_qtd(q):
    """Quantidade com separador de milhar brasileiro (734856 -> 734.856; 180.986 -> 180,986)."""
    d = D(str(q))
    if d == d.to_integral():
        return f"{int(d):,}".replace(",", ".")
    return f"{d:,}".replace(",", "X").replace(".", ",").replace("X", ".")

def lista_pt(itens):
    itens = list(itens)
    if len(itens) <= 1: return "".join(itens)
    return ", ".join(itens[:-1]) + " e " + itens[-1]

# ---------------------------------------------------------------------------
# Cálculo
# ---------------------------------------------------------------------------
def calcular(dados):
    db_m, db_a = mm_aaaa(dados["data_base"])
    reaj = sorted(dados["reajustes"], key=lambda r: r["n"])
    PI = _modulo("periodo_indice")
    nome_indice = (dados.get("indice") or {}).get("nome")
    for r in reaj:
        n = r["n"]
        aniv = add_meses(db_m, db_a, 12 * n)
        if REGRA_PERIODO == "MESMO_MES" and PI.regra(nome_indice) == "DOZE_INDICES":   # legado (não usar)
            p = {"inicio": fmt_ma(*add_meses(db_m, db_a, 12 * (n - 1))), "fim": fmt_ma(*aniv)}
        else:
            p = PI.periodo(nome_indice, dados["data_base"], n)   # INCC: 01/2024 a 12/2024; IPCA: 07/2024 a 06/2025
        r.setdefault("inicio", p["inicio"])
        r.setdefault("fim", p["fim"])
        r["aniversario"] = fmt_ma(*aniv)
        # Efeitos financeiros (regra de 02/12/2026): dia 1º do mês SEGUINTE ao fim do período de 12 meses.
        # Reajuste já aplicado com data de efeitos informada mantém a data que foi assinada.
        if r.get("novo", True) or not r.get("efeitos"):
            r["efeitos"] = PI.efeitos_apos(r["fim"])
        r["fator"] = D(1) + D(str(r["indice_pct"])) / D(100)
    novos = [r for r in reaj if r.get("novo", True)]
    antigos = [r for r in reaj if not r.get("novo", True)]
    if not novos:
        raise SystemExit("Nenhum reajuste marcado como novo.")
    if antigos and max(r["n"] for r in antigos) > min(r["n"] for r in novos):
        raise SystemExit("Reajustes já aplicados devem vir antes dos novos.")

    itens = dados["itens"]
    avisos_qtd = []
    for it in itens:
        qi, q, vu, vb = it.get("qtd_inicial"), it.get("qtd"), it.get("valor_unit"), it.get("valor_base")
        if qi is None or q is None or not vu or vb is None or D(str(qi)) == D(str(q)) or D(str(q)) == 0:
            continue
        razao = D(str(vb)) / D(str(vu))
        m_ini, m_at = razao / D(str(qi)), razao / D(str(q))
        if abs(m_ini - m_ini.to_integral_value()) < D("0.0001") and abs(m_at - m_at.to_integral_value()) >= D("0.0001"):
            novo_vb = r2(D(str(vb)) * D(str(q)) / D(str(qi)))
            avisos_qtd.append(f"Item {it['item']}: o valor-base informado ({brl(vb)}) estava com a quantidade inicial "
                              f"({fmt_qtd(qi)}); foi usado {brl(novo_vb)}, com a quantidade atual ({fmt_qtd(q)}).")
            it["valor_base_informado"] = vb
            it["valor_base"] = float(novo_vb)
    # Séries com 2 casas decimais a cada reajuste (como a Calculadora do Cidadão, que encadeia o valor exibido).
    for it in itens:
        vb = r2(D(str(it["valor_base"]))); vu = r2(D(str(it.get("valor_unit", it["valor_base"]))))
        it["serie_base"] = [vb]; it["serie_unit"] = [vu]; it["ajustes"] = {}
    totais = [sum(it["serie_base"][0] for it in itens)]
    ajustes = []
    for k, r in enumerate(reaj, start=1):
        for it in itens:
            it["serie_base"].append(r2(it["serie_base"][-1] * r["fator"]))
            it["serie_unit"].append(r2(it["serie_unit"][-1] * r["fator"]))
        soma = sum(it["serie_base"][k] for it in itens)
        if r.get("novo", True):
            alvo = r2(totais[k - 1] * r["fator"])      # valor que a Calculadora mostra
            r["valor_calculadora"] = alvo
            dif = alvo - soma
            if dif != 0:
                # diferença de arredondamento lançada no item de maior valor, para o total bater com a Calculadora
                it_aj = max(itens, key=lambda x: x["serie_base"][k])
                it_aj["serie_base"][k] += dif
                it_aj["ajustes"][k] = dif
                ajustes.append({"reajuste": r["n"], "item": it_aj["item"], "valor": dif})
            totais.append(alvo)
        else:
            totais.append(soma)
    idx_atual = len(antigos)
    for it in itens:
        it["atual"] = it["serie_base"][idx_atual]
        it["novo_valor"] = it["serie_base"][-1]
    total_atual = totais[idx_atual]
    total_novo = totais[-1]
    calc = {
        "reajustes": reaj, "novos": novos, "antigos": antigos, "totais": totais,
        "total_atual": total_atual, "total_novo": total_novo,
        "valor_termo": total_novo - total_atual,
        "efeitos": novos[0]["efeitos"], "ajustes_arredondamento": ajustes,
    }
    # Conferências
    avisos = list(avisos_qtd)
    tot_calc = D(str(dados["itens_total_inicial"])) if dados.get("itens_total_inicial") else None
    tot_qi = sum((r2(it["serie_base"][0] * D(str(it["qtd_inicial"])) / D(str(it["qtd"])))
                  if it.get("qtd_inicial") is not None and it.get("qtd") and D(str(it["qtd"])) != 0 else it["serie_base"][0])
                 for it in itens)
    if tot_calc is not None and r2(tot_calc) not in (totais[0], tot_qi):
        avisos.append(f"Soma dos itens iniciais ({brl(totais[0])}) difere do valor informado ({brl(tot_calc)}).")
    for a in ajustes:
        avisos.append(f"INFO: {a['reajuste']}º reajuste – ajuste de arredondamento de {brl(a['valor'])} no item "
                      f"{a['item']} para o total coincidir com a Calculadora do Cidadão.")
    calc["difs_calculadora"] = []
    for it in itens:
        if it.get("valor_atual_documentado") is not None:
            doc = r2(D(str(it["valor_atual_documentado"])))
            if doc != it["atual"]:
                avisos.append(f"Item {it['item']}: valor atual calculado {brl(it['atual'])} ≠ documentado {brl(doc)}.")
    calc["avisos"] = avisos
    calc["etapas"] = calcular_etapas(dados, calc)
    calc["valor_dif_anual"] = calc["valor_termo"]
    calc["complemento"] = None
    alts = dados.get("alteracoes_quantitativas", [])
    if dados.get("complemento_supressao", True) and alts:   # regra SCON: sempre incluir
        comp = calcular_complemento(dados, calc, alts[-1])
        if comp["linhas"] and comp["total"] > 0:
            calc["complemento"] = comp
            calc["valor_termo"] = calc["valor_dif_anual"] + comp["total"]
    calc["mensal"] = calcular_mensal(dados, calc)
    if calc["mensal"]:
        # supressão/acréscimo no meio de um reajuste: valor do termo = soma, mês a mês até o fim da vigência,
        # das diferenças de cada reajuste (o reajuste das unidades suprimidas já entra nos meses em que existiram)
        calc["complemento"] = None
        calc["valor_termo"] = calc["mensal"]["valor_termo"]
    return calc

def calcular_etapas(dados, calc):
    """Supressão/acréscimo assinado DURANTE o período de um reajuste novo: o valor (anual) desse reajuste é mostrado
    em 2 etapas – 1ª com a quantidade inicial (até a véspera do TA) e 2ª com a quantidade atual (a partir do TA).
    Os reajustes seguintes já incidem só sobre a quantidade atual. Devolve None quando não se aplica."""
    from datetime import timedelta
    alts = dados.get("alteracoes_quantitativas") or []
    alt = alts[-1] if alts else None
    if not alt or not re.fullmatch(r"\d{2}/\d{2}/\d{4}", str(alt.get("data_assinatura") or "")):
        return None
    itens = dados["itens"]
    mudou = [it for it in itens if it.get("qtd_inicial") is not None and it.get("qtd") is not None
             and D(str(it["qtd_inicial"])) != D(str(it["qtd"]))]
    if not mudou or any(D(str(it["qtd"])) == 0 and it.get("valor_base_inicial") is None for it in mudou):
        return None
    def dt(x): dd, mm, aa = map(int, x.split("/")); return date(aa, mm, dd)
    d_ta = dt(alt["data_assinatura"])
    reaj, novos = calc["reajustes"], calc["novos"]
    k = None
    for i, r in enumerate(novos):
        ini = dt(r["efeitos"]); prox = dt(novos[i + 1]["efeitos"]) if i + 1 < len(novos) else None
        if ini < d_ta and (prox is None or d_ta < prox):
            k = reaj.index(r) + 1; ini1 = ini; fim2 = prox - timedelta(days=1) if prox else None
            break
    if k is None:
        return None
    # série com a quantidade inicial, do valor inicial até a 1ª etapa do reajuste k
    for it in itens:
        qi = D(str(it.get("qtd_inicial", it.get("qtd", 1)))); q = D(str(it.get("qtd", 1)))
        if it.get("valor_base_inicial") is not None:
            v0 = r2(D(str(it["valor_base_inicial"])))
        else:
            v0 = r2(it["serie_base"][0] * qi / q) if q != qi else it["serie_base"][0]
        it["serie_ini"] = [v0]; it["ajustes_ini"] = {}
        it["fator_qtd"] = (q, qi)
    tot = [sum(it["serie_ini"][0] for it in itens)]
    for j in range(1, k + 1):
        r = reaj[j - 1]
        for it in itens:
            it["serie_ini"].append(r2(it["serie_ini"][-1] * r["fator"]))
        soma = sum(it["serie_ini"][j] for it in itens)
        if r.get("novo", True):
            alvo = r2(tot[j - 1] * r["fator"]); dif = alvo - soma
            if dif != 0:
                it_aj = max(itens, key=lambda x: x["serie_ini"][j])
                it_aj["serie_ini"][j] += dif; it_aj["ajustes_ini"][j] = dif
            tot.append(alvo)
        else:
            tot.append(soma)
    # 2ª etapa = 1ª etapa × qtd atual ÷ qtd inicial (+ ajuste para coincidir com a série da quantidade atual)
    for it in itens:
        q, qi = it["fator_qtd"]
        prop = r2(it["serie_ini"][k] * q / qi) if q != qi else it["serie_ini"][k]
        it["ajuste_e2"] = it["serie_base"][k] - prop
    return {"k": k, "alt": alt, "ini1": ini1, "fim1": d_ta - timedelta(days=1), "ini2": d_ta, "fim2": fim2,
            "totais_ini": tot}


def _data(x):
    """dd/mm/aaaa ou AAAA-MM-DD -> date (ou None)."""
    x = str(x or "").strip()
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", x)
    if m: return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", x)
    if m: return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    return None


def calcular_mensal(dados, calc):
    """Memória MENSAL (modelo da SCON de 01/12/2026) para supressão/acréscimo assinado no meio de um reajuste.
    Linhas = meses da vigência; colunas na ordem dos fatos: vigência inicial (qtd inicial × preço inicial),
    termo aditivo (quantidade de cada mês × preço já aplicado) e um coluna por reajuste novo, a partir dos efeitos
    (quantidade de cada mês × preço reajustado). A diferença de cada coluna é a soma, linha a linha, da diferença
    para a coluna anterior, só nos meses em que a coluna tem valor. Valor do termo = soma das diferenças dos
    reajustes novos. Devolve None quando não se aplica (sem etapas, sem vigência ou base TOTAL)."""
    et = calc.get("etapas")
    if not et:
        return None
    ini, fim = _data(dados.get("vigencia_inicio")), _data(dados.get("vigencia_fim"))
    base = str(dados.get("base", "ANUAL")).upper()
    if not ini or not fim or fim <= ini or base not in ("ANUAL", "MENSAL"):
        calc["avisos"].append("Supressão/acréscimo no meio do reajuste: informe vigencia_inicio e vigencia_fim "
                              "(base anual ou mensal) para a memória sair mês a mês até o fim da vigência; "
                              "saiu a memória anual em etapas.")
        return None
    div = D(12) if base == "ANUAL" else D(1)
    itens = dados["itens"]; reaj = calc["reajustes"]
    unit = []
    for it in itens:
        q, qi = D(str(it.get("qtd", 1))), D(str(it.get("qtd_inicial", it.get("qtd", 1))))
        if it.get("valor_unit_mensal") is not None:
            u = r2(D(str(it["valor_unit_mensal"])))
        elif q != 0:
            u = r2(D(str(it["valor_base"])) / q / div)
        elif it.get("valor_base_inicial") is not None and qi != 0:
            u = r2(D(str(it["valor_base_inicial"])) / qi / div)
        else:
            return None
        if q != 0 and r2(u * q * div) != r2(D(str(it["valor_base"]))):
            calc["avisos"].append(f"Item {it['item']}: o preço mensal por unidade ({brl(u)}) × quantidade não fecha "
                                  f"com o valor-base ({brl(it['valor_base'])}) – conferir.")
        serie = [u]
        for r in reaj:
            serie.append(r2(serie[-1] * r["fator"]))
        it["unit_mensal"] = serie
        it["_q"], it["_qi"] = q, qi
    n_meses = int(round((fim - ini).days / 30.4375))
    d_ta = _data(et["alt"]["data_assinatura"])
    ta_ym = (d_ta.year, d_ta.month)
    def efe(r):
        dd, mm, aa = map(int, r["efeitos"].split("/")); return (aa, mm)
    antigos = [k for k, r in enumerate(reaj, start=1) if not r.get("novo", True)]
    novos = [k for k, r in enumerate(reaj, start=1) if r.get("novo", True)]
    def valor(ym, nivel, qtd_tipo):
        tot = D(0)
        for it in itens:
            qq = it["_qi"] if qtd_tipo == "inicial" else it["_q"]
            tot += qq * it["unit_mensal"][nivel]
        return r2(tot)
    meses = []
    for k in range(n_meses):
        mm, aa = add_meses(ini.month, ini.year, k)
        ym = (aa, mm)
        qt = "atual" if ym >= ta_ym else "inicial"
        nivel_ant = max([j for j in antigos if efe(reaj[j - 1]) <= ym], default=0)
        linha = {"ym": ym, "qtd": qt, "inicial": valor(ym, 0, "inicial"), "ta": valor(ym, nivel_ant, qt),
                 "nivel_ta": nivel_ant}
        for j in novos:
            linha[j] = valor(ym, j, qt) if ym >= efe(reaj[j - 1]) else None
        meses.append(linha)
    difs = {"ta": sum(l["ta"] - l["inicial"] for l in meses)}
    ant = "ta"
    for j in novos:
        difs[j] = sum(l[j] - l[ant] for l in meses if l[j] is not None)
        ant = j
    totais = {"inicial": sum(l["inicial"] for l in meses), "ta": sum(l["ta"] for l in meses)}
    for j in novos:
        totais[j] = sum(l[j] for l in meses if l[j] is not None)
    valor_termo = sum(difs[j] for j in novos)
    # valores mensais com a quantidade inicial e a atual, por nível de preço (para o Quadro 1 e os documentos)
    niveis = list(range(len(reaj) + 1))
    mens_qi = [r2(sum(it["_qi"] * it["unit_mensal"][n] for it in itens)) for n in niveis]
    mens_qa = [r2(sum(it["_q"] * it["unit_mensal"][n] for it in itens)) for n in niveis]
    return {"inicio": ini, "fim": fim, "n_meses": n_meses, "meses": meses, "difs": difs, "totais": totais,
            "novos": novos, "antigos": antigos, "valor_termo": valor_termo, "ta_ym": ta_ym,
            "valor_global": totais["inicial"] + difs["ta"] + valor_termo, "mens_qi": mens_qi, "mens_qa": mens_qa}


def calcular_complemento(dados, calc, alt):
    """Reajuste devido sobre as unidades suprimidas entre o início dos efeitos financeiros e a assinatura do TA."""
    import calendar
    from datetime import timedelta
    if not re.fullmatch(r"\d{2}/\d{2}/\d{4}", str(alt.get("data_assinatura") or "")):
        return {"linhas": [], "total": D(0), "doc": alt.get("documento", ""), "periodo": "", "meses_total": D(0)}
    d, m, a = map(int, alt["data_assinatura"].split("/"))
    fim_excl = date(a, m, d)                         # TA produz efeitos na assinatura
    reaj = calc["reajustes"]; novos = calc["novos"]; k_atual = len(calc["antigos"])
    def dt(s): dd, mm, aa = map(int, s.split("/")); return date(aa, mm, dd)
    def meses(ini, fim):                            # [ini, fim) em meses fracionários por mês civil
        tot = D(0); cur = ini
        while cur < fim:
            dim = calendar.monthrange(cur.year, cur.month)[1]
            prox = date(cur.year + (cur.month == 12), cur.month % 12 + 1, 1)
            ate = min(prox, fim)
            tot += D((ate - cur).days) / D(dim); cur = ate
        return tot
    linhas = []; total = D(0); faixas = []
    for i, r in enumerate(novos):
        ini = dt(r["efeitos"])
        prox = dt(novos[i + 1]["efeitos"]) if i + 1 < len(novos) else date(9999, 1, 1)
        a_ini, a_fim = ini, min(prox, fim_excl)
        if a_ini >= a_fim: continue
        mf = meses(a_ini, a_fim)
        k = reaj.index(r) + 1
        faixas.append((r, a_ini, a_fim - timedelta(days=1), mf))
        for it in dados["itens"]:
            qi = it.get("qtd_inicial"); q = it.get("qtd")
            if qi is None or q is None or qi <= q: continue
            delta = qi - q
            u_atual = r2(it["serie_unit"][k_atual]); u_novo = r2(it["serie_unit"][k])
            dif = u_novo - u_atual
            val = r2(D(delta) * dif * mf)
            linhas.append({"item": it["item"], "descricao": it["descricao"], "delta": delta, "u_atual": u_atual,
                           "u_novo": u_novo, "dif": dif, "meses": mf, "valor": val, "reajuste": r["n"],
                           "ini": a_ini, "fim": a_fim - timedelta(days=1)})
            total += val
    f0 = faixas[0][1] if faixas else None; f1 = faixas[-1][2] if faixas else None
    return {"linhas": linhas, "total": total, "doc": alt["documento"],
            "periodo": f"{f0:%d/%m/%Y} a {f1:%d/%m/%Y}" if faixas else "",
            "meses_total": sum(f[3] for f in faixas) if faixas else D(0)}

# ---------------------------------------------------------------------------
# Textos comuns
# ---------------------------------------------------------------------------
def textos(dados, calc):
    n_inst = dados["numero_instrumento"]
    inst = dados.get("instrumento", "Termo de Apostilamento")
    novos = calc["novos"]
    base = dados.get("base", "ANUAL").lower()
    t = {}
    t["inst_curto"] = f"{n_inst}° {inst}"
    t["reaj_ord"] = lista_pt([f"{r['n']}°" for r in novos])
    t["reaj_label"] = (f"{t['reaj_ord']} Reajuste" + ("s" if len(novos) > 1 else ""))
    per = []
    for i, r in enumerate(novos):
        ini = r["inicio"] + (" (data do orçamento)" if r["inicio"] == dados["data_base"] else "")
        per.append(f"{ini} a {r['fim']}")
    t["periodos"] = lista_pt(per)
    # INCC (FGV): o período começa no mês SEGUINTE ao orçamento (12/2023 -> 01/2024 a 12/2024). Nenhum período começa
    # na data do orçamento, então ela é informada à parte, sem parecer que 01/2024 seja a data do orçamento (07/12/2026).
    if novos and not any(r["inicio"] == dados["data_base"] for r in novos) and novos[0]["n"] == 1:
        t["periodos"] += f", contados a partir da data do orçamento ({dados['data_base']})"
    t["base_txt"] = base  # anual / mensal / total
    return t

# ---------------------------------------------------------------------------
# DOCX helpers
# ---------------------------------------------------------------------------
from docx import Document
from docx.shared import Pt, Cm, Emu
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_TAB_ALIGNMENT
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

def novo_doc(fonte, tam, margens):
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = fonte; st.font.size = Pt(tam)
    rpr = st.element.get_or_add_rPr()
    rf = rpr.find(qn("w:rFonts"))
    if rf is None: rf = OxmlElement("w:rFonts"); rpr.append(rf)
    for k in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"): rf.set(qn(k), fonte)
    st.paragraph_format.space_before = Pt(0); st.paragraph_format.space_after = Pt(0)
    s = doc.sections[0]
    s.page_width = Emu(7560310); s.page_height = Emu(10692130)
    s.left_margin, s.right_margin, s.top_margin, s.bottom_margin = [Cm(x) for x in margens]
    return doc

def par(doc_or_cell, texto="", bold=False, italic=False, align=None, size=None, after=0,
        before=0, indent_first=None, underline=False, line=None, keep=False):
    p = doc_or_cell.add_paragraph()
    if texto: run(p, texto, bold, italic, size, underline)
    if align: p.alignment = align
    pf = p.paragraph_format
    pf.space_after = Pt(after); pf.space_before = Pt(before)
    if indent_first is not None: pf.first_line_indent = Cm(indent_first)
    if line: pf.line_spacing = line
    if keep: pf.keep_with_next = True
    return p

def run(p, texto, bold=False, italic=False, size=None, underline=False):
    r = p.add_run(texto); r.bold = bold; r.italic = italic; r.underline = underline
    if size: r.font.size = Pt(size)
    return r

def achar_brasao(dados):
    cands = [dados.get("brasao")] + [os.path.join(os.path.dirname(os.path.abspath(__file__)), n)
                                     for n in ("brasao.png", "brasao.jpg")]
    for c in cands:
        if c and os.path.exists(c): return c
    return None

def run_md(p, texto):
    """Escreve texto com trechos **em negrito**."""
    partes = texto.split("**")
    for i, t_ in enumerate(partes):
        if t_: run(p, t_, bold=(i % 2 == 1))

def brasao(doc, largura_cm=1.9):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if BRASAO_PATH: p.add_run().add_picture(BRASAO_PATH, width=Cm(largura_cm))
    else: run(p, "[BRASÃO]", bold=True)
    return p

def borda_inferior(p):
    pPr = p._p.get_or_add_pPr(); b = OxmlElement("w:pBdr"); bt = OxmlElement("w:bottom")
    for k, v in (("w:val", "single"), ("w:sz", "6"), ("w:space", "1"), ("w:color", "000000")):
        bt.set(qn(k), v)
    b.append(bt); pPr.append(b)

def campo(p, instr, size=None, italic=False):
    for tipo, txt in (("begin", None), (None, instr), ("separate", None), (None, "1"), ("end", None)):
        r = p.add_run(); r.italic = italic
        if size: r.font.size = Pt(size)
        if tipo:
            fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), tipo); r._r.append(fc)
        elif txt == instr:
            it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = f" {instr} "
            r._r.append(it)
        else:
            r.text = txt

def tabela_bordas(t):
    tbl = t._tbl; tblPr = tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{lado}")
        for k, v in (("w:val", "single"), ("w:sz", "4"), ("w:space", "0"), ("w:color", "000000")):
            e.set(qn(k), v)
        b.append(e)
    tblPr.append(b)

def sem_bordas(t):
    tblPr = t._tbl.tblPr; b = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{lado}"); e.set(qn("w:val"), "nil"); b.append(e)
    tblPr.append(b)

def cel(c, texto, bold=False, align=WD_ALIGN_PARAGRAPH.CENTER, size=None):
    c.text = ""; p = c.paragraphs[0]; p.alignment = align
    run(p, texto, bold, size=size); c.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER

def larguras(t, cms):
    t.autofit = False
    grid = t._tbl.tblGrid
    for i, gc in enumerate(grid.findall(qn("w:gridCol"))):
        if i < len(cms): gc.set(qn("w:w"), str(int(cms[i] * 567)))
    for row in t.rows:
        trPr = row._tr.get_or_add_trPr(); cs = OxmlElement("w:cantSplit"); trPr.append(cs)
        for i, w in enumerate(cms): row.cells[i].width = Cm(w)

def cabecalho_om(doc, om_nome, estilo_om="italico_sublinhado", tam=None, bold_md=True):
    brasao(doc)
    par(doc, "MINISTÉRIO DA DEFESA", bold=bold_md, align=WD_ALIGN_PARAGRAPH.CENTER, size=tam)
    par(doc, "COMANDO DA AERONÁUTICA", bold=(estilo_om == "negrito"), align=WD_ALIGN_PARAGRAPH.CENTER, size=tam)
    if estilo_om == "negrito":
        p = par(doc, om_nome, bold=True, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER, size=tam)
        borda_inferior(p)
    else:
        par(doc, om_nome, italic=True, underline=True, align=WD_ALIGN_PARAGRAPH.CENTER, size=tam)

def assinatura(doc, funcao, before=36):
    """Padrão do termo: só linha e cargo, sem nome de pessoa (evita erro quando o titular muda)."""
    par(doc, "_______________________________________", align=WD_ALIGN_PARAGRAPH.CENTER, before=before, keep=True)
    par(doc, funcao, align=WD_ALIGN_PARAGRAPH.CENTER)

def quadro_complemento(ws, comp, calc, r0, ultima, borda, F, cen, MOEDA, Font, Alignment, L, com_termo=True):
    """Quadro curto: reajuste sobre as unidades suprimidas no período anterior ao TA. Retorna a última linha usada."""
    LAR = "FCE4D6"
    ws.merge_cells(start_row=r0, start_column=1, end_row=r0, end_column=ultima)
    c = ws.cell(r0, 1, f"COMPLEMENTO – REAJUSTE SOBRE AS UNIDADES SUPRIMIDAS PELO {comp['doc'].upper()} "
                       f"NO PERÍODO DE {comp['periodo']} (ANTES DA SUPRESSÃO)")
    c.font = Font(name="Arial", size=12, bold=True); c.fill = F(LAR); c.alignment = cen
    for cc in range(1, ultima + 1): ws.cell(r0, cc).border = borda
    ws.row_dimensions[r0].height = 30
    hdr = ["ITEM", "DESCRIÇÃO/ ESPECIFICAÇÃO", "QTD SUPRIMIDA", "REAJUSTE", "VALOR UNIT MENSAL ANTES DO REAJUSTE",
           "VALOR UNIT MENSAL REAJUSTADO", "DIFERENÇA UNIT MENSAL", "MESES NO PERÍODO", "VALOR DEVIDO"]
    rh = r0 + 1
    for i, h in enumerate(hdr):
        c = ws.cell(rh, i + 1, h); c.font = Font(name="Arial", size=10, bold=True); c.fill = F("D9D9D9")
        c.alignment = cen; c.border = borda
    ws.row_dimensions[rh].height = 45
    r = rh
    for ln in comp["linhas"]:
        r += 1
        vals = [ln["item"], ln["descricao"], ln["delta"], f"{ln['reajuste']}° ({ln['ini']:%d/%m/%Y} a {ln['fim']:%d/%m/%Y})",
                float(ln["u_atual"]), float(ln["u_novo"]), f"=F{r}-E{r}", float(round(ln["meses"], 4)),
                f"=ROUND(C{r}*G{r}*H{r},2)"]
        for i, v in enumerate(vals):
            c = ws.cell(r, i + 1, v); c.font = Font(name="Arial", size=10); c.alignment = cen; c.border = borda
            if i in (4, 5, 6, 8): c.number_format = MOEDA
            if i == 7: c.number_format = "0.0000"
        ws.row_dimensions[r].height = 52
    r += 1
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=8)
    c = ws.cell(r, 1, "TOTAL DO COMPLEMENTO"); c.font = Font(name="Arial", size=11, bold=True); c.alignment = cen
    c = ws.cell(r, 9, f"=SUM(I{rh+1}:I{r-1})"); c.number_format = MOEDA; c.font = Font(name="Arial", size=11, bold=True)
    c.alignment = cen
    for cc in range(1, 10): ws.cell(r, cc).border = borda; ws.cell(r, cc).fill = F(LAR)
    if not com_termo:
        return r
    r += 1
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=8)
    c = ws.cell(r, 1, f"VALOR DO TERMO = DIFERENÇA DO VALOR ANUAL ({brl(calc['valor_dif_anual'])}) + COMPLEMENTO "
                      f"({brl(comp['total'])})")
    c.font = Font(name="Arial", size=11, bold=True); c.alignment = cen
    c = ws.cell(r, 9, float(calc["valor_termo"])); c.number_format = MOEDA
    c.font = Font(name="Arial", size=11, bold=True); c.alignment = cen
    for cc in range(1, 10): ws.cell(r, cc).border = borda; ws.cell(r, cc).fill = F("D9EAD3")
    ws.row_dimensions[r].height = 28
    return r

def obs_etapas(dados, calc, t, base, itens):
    """Observações da memória quando a supressão/acréscimo foi assinada no meio do período de um reajuste."""
    et = calc["etapas"]; k = et["k"]; alt = et["alt"]; doc = alt["documento"]
    reaj, novos, antigos = calc["reajustes"], calc["novos"], calc["antigos"]
    comp = calc.get("complemento")
    bl = base.lower()
    d = lambda x: f"{x:%d/%m/%Y}"
    rk = reaj[k - 1]; tot_ini = et["totais_ini"]; totais = calc["totais"]
    obs = []
    n = len(novos)
    if n > 1:
        partes = [f"o {r['n']}° Reajuste referente ao período de {r['inicio']}"
                  f"{' (data do orçamento)' if r['inicio']==dados['data_base'] else ''} a {r['fim']}" for r in novos]
        obs.append(f"O presente {t['inst_curto'].split(' ',1)[1].lower()} contém {n} ({NUM_EXT[n]}) reajustes: "
                   + lista_pt(partes) + ".")
    else:
        obs.append(f"O presente {t['inst_curto'].split(' ',1)[1].lower()} refere-se ao {rk['n']}° Reajuste, "
                   f"período de {rk['inicio']}{' (data do orçamento)' if rk['inicio']==dados['data_base'] else ''} a {rk['fim']}.")
    if antigos:
        obs.append("As colunas em amarelo indicam reajustes já aplicados (" +
                   lista_pt([f"{r['n']}° Reajuste – {r.get('documento','documento anterior')}" for r in antigos])
                   + "); as colunas em verde indicam o(s) reajuste(s) objeto do presente instrumento.")
    obs.append(f"O {doc}, assinado em {alt['data_assinatura']}, promoveu {alt['descricao']}. A supressão/acréscimo "
               "altera as quantidades, e não os preços: por isso os valores unitários seguem reajustados desde a "
               "data-base, sem mudança.")
    seguintes = [r for r in reaj[k:]]
    txt = (f"Como o {doc} foi assinado durante o {rk['n']}° reajuste, o valor {bl} desse reajuste foi dividido em "
           f"2 (duas) etapas. 1ª etapa ({d(et['ini1'])} a {d(et['fim1'])}): o contrato ainda tinha as quantidades "
           f"iniciais (coluna QUANTIDADE INICIAL), e o valor {bl} passou de {brl(tot_ini[k-1])} para "
           f"{brl(tot_ini[k])}. 2ª etapa (a partir de {d(et['ini2'])}): com a quantidade atual, o valor {bl} da "
           f"1ª etapa de cada item foi multiplicado pela quantidade atual e dividido pela quantidade inicial, "
           f"passando a {brl(totais[k])}.")
    if seguintes:
        txt += (f" O {lista_pt([str(r['n']) + '°' for r in seguintes])} reajuste incide somente sobre a quantidade "
                f"atual, resultando em {brl(calc['total_novo'])}.")
    obs.append(txt)
    dif = calc["valor_dif_anual"]
    txt = (f"O valor do termo é calculado sobre a quantidade atual (quadro CÁLCULO DO VALOR DO TERMO): diferença entre "
           f"o valor {bl} reajustado ({brl(calc['total_novo'])}) e o valor {bl} atual do contrato, com a quantidade "
           f"atual e {'sem estes reajustes' if n > 1 else 'sem este reajuste'} ({brl(calc['total_atual'])}), igual a "
           f"{brl(dif)}.")
    if not antigos and tot_ini[0] != calc["total_atual"]:
        delta = tot_ini[0] - calc["total_atual"]
        txt += (f" O valor {bl} atual corresponde ao valor {bl} inicial ({brl(tot_ini[0])}) "
                f"{'menos as unidades suprimidas' if delta > 0 else 'mais as unidades acrescidas'} "
                f"({brl(abs(delta))}).")
    txt += " As unidades suprimidas não entram nessa diferença."
    obs.append(txt)
    if comp:
        obs.append(f"As unidades suprimidas existiram até a véspera da assinatura do {doc} ({comp['periodo']}). "
                   "O reajuste devido sobre elas nesse período está no quadro COMPLEMENTO: quantidade suprimida × "
                   f"diferença do valor unitário mensal × meses, no total de {brl(comp['total'])}. Assim, cada "
                   "unidade é contada uma única vez: as que continuam no contrato, na diferença "
                   f"{bl}; as suprimidas, apenas nos meses em que existiram.")
        obs.append(f"Valor do {t['inst_curto']}: {brl(dif)} + {brl(comp['total'])} = {brl(calc['valor_termo'])}.")
    else:
        obs.append(f"Valor do {t['inst_curto']}: {brl(calc['valor_termo'])}.")
    ajs = []
    for it in itens:
        for j, v in sorted(it.get("ajustes_ini", {}).items()):
            nome = f"{reaj[j-1]['n']}° reajuste" + (" (1ª etapa)" if j == k else "")
            ajs.append(f"{brl(v)} no item {it['item']}, no {nome}")
        if it.get("ajuste_e2"):
            ajs.append(f"{brl(it['ajuste_e2'])} no item {it['item']}, na 2ª etapa do {rk['n']}° reajuste")
        for j, v in sorted(it.get("ajustes", {}).items()):
            if j > k:
                ajs.append(f"{brl(v)} no item {it['item']}, no {reaj[j-1]['n']}° reajuste")
    if ajs:
        obs.append("Os valores foram arredondados em 2 (duas) casas decimais a cada etapa. Para que os totais "
                   "coincidam exatamente com a Calculadora do Cidadão, foi lançado o ajuste de arredondamento de "
                   f"{lista_pt(ajs)} (item de maior valor), conforme fórmula da respectiva célula.")
    else:
        obs.append("Os valores foram arredondados em 2 (duas) casas decimais a cada etapa e os totais coincidem "
                   "com a Calculadora do Cidadão.")
    return obs


# ---------------------------------------------------------------------------
# 1) MEMÓRIA DE CÁLCULO (xlsx)
# ---------------------------------------------------------------------------
def gerar_memoria_mensal(dados, calc, t, caminho):
    """Memória de cálculo MENSAL (supressão/acréscimo no meio de um reajuste) – modelo da SCON de 01/12/2026."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter as L
    from openpyxl.worksheet.pagebreak import Break
    m = calc["mensal"]; et = calc["etapas"]; reaj = calc["reajustes"]; itens = dados["itens"]
    alt = et["alt"]; doc = alt["documento"]; sup = et.get("supressao", True)
    novos, antigos = m["novos"], m["antigos"]
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Memória de Cálculo"
    fino = Side(style="thin", color="7F7F7F"); B = Border(left=fino, right=fino, top=fino, bottom=fino)
    cen = Alignment(horizontal="center", vertical="center", wrap_text=True)
    esq = Alignment(horizontal="left", vertical="center", wrap_text=True)
    topo = Alignment(horizontal="left", vertical="top", wrap_text=True)
    MO = '[$R$-416] #,##0.00'
    def Fl(c): return PatternFill("solid", fgColor=c)
    AZUL, CINZA, AMAR, LAR, VERDE, VERDE2, LILAS = "BDD7EE", "D9D9D9", "FFF2CC", "FCE4D6", "E2EFDA", "C6EFCE", "E4DFEC"
    AZ_TXT = "0000FF"
    def cel(r, c, v=None, b=False, s=10, al=cen, fill=None, fmt=None, borda=True, cor="000000", it=False):
        x = ws.cell(r, c, v)
        x.font = Font(name="Arial", size=s, bold=b, color=cor, italic=it); x.alignment = al
        if fill: x.fill = Fl(fill)
        if fmt: x.number_format = fmt
        if borda: x.border = B
        return x
    def faixa(r, c1, c2, v, **kw):
        ws.merge_cells(start_row=r, start_column=c1, end_row=r, end_column=c2)
        for c in range(c1, c2 + 1):
            cel(r, c, None, fill=kw.get("fill"), borda=kw.get("borda", True))
        return cel(r, c1, v, **kw)
    d = lambda x: f"{x:%d/%m/%Y}"
    ma = lambda ym: f"{ym[1]:02d}/{ym[0]}"
    MES3 = ["", "JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"]
    nq = len(reaj)
    NC = max(5 + nq, 4 + len(novos))
    larg = [10, 34] + [16] * (NC - 2)
    for i, w in enumerate(larg, start=1):
        ws.column_dimensions[L(i)].width = w
    ct = dados["contrato"]
    # ---------------- título
    r = 1
    faixa(r, 1, NC, f"MEMÓRIA DE CÁLCULO MENSAL PARA REAJUSTE DO CONTRATO {ct}", b=True, s=13, fill=AZUL)
    ws.row_dimensions[r].height = 24
    r = 2
    faixa(r, 1, NC, f"Índice: {dados['indice']['nome']} · Data do orçamento (data-base): {dados['data_base']} · "
          f"Vigência: {d(m['inicio'])} a {d(m['fim'])} ({m['n_meses']} meses) · {doc} "
          f"({'supressão' if sup else 'alteração quantitativa'}) assinado em {alt['data_assinatura']}", s=9, it=True)
    ws.row_dimensions[r].height = 26
    r = 3
    faixa(r, 1, NC, "LEGENDA: células com texto AZUL são dados de entrada (quantidades, preços iniciais e índices) e "
          "podem ser editadas; as demais são fórmulas e recalculam sozinhas.", s=8, it=True, fill=AMAR, al=esq)
    # ---------------- QUADRO 1
    r = 5
    faixa(r, 1, NC, f"QUADRO 1 – PREÇO UNITÁRIO MENSAL DE CADA ITEM (o reajuste muda o preço; o {doc} muda a quantidade)",
          b=True, fill=CINZA, al=esq)
    r = 6
    hdr = ["ITEM", "DESCRIÇÃO", "QTD INICIAL", f"QTD ATUAL\n(após o {doc})", "PREÇO INICIAL"]
    for k, rr_ in enumerate(reaj, start=1):
        hdr.append(f"{rr_['n']}º REAJUSTE\níndice {rr_['inicio'][:3]}{rr_['inicio'][-2:]} a "
                   f"{rr_['fim'][:3]}{rr_['fim'][-2:]}" + ("\n(já aplicado)" if not rr_.get("novo", True) else ""))
    for c, h in enumerate(hdr, start=1):
        cel(r, c, h, b=True, s=9, fill=AZUL if c <= 5 else (CINZA if not reaj[c - 6].get("novo", True) else VERDE2))
    for c in range(len(hdr) + 1, NC + 1): cel(r, c, None, fill=AZUL)
    ws.row_dimensions[r].height = 44
    r = 7
    faixa(r, 1, 5, "índice acumulado no período (Calculadora do Cidadão)", s=9, it=True, fill=CINZA,
          al=Alignment(horizontal="right", vertical="center"))
    COLP = {}   # nível de preço -> coluna do Quadro 1
    COLP[0] = 5
    for k, rr_ in enumerate(reaj, start=1):
        COLP[k] = 5 + k
        cel(r, 5 + k, float(D(str(rr_["indice_pct"])) / 100), b=True, fmt="0.000000%", cor=AZ_TXT,
            fill=VERDE2 if rr_.get("novo", True) else CINZA)
    for c in range(5 + nq + 1, NC + 1): cel(r, c, None, fill=CINZA)
    r1 = 8
    for j, it in enumerate(itens):
        rr = r1 + j
        mud = it["_qi"] != it["_q"]
        cel(rr, 1, it["item"])
        cel(rr, 2, it["descricao"], s=8, al=esq)
        cel(rr, 3, float(it["_qi"]), cor=AZ_TXT, fill=AMAR if mud else None)
        cel(rr, 4, float(it["_q"]), cor=AZ_TXT, b=mud, fill=LAR if mud else None)
        cel(rr, 5, float(it["unit_mensal"][0]), fmt=MO, cor=AZ_TXT)
        for k in range(1, nq + 1):
            cel(rr, 5 + k, f"=ROUND({L(4 + k)}{rr}*(1+{L(5 + k)}$7),2)", fmt=MO)
        for c in range(5 + nq + 1, NC + 1): cel(rr, c, None)
        ws.row_dimensions[rr].height = 30
    r2_ = r1 + len(itens) - 1
    RQI, RQA = r2_ + 1, r2_ + 2
    qi_txt = " / ".join(fmt_qtd(it["_qi"]) for it in itens); qa_txt = " / ".join(fmt_qtd(it["_q"]) for it in itens)
    faixa(RQI, 1, 4, f"VALOR MENSAL DO CONTRATO com a QUANTIDADE INICIAL ({qi_txt})", b=True, s=9, al=esq, fill=AMAR)
    faixa(RQA, 1, 4, f"VALOR MENSAL DO CONTRATO com a QUANTIDADE ATUAL ({qa_txt})", b=True, s=9, al=esq, fill=LAR)
    ta_ym = m["ta_ym"]
    def efe(rr_):
        dd_, mm_, aa_ = map(int, rr_["efeitos"].split("/")); return (aa_, mm_)
    for k in range(0, nq + 1):
        c = 5 + k
        aplica_qi = k == 0 or efe(reaj[k - 1]) < ta_ym
        if aplica_qi:
            cel(RQI, c, f"=SUMPRODUCT($C${r1}:$C${r2_},{L(c)}{r1}:{L(c)}{r2_})", b=True, fmt=MO, fill=AMAR)
        else:
            cel(RQI, c, "não se aplica", s=8, it=True, fill=AMAR)
        cel(RQA, c, f"=SUMPRODUCT($D${r1}:$D${r2_},{L(c)}{r1}:{L(c)}{r2_})", b=True, fmt=MO,
            fill=VERDE2 if k == nq else LAR)
    for c in range(5 + nq + 1, NC + 1):
        cel(RQI, c, None, fill=AMAR); cel(RQA, c, None, fill=LAR)
    REF = lambda nivel, tipo: f"${L(COLP[nivel])}${RQI if tipo == 'inicial' else RQA}"
    # ---------------- QUADRO 2
    # alturas explícitas em todas as linhas acima (para planejar as quebras de página)
    for x in range(1, RQA + 2):
        if ws.row_dimensions[x].height is None:
            ws.row_dimensions[x].height = {3: 22, 4: 8, RQI: 26, RQA: 26, RQA + 1: 10}.get(x, 16)
    cols = ["inicial", "ta"] + novos
    CQ = {k: 3 + i for i, k in enumerate(cols)}   # coluna de cada série
    LQ = 2 + len(cols)                            # última coluna do Quadro 2 (mesclada até NC)
    T2 = ("QUADRO 2 – VALOR MENSAL DO CONTRATO, MÊS A MÊS, ATÉ O FIM DA VIGÊNCIA (quantidade do mês × preço "
          "unitário vigente)")
    h2 = ["MÊS", f"QUANTIDADE\n(itens {' / '.join(str(it['item']) for it in itens)})", "VIGÊNCIA INICIAL\n(preço inicial)",
          f"{doc.upper()}\n{'SUPRESSÃO' if sup else 'ALTERAÇÃO'}" + (" + reajustes já aplicados" if antigos else "")]
    for j in novos:
        rj = reaj[j - 1]
        h2.append(f"{rj['n']}º REAJUSTE\n(a partir de {rj['efeitos'][3:]})\n{dados['indice']['nome']} "
                  f"{rj['inicio']} a {rj['fim']}:\n{pct(rj['indice_pct'])}")
    cores_h = [AZUL, AZUL, CINZA, LAR] + [VERDE] * len(novos)
    H_T2, H_HDR, H_MES, H_TOT, H_DIF = 18, 72, 15, 16, 40

    def ultima_col(rr_, fill=None):
        """Mescla a última coluna do Quadro 2 até a largura do Quadro 1 (NC)."""
        if LQ < NC:
            for c in range(LQ + 1, NC + 1):
                cel(rr_, c, None, fill=fill)
            ws.merge_cells(start_row=rr_, start_column=LQ, end_row=rr_, end_column=NC)

    def cab_q2(r_, cont=False):
        """Título do Quadro 2 + cabeçalho das colunas (repetido no topo de cada página)."""
        faixa(r_, 1, NC, "QUADRO 2 – VALOR MENSAL DO CONTRATO, MÊS A MÊS (continuação)" if cont else T2,
              b=True, fill=CINZA, al=esq)
        ws.row_dimensions[r_].height = H_T2
        for c, h in enumerate(h2, start=1):
            cel(r_ + 1, c, h, b=True, s=9, fill=cores_h[c - 1])
        ultima_col(r_ + 1, cores_h[-1])
        ws.row_dimensions[r_ + 1].height = H_HDR
        return r_ + 2

    # capacidade da página (pt, em escala 100%): A4 retrato, margens 0,4"/0,5", ajuste à largura.
    # Usa uma escala um pouco maior que a real para garantir que o Excel e o LibreOffice não quebrem antes.
    escala = min(1.0, ((8.27 - 0.8) * 72) / (sum(larg) * 7 * 0.75))
    CAP = ((11.69 - 1.0) * 72) / min(1.0, escala * 1.05)
    usado = sum(ws.row_dimensions[x].height for x in range(1, RQA + 2)) + H_T2 + H_HDR
    rr = cab_q2(RQA + 2)
    dbm, dba = mm_aaaa(dados["data_base"])
    pre = []
    ym0 = (m["inicio"].year, m["inicio"].month)
    y_, m_ = dba, dbm
    while (y_, m_) < ym0 and len(pre) < 24:
        pre.append((y_, m_)); m_, y_ = (1, y_ + 1) if m_ == 12 else (m_ + 1, y_)
    linhas = [("pre", ym) for ym in pre] + [("vig", l) for l in m["meses"]]
    segs = {"pre": [], "vig": []}        # blocos contínuos de linhas (separados pelas quebras de página)
    for i, (tipo, obj) in enumerate(linhas):
        precisa = H_MES + (H_TOT + H_DIF if i == len(linhas) - 1 else 0)   # último mês fica junto do TOTAL
        if usado + precisa > CAP:
            ws.row_breaks.append(Break(id=rr - 1))
            rr = cab_q2(rr, cont=True)
            usado = H_T2 + H_HDR
        sg = segs[tipo]
        if sg and sg[-1][1] == rr - 1:
            sg[-1][1] = rr
        else:
            sg.append([rr, rr])
        ym = obj if tipo == "pre" else obj["ym"]
        cel(rr, 1, f"{MES3[ym[1]]}/{str(ym[0])[2:]}", b=True, s=9)
        for c in range(3, NC + 1): cel(rr, c, None, fmt=MO, s=9)
        if tipo == "pre":
            cel(rr, 2, "—", s=9)
        else:
            l = obj
            if l["qtd"] == "inicial":
                cel(rr, 2, "=" + "&\" / \"&".join(f"$C${r1 + j}" for j in range(len(itens))), s=9)
            else:
                cel(rr, 2, "=" + "&\" / \"&".join(f"$D${r1 + j}" for j in range(len(itens))), s=9, b=True)
            cel(rr, CQ["inicial"], f"={REF(0, 'inicial')}", fmt=MO, s=9, fill=CINZA)
            cel(rr, CQ["ta"], f"={REF(l['nivel_ta'], l['qtd'])}", fmt=MO, s=9,
                fill=CINZA if l["qtd"] == "inicial" else LAR)
            fill_u = CINZA if l["qtd"] == "inicial" else LAR
            for j in novos:
                if l[j] is not None:
                    fill = AMAR if l["qtd"] == "inicial" else (VERDE if j == novos[-1] else LAR)
                    cel(rr, CQ[j], f"={REF(j, l['qtd'])}", fmt=MO, s=9, fill=fill)
                    fill_u = fill
                else:
                    fill_u = None
            ultima_col(rr, fill_u)
        ws.row_dimensions[rr].height = H_MES
        usado += H_MES
        rr += 1
    first_vig, last_vig = segs["vig"][0][0], segs["vig"][-1][1]
    for n_, (a_, b_) in enumerate(segs["pre"]):
        ws.merge_cells(start_row=a_, start_column=3, end_row=b_, end_column=NC)
        cel(a_, 3, (f"Contrato com vigência a partir de {d(m['inicio'])}. Estes meses aparecem só para mostrar o "
                    f"período do índice do 1º reajuste (a contagem começa na data do orçamento, {dados['data_base']})."
                    if n_ == 0 else "(meses anteriores à vigência – continuação)"),
            s=8, it=True, cor="595959")
    # totais e diferenças (somas por bloco, pois o cabeçalho se repete no meio da tabela)
    RT = last_vig + 1
    cel(RT, 1, "TOTAL", b=True, fill=CINZA); cel(RT, 2, f"{m['n_meses']} meses de vigência", s=8, fill=CINZA)
    for k in cols:
        c = L(CQ[k])
        cel(RT, CQ[k], "=" + "+".join(f"SUM({c}{a_}:{c}{b_})" for a_, b_ in segs["vig"]), b=True, fmt=MO, s=9,
            fill=CINZA)
    ultima_col(RT, CINZA)
    ws.row_dimensions[RT].height = H_TOT
    RD = RT + 1
    faixa(RD, 1, 2, "DIFERENÇA linha a linha para a coluna anterior (só nos meses com valor) → VALOR PARA "
          "ATUALIZAR NO SALDO DO CONTRATO", b=True, s=8, fill=CINZA, al=esq)
    cel(RD, CQ["inicial"], "não se aplica", s=8, it=True, fill=CINZA)
    ant = "inicial"
    for k in cols[1:]:
        c, p = L(CQ[k]), L(CQ[ant])
        if k == "ta":
            f = "=" + "+".join(f"SUMPRODUCT({c}{a_}:{c}{b_}-{p}{a_}:{p}{b_})" for a_, b_ in segs["vig"])
        else:
            f = "=" + "+".join(f"SUMPRODUCT(({c}{a_}:{c}{b_}<>\"\")*({c}{a_}:{c}{b_}-{p}{a_}:{p}{b_}))"
                               for a_, b_ in segs["vig"])
        cel(RD, CQ[k], f, b=True, fmt=MO, s=9, fill=LAR if k == "ta" else VERDE2)
        ant = k
    ultima_col(RD, VERDE2)
    ws.row_dimensions[RD].height = H_DIF
    # ---------------- QUADRO 3
    ws.row_breaks.append(Break(id=RD + 1))
    r = RD + 2
    faixa(r, 1, NC, f"QUADRO 3 – CÁLCULO DO VALOR DO {t['inst_curto'].upper()}", b=True, fill=VERDE2, al=esq)
    linhas3 = [("A", f"Valor do contrato inicial: {m['n_meses']} meses (total da coluna VIGÊNCIA INICIAL)",
                f"={L(CQ['inicial'])}{RT}", False),
               ("B", f"Diferença do {doc} ({'supressão' if sup else 'alteração'})", f"={L(CQ['ta'])}{RD}", False)]
    letras = "CDEFGH"
    refs_novos = []
    for i, j in enumerate(novos):
        linhas3.append((letras[i], f"Diferença do {reaj[j - 1]['n']}º reajuste (linha a linha, a partir de "
                                   f"{reaj[j - 1]['efeitos'][3:]})", f"={L(CQ[j])}{RD}", False))
        refs_novos.append(letras[i])
    lt = letras[len(novos)]; lg = letras[len(novos) + 1]
    linhas3.append((lt, f"VALOR DO {t['inst_curto'].upper()} ({' + '.join(refs_novos)})", None, True))
    linhas3.append((lg, f"Valor global do contrato após o {t['inst_curto']} (A + B + {lt})", None, False))
    ref = {}
    for letra, txt, f, fin in linhas3:
        r += 1
        faixa(r, 1, NC - 2, f"{letra})  {txt}", s=9, al=esq, b=fin, fill=VERDE2 if fin else None)
        if f is None and fin:
            f = "=" + "+".join(ref[x] for x in refs_novos)
        elif f is None:
            f = f"={ref['A']}+{ref['B']}+{ref[lt]}"
        ws.merge_cells(start_row=r, start_column=NC - 1, end_row=r, end_column=NC)
        cel(r, NC - 1, f, b=letra in refs_novos + [lt], fmt=MO, fill=VERDE2 if fin else None); cel(r, NC, None)
        ref[letra] = f"{L(NC - 1)}{r}"
        ws.row_dimensions[r].height = 28 if len(txt) > 75 else 18
    # ---------------- observações
    obs = obs_mensal(dados, calc, t)
    r += 2
    for i, o in enumerate(obs):
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=NC)
        cel(r, 1, f"{'Obs: ' if i == 0 else ''}{i + 1} - {o}", s=9, al=topo)
        for c in range(2, NC + 1): cel(r, c, None)
        ws.row_dimensions[r].height = 12.5 * (len(o) // 140 + 1) + 6
        r += 1
    for o in dados.get("observacoes_extras", []):
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=NC)
        cel(r, 1, f"{len(obs) + 1} - {o}", s=9, al=topo)
        for c in range(2, NC + 1): cel(r, c, None)
        ws.row_dimensions[r].height = 12.5 * (len(o) // 140 + 1) + 6
        r += 1; obs.append(o)
    ws.page_setup.orientation = "portrait"; ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_margins.left = ws.page_margins.right = 0.4
    ws.page_margins.top = ws.page_margins.bottom = 0.5
    ws.print_options.horizontalCentered = True
    wb.save(caminho)


def obs_mensal(dados, calc, t):
    m = calc["mensal"]; et = calc["etapas"]; reaj = calc["reajustes"]; alt = et["alt"]; doc = alt["documento"]
    sup = et.get("supressao", True); novos = m["novos"]; itens = dados["itens"]
    d = lambda x: f"{x:%d/%m/%Y}"
    def efe(r):
        dd, mm, aa = map(int, r["efeitos"].split("/")); return (aa, mm)
    ma = lambda ym: f"{ym[1]:02d}/{ym[0]}"
    prev = lambda ym: ma((ym[0] - 1, 12) if ym[1] == 1 else (ym[0], ym[1] - 1))
    obs = []
    n = len(novos)
    partes = [f"o {reaj[j-1]['n']}º, pelo {dados['indice']['nome']} de {reaj[j-1]['inicio']}"
              f"{' (data do orçamento)' if reaj[j-1]['inicio'] == dados['data_base'] else ''} a {reaj[j-1]['fim']} "
              f"({pct(reaj[j-1]['indice_pct'])}), pago a partir de {reaj[j-1]['efeitos']}" for j in novos]
    obs.append(f"O presente {t['inst_curto'].split(' ', 1)[1].lower()} contém {n} ({NUM_EXT[n]}) reajuste"
               f"{'s' if n > 1 else ''}: " + lista_pt(partes) + ".")
    obs.append(f"O contrato tem vigência de {d(m['inicio'])} a {d(m['fim'])} ({m['n_meses']} meses). Por isso o cálculo "
               f"é feito mês a mês até o fim da vigência, e a coluna VIGÊNCIA INICIAL soma o valor do contrato inicial "
               f"({m['n_meses']} × {brl(m['mens_qi'][0])} = {brl(m['totais']['inicial'])}).")
    grupos = {}
    for it in itens:
        if it["_qi"] != it["_q"]:
            grupos.setdefault((fmt_qtd(it["_qi"]), fmt_qtd(it["_q"])), []).append(str(it["item"]))
    mud = lista_pt([f"{'itens' if len(v) > 1 else 'item'} {lista_pt(v)} de {a} para {b}" for (a, b), v in grupos.items()])
    ja = ""
    if m["antigos"]:
        ja = ("; inclui os reajustes já aplicados – " + lista_pt([f"{reaj[j-1]['n']}º, "
              f"{reaj[j-1].get('documento', 'documento anterior')}" for j in m["antigos"]]) + ", a partir dos seus efeitos")
    seq = [f"VIGÊNCIA INICIAL (quantidade inicial × preço inicial, em todos os meses)",
           f"{doc} ({'supressão' if sup else 'alteração'} a partir de {ma(m['ta_ym'])}: {mud}{ja})"]
    for j in novos:
        e = efe(reaj[j - 1])
        if e < m["ta_ym"]:
            q = f"quantidade inicial até {prev(m['ta_ym'])} e atual a partir de {ma(m['ta_ym'])}"
        else:
            q = "quantidade atual"
        seq.append(f"{reaj[j-1]['n']}º reajuste (a partir de {ma(e)}, com a {q})")
    obs.append("As colunas do Quadro 2 seguem a ordem dos fatos: " + "; ".join(seq) + ".")
    vals = [m["difs"][j] for j in novos]
    obs.append(f"Valor do {t['inst_curto']} = soma das diferenças dos reajustes: "
               + " + ".join(brl(v) for v in vals) + f" = {brl(m['valor_termo'])}. Como cada mês usa a quantidade "
               "daquele mês, o reajuste das unidades suprimidas entra somente nos meses em que elas ainda existiam; "
               "cada unidade é contada uma única vez.")
    obs.append("Os valores mensais são a soma de quantidade × preço unitário reajustado, que é o que se paga em cada "
               "fatura. Por isso podem diferir em centavos da aplicação do índice diretamente sobre o valor total.")
    return obs


def gerar_memoria(dados, calc, t, caminho):
    if calc.get("mensal"):
        return gerar_memoria_mensal(dados, calc, t, caminho)
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter as L
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "MEMÓRIA DE CÁLCULO"
    reaj = calc["reajustes"]; itens = dados["itens"]
    base = dados.get("base", "ANUAL").upper()
    mostrar_unit = dados.get("mostrar_unitario", True)
    fin = Side(style="thin", color="000000"); borda = Border(left=fin, right=fin, top=fin, bottom=fin)
    F = lambda c: PatternFill("solid", fgColor=c)
    CINZA, AZUL, VERDE, AMAR, ROSA1, ROSA2 = "D9D9D9", "9FC5E8", "D9EAD3", "FFF2CC", "E6B8AF", "F4CCCC"
    cen = Alignment(horizontal="center", vertical="center", wrap_text=True)
    MOEDA = '[$R$-416] #,##0.00'

    def rot(r, prefixo=""):
        a = r["inicio"][:3] + r["inicio"][-2:]; b = r["fim"][:3] + r["fim"][-2:]
        doc = f" - {r['documento']}" if (not r.get("novo", True) and r.get("documento")) else ""
        return f"{prefixo}{r['n']}° REAJUSTE\n(DATA-BASE - {a} a {b}{doc})\níndice abaixo:"

    alts = dados.get("alteracoes_quantitativas", [])
    tem_qi = bool(alts) and any(it.get("qtd_inicial") is not None for it in itens)
    fixos = [("item", 9), ("desc", 30), ("cat", 13)] + ([("qi", 15)] if tem_qi else []) + [("qtd", 16)]
    col = 1; cols = {}
    for k, w in fixos:
        cols[k] = col; ws.column_dimensions[L(col)].width = w; col += 1
    if mostrar_unit:
        cols["u0"] = col; ws.column_dimensions[L(col)].width = 16; col += 1
        for i, r in enumerate(reaj):
            cols[f"u{i+1}"] = col; ws.column_dimensions[L(col)].width = 17; col += 1
    et = calc.get("etapas")
    LAR = "FCE4D6"
    bkeys = ["b0"] + [f"b{i+1}" for i in range(len(reaj))]
    if et:
        bkeys.insert(et["k"] + 1, "be2")
    for key in bkeys:
        cols[key] = col; ws.column_dimensions[L(col)].width = 17 if key == "b0" else (21 if et else 19); col += 1
    ultima = col - 1
    col_db = ultima + 1; ws.column_dimensions[L(col_db)].width = 14

    # Título
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ultima)
    c = ws.cell(1, 1, f"MEMÓRIA DE CÁLCULO PARA REAJUSTE DO CONTRATO {dados['contrato']}")
    c.font = Font(name="Arial", size=15); c.fill = F(AZUL); c.alignment = cen
    ws.row_dimensions[1].height = 27
    c = ws.cell(1, col_db, "DATA BASE\nDO REAJUSTE"); c.font = Font(name="Arial", size=10)
    c.fill = F(ROSA1); c.alignment = cen; c.border = borda
    m, a = mm_aaaa(dados["data_base"])
    c = ws.cell(2, col_db, date(a, m, 1)); c.number_format = "mm/yyyy"; c.fill = F(ROSA2)
    c.alignment = cen; c.font = Font(name="Arial", size=11); c.border = borda

    # Cabeçalhos (linhas 2 e 3)
    for k, _ in fixos:
        ws.merge_cells(start_row=2, start_column=cols[k], end_row=3, end_column=cols[k])
    nomes_fixos = {"item": "ITEM", "desc": "DESCRIÇÃO/ ESPECIFICAÇÃO", "cat": "CATSER OU CATMAT",
                   "qtd": "QUANTIDADE"}
    if tem_qi:
        ult = alts[-1]
        nomes_fixos["qi"] = "QUANTIDADE INICIAL"
        nomes_fixos["qtd"] = f"QUANTIDADE ATUAL\n(após {ult['documento']} – {ult['data_assinatura']})"
    for k, v in nomes_fixos.items():
        ws.cell(2, cols[k], v)
    blocos = []
    if mostrar_unit: blocos.append(("u", "VALOR UNIT INICIAL", ""))
    blocos.append(("b", f"VALOR {base} {'ATUAL (QTD ATUAL)' if alts else 'INICIAL'}", f"VALOR {base}\n"))
    def dma(x): return f"{x:%d/%m/%Y}"
    for pref, nome0, prefr in blocos:
        if pref == "b" and et:
            nome0 = f"VALOR {base} INICIAL\n(QTD INICIAL)"
        ws.merge_cells(start_row=2, start_column=cols[f"{pref}0"], end_row=3, end_column=cols[f"{pref}0"])
        ws.cell(2, cols[f"{pref}0"], nome0)
        for i, r in enumerate(reaj):
            cc = cols[f"{pref}{i+1}"]
            txt = rot(r, prefr)
            if pref == "b" and et and i + 1 == et["k"]:
                txt = (f"VALOR {base}\n{r['n']}° REAJUSTE – 1ª ETAPA\nantes do {et['alt']['documento']}\n"
                       f"{dma(et['ini1'])} a {dma(et['fim1'])}\n(QTD INICIAL)\níndice abaixo:")
            elif pref == "b" and et and i + 1 > et["k"]:
                txt = rot(r, prefr).replace("\níndice abaixo:", "\n(QTD ATUAL)\níndice abaixo:")
            elif pref == "b" and et and i + 1 < et["k"]:
                txt = rot(r, prefr).replace("\níndice abaixo:", "\n(QTD INICIAL)\níndice abaixo:")
            ws.cell(2, cc, txt)
            ci = ws.cell(3, cc, float(r["indice_pct"])); ci.number_format = "0.000000"
        if pref == "b" and et:
            r = reaj[et["k"] - 1]
            ate = f"{dma(et['ini2'])} a {dma(et['fim2'])}" if et["fim2"] else f"a partir de {dma(et['ini2'])}"
            ws.cell(2, cols["be2"], f"VALOR {base}\n{r['n']}° REAJUSTE – 2ª ETAPA\napós o {et['alt']['documento']}\n"
                                     f"{ate}\n(QTD ATUAL)")
            ws.cell(3, cols["be2"], "× QTD ATUAL ÷ QTD INICIAL")
    for rr in (2, 3):
        for cc in range(1, ultima + 1):
            c = ws.cell(rr, cc); c.border = borda; c.alignment = cen
            is_reaj = any(cc == cols.get(f"{p}{i+1}") for p in ("u", "b") for i in range(len(reaj)))
            if is_reaj:
                i = next(i for i in range(len(reaj)) for p in ("u", "b") if cols.get(f"{p}{i+1}") == cc)
                c.fill = F(VERDE if reaj[i].get("novo", True) else AMAR)
                c.font = Font(name="Arial", size=10 if rr == 2 else 11, bold=True)
            elif cc == cols.get("be2"):
                c.fill = F(LAR); c.font = Font(name="Arial", size=10 if rr == 2 else 9, bold=True)
            else:
                c.fill = F(CINZA); c.font = Font(name="Arial", size=11, bold=True)
    ws.row_dimensions[2].height = 112 if et else 70; ws.row_dimensions[3].height = 22

    # Itens
    lin0 = 4
    for j, it in enumerate(itens):
        rr = lin0 + j
        ws.cell(rr, cols["item"], it["item"]); ws.cell(rr, cols["desc"], it["descricao"])
        ws.cell(rr, cols["cat"], it.get("catser", "")); ws.cell(rr, cols["qtd"], it.get("qtd", 1)).number_format = '#,##0.###' 
        if tem_qi: ws.cell(rr, cols["qi"], it.get("qtd_inicial", it.get("qtd", 1))).number_format = '#,##0.###' 
        pares = []
        if mostrar_unit: pares.append(("u", float(D(str(it.get("valor_unit", it["valor_base"]))))))
        if et:
            k = et["k"]
            def aj_txt(aj): return (f"{'+' if aj > 0 else '-'}{abs(float(aj)):.2f}") if aj else ""
            ws.cell(rr, cols["b0"], float(it["serie_ini"][0])).number_format = MOEDA
            seq = bkeys[1:]
            for pos, key in enumerate(seq):
                ant = L(cols[bkeys[pos]])
                if key == "be2":
                    f = (f"=ROUND({ant}{rr}*{L(cols['qtd'])}{rr}/{L(cols['qi'])}{rr},2){aj_txt(it['ajuste_e2'])}"
                         if it["fator_qtd"][0] != it["fator_qtd"][1] else f"={ant}{rr}{aj_txt(it['ajuste_e2'])}")
                else:
                    j = int(key[1:]); idx = L(cols[key])
                    aj = it["ajustes_ini"].get(j) if j <= k else it["ajustes"].get(j)
                    f = f"=ROUND({ant}{rr}*(1+{idx}$3/100),2){aj_txt(aj)}"
                ws.cell(rr, cols[key], f).number_format = MOEDA
        else:
            pares.append(("b", float(D(str(it["valor_base"])))))
        for p, v0 in pares:
            ws.cell(rr, cols[f"{p}0"], v0).number_format = MOEDA
            for i in range(len(reaj)):
                ant = L(cols[f"{p}{i}"]); idx = L(cols[f"{p}{i+1}"])
                aj = it["ajustes"].get(i + 1) if p == "b" else None
                extra = (f"{'+' if aj > 0 else '-'}{abs(float(aj)):.2f}") if aj else ""
                c = ws.cell(rr, cols[f"{p}{i+1}"], f"=ROUND({ant}{rr}*(1+{idx}$3/100),2){extra}")
                c.number_format = MOEDA
        for cc in range(1, ultima + 1):
            c = ws.cell(rr, cc); c.border = borda; c.alignment = cen
            c.font = Font(name="Arial", size=10 if cc == cols["desc"] else 11)
        ws.row_dimensions[rr].height = max(45, 15 * (len(it["descricao"]) // 28 + 1))
    lin_tot = lin0 + len(itens)

    # Total (soma dos valores arredondados, conforme orientação da planilha-modelo)
    ws.merge_cells(start_row=lin_tot, start_column=1, end_row=lin_tot, end_column=cols["b0"] - 1)
    c = ws.cell(lin_tot, 1, f"VALOR {base} DO CONTRATO"); c.font = Font(name="Arial", size=14, bold=True)
    c.fill = F(VERDE); c.alignment = cen
    for key in bkeys:
        cc = cols[key]; colL = L(cc)
        formula = f"=SUM({colL}{lin0}:{colL}{lin0+len(itens)-1})"
        c = ws.cell(lin_tot, cc, formula); c.number_format = MOEDA
        c.font = Font(name="Arial", size=11, bold=True); c.alignment = cen
        if key == bkeys[-1]: c.fill = F(VERDE)
        elif key == "be2": c.fill = F(LAR)
    for cc in range(1, ultima + 1): ws.cell(lin_tot, cc).border = borda
    ws.row_dimensions[lin_tot].height = 40

    # Observações
    novos, antigos = calc["novos"], calc["antigos"]
    n = len(novos)
    obs = []
    if n > 1:
        partes = [f"o {r['n']}° Reajuste referente ao período de {r['inicio']}"
                  f"{' (data do orçamento)' if r['inicio']==dados['data_base'] else ''} a {r['fim']}" for r in novos]
        obs.append(f"O presente {t['inst_curto'].split(' ',1)[1].lower()} contém {n} ({NUM_EXT[n]}) reajustes: "
                   + lista_pt(partes) + ".")
    else:
        r = novos[0]
        obs.append(f"O presente {t['inst_curto'].split(' ',1)[1].lower()} refere-se ao {r['n']}° Reajuste, "
                   f"período de {r['inicio']}{' (data do orçamento)' if r['inicio']==dados['data_base'] else ''} a {r['fim']}.")
    if antigos:
        obs.append("As colunas em amarelo indicam reajustes já aplicados (" +
                   lista_pt([f"{r['n']}° Reajuste – {r.get('documento','documento anterior')}" for r in antigos])
                   + "); as colunas em verde indicam o(s) reajuste(s) objeto do presente instrumento.")
    for a in alts:
        obs.append(f"O {a['documento']}, assinado em {a['data_assinatura']}, promoveu {a['descricao']}. "
                   f"Os valores { {'anual':'anuais','mensal':'mensais','total':'totais'}.get(base.lower(), base.lower())} atual e reajustado foram calculados sobre a quantidade vigente após "
                   f"essa alteração (coluna QUANTIDADE ATUAL); os valores unitários seguem reajustados desde a "
                   f"data-base, pois a supressão/acréscimo altera quantidades e não preços.")
    comp = calc.get("complemento")
    if alts and comp:
        obs.append(f"Entre o início dos efeitos financeiros e a assinatura do {comp['doc']} ({comp['periodo']}), "
                   "o contrato ainda tinha as quantidades iniciais. O reajuste devido sobre as unidades depois "
                   f"suprimidas nesse período foi calculado no quadro COMPLEMENTO ({brl(comp['total'])}) e somado "
                   "ao valor do termo.")
    elif alts:
        aniv = calc["novos"][0]["efeitos"]
        obs.append(f"Para os meses entre o início dos efeitos financeiros ({aniv}) e a data de assinatura do "
                   f"{alts[-1]['documento']} ({alts[-1]['data_assinatura']}), o reajuste incide sobre as quantidades "
                   "então vigentes (QUANTIDADE INICIAL), cabendo à fiscalização apurar a diferença nas faturas "
                   "desse período com os valores unitários reajustados acima.")
    if comp:
        obs.append(f"O valor utilizado para o cálculo foi o valor {base.lower()} do contrato. Dessa forma, o valor do "
                   f"{t['inst_curto']} é de {brl(calc['valor_termo'])}, composto pela diferença entre o valor "
                   f"{base.lower()} reajustado ({brl(calc['total_novo'])}) e o valor {base.lower()} atual "
                   f"({brl(calc['total_atual'])}), de {brl(calc['valor_dif_anual'])}, acrescida do complemento de "
                   f"{brl(comp['total'])}.")
    else:
        obs.append(f"O valor utilizado para o cálculo foi o valor {base.lower()} do contrato. Dessa forma, o valor do "
               f"{t['inst_curto']} é de {brl(calc['valor_termo'])}, resultado da diferença entre o valor "
               f"{base.lower()} reajustado ({brl(calc['total_novo'])}) e o valor {base.lower()} "
               f"{'atual' if (antigos or alts) else 'inicial'} ({brl(calc['total_atual'])}).")
    if calc["ajustes_arredondamento"]:
        det = lista_pt([f"{brl(a['valor'])} no item {a['item']}, no {a['reajuste']}° reajuste"
                        for a in calc["ajustes_arredondamento"]])
        obs.append("Os valores foram arredondados em 2 (duas) casas decimais a cada reajuste. Para que os totais "
                   f"coincidam exatamente com a Calculadora do Cidadão, foi lançado o ajuste de arredondamento de "
                   f"{det} (item de maior valor), conforme fórmula da respectiva célula.")
    else:
        obs.append("Os valores foram arredondados em 2 (duas) casas decimais a cada reajuste e os totais coincidem "
                   "com a Calculadora do Cidadão.")
    if et:
        obs = obs_etapas(dados, calc, t, base, itens)
    for o in dados.get("observacoes_extras", []): obs.append(o)
    texto = "Obs: " + "\n\n".join(f"{i+1} - {o}" for i, o in enumerate(obs))
    lo = lin_tot + 1
    if et:
        r = lin_tot + 1
        cel_comp = None
        if comp:
            r = quadro_complemento(ws, comp, calc, lin_tot + 2, ultima, borda, F, cen, MOEDA, Font, Alignment, L,
                                   com_termo=False)
            cel_comp = f"I{r}"
        r += 2
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=9)
        c = ws.cell(r, 1, "CÁLCULO DO VALOR DO TERMO"); c.font = Font(name="Arial", size=12, bold=True)
        c.fill = F(VERDE); c.alignment = cen
        for cc in range(1, 10): ws.cell(r, cc).border = borda
        ultimo = calc["reajustes"][-1]
        sem = "sem estes reajustes" if len(novos) > 1 else "sem este reajuste"
        linhas = [("A", f"VALOR {base} ATUAL DO CONTRATO – quantidade atual (após o {et['alt']['documento']}), {sem}",
                   float(calc["total_atual"])),
                  ("B", f"VALOR {base} REAJUSTADO – {ultimo['n']}° reajuste, quantidade atual (total da última coluna)",
                   f"={L(cols[bkeys[-1]])}{lin_tot}"),
                  ("C", f"DIFERENÇA {base} (B − A) – reajuste sobre as unidades que continuam no contrato", None)]
        if cel_comp:
            linhas.append(("D", "COMPLEMENTO – reajuste sobre as unidades suprimidas, só nos meses em que existiam "
                                "(total do quadro acima)", f"={cel_comp}"))
            linhas.append(("E", "VALOR DO TERMO (C + D)", None))
        else:
            linhas.append(("D", "VALOR DO TERMO (C)", None))
        ref = {}
        for letra, rot_, val in linhas:
            r += 1
            ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=8)
            c = ws.cell(r, 1, f"{letra}) {rot_}"); c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            final = rot_.startswith("VALOR DO TERMO")
            c.font = Font(name="Arial", size=11, bold=final)
            if val is None and letra == "C":
                val = f"={ref['B']}-{ref['A']}"
            elif val is None:
                val = f"={ref['C']}+{ref['D']}" if cel_comp else f"={ref['C']}"
            c = ws.cell(r, 9, val); c.number_format = MOEDA; c.alignment = cen
            c.font = Font(name="Arial", size=11, bold=final)
            for cc in range(1, 10):
                ws.cell(r, cc).border = borda
                if final: ws.cell(r, cc).fill = F(VERDE)
            ws.row_dimensions[r].height = 30
            ref[letra] = f"I{r}"
        lo = r + 1
    elif comp:
        lo = quadro_complemento(ws, comp, calc, lin_tot + 2, ultima, borda, F, cen, MOEDA, Font, Alignment, L) + 1
    ws.merge_cells(start_row=lo, start_column=1, end_row=lo, end_column=ultima)
    c = ws.cell(lo, 1, texto); c.font = Font(name="Arial", size=11)
    c.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
    ws.row_dimensions[lo].height = 30 + 30 * len(obs)
    for cc in range(1, ultima + 1): ws.cell(lo, cc).border = borda

    ws.page_setup.orientation = "landscape"; ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_area = f"A1:{L(col_db)}{lo}"
    ws.page_margins.left = ws.page_margins.right = 0.4
    wb.save(caminho)

# ---------------------------------------------------------------------------
# 2) DECLARAÇÃO DE DISPONIBILIDADE ORÇAMENTÁRIA
# ---------------------------------------------------------------------------
def gerar_declaracao(dados, calc, t, caminho):
    o = dados["orcamento"]; ordn = {**DEFAULTS["ordenador"], **dados.get("ordenador", {})}
    doc = novo_doc("Arial", 11, (2.5, 1.8, 1.87, 1.4))
    brasao(doc)
    par(doc, "MINISTÉRIO DA DEFESA", bold=True, align=WD_ALIGN_PARAGRAPH.CENTER)
    par(doc, "COMANDO DA AERONÁUTICA", align=WD_ALIGN_PARAGRAPH.CENTER)
    par(doc, dados["om_contratante_nome"], align=WD_ALIGN_PARAGRAPH.CENTER)
    par(doc); par(doc)
    par(doc, "DECLARAÇÃO DE DISPONIBILIDADE ORÇAMENTÁRIA", bold=True, align=WD_ALIGN_PARAGRAPH.CENTER)
    par(doc, f"PROCESSO: {dados['nup']}", bold=True, align=WD_ALIGN_PARAGRAPH.CENTER)
    par(doc); par(doc)
    p = par(doc, align=WD_ALIGN_PARAGRAPH.JUSTIFY, indent_first=1.5, line=1.5, after=6)
    run(p, "Declaro, para fins de comprovação, que existe previsão de dotação orçamentária visando atender "
           "às necessidades refletidas no objeto do Processo Administrativo sob o NUP/PAG ")
    run(p, dados["nup"], bold=True)
    run(p, f", suficiente para assegurar o cumprimento das obrigações advindas do {t['inst_curto']}, em "
           "conformidade com o art. 167, inciso II, da Constituição Federal e o art. 18 da Lei 14.133/21, e que "
           "as despesas decorrentes da contratação ocorrerão à conta dos recursos descentralizados pela Diretoria "
           f"de Economia e Finanças da Aeronáutica, para o exercício de {o['exercicio']}, a cargo "
           f"{_artigo_om(o.get('ug_texto') or om_signataria(dados))} {o.get('ug_texto') or om_signataria(dados)}, conforme listado abaixo:")
    linhas = [("Gestão/Unidade", o.get("gestao_unidade")), ("Fonte de Recursos", o.get("fonte")),
              ("Programa de Trabalho", o.get("programa_trabalho")), ("Ação", o.get("acao")),
              ("Plano Interno", o.get("plano_interno")), ("Natureza de Despesa", o.get("natureza_despesa"))]
    linhas = [l for l in linhas if l[1]]
    for i, (k, v) in enumerate(linhas):
        par(doc, f"{k}: {v}{'.' if i == len(linhas)-1 else ';'}", align=WD_ALIGN_PARAGRAPH.JUSTIFY, line=1.5)
    par(doc)
    dt = dados.get("data_declaracao")
    if dt:
        a, m, d = map(int, dt.split("-"))
        dtxt = f"{dados.get('cidade', DEFAULTS['cidade'])}, {d} de {MESES[m]} de {a}."
    else:
        dtxt = f"{dados.get('cidade', DEFAULTS['cidade'])}, data conforme assinatura eletrônica."
    par(doc, dtxt, align=WD_ALIGN_PARAGRAPH.RIGHT, before=12)
    assinatura(doc, assinantes(dados)[2], before=60)
    doc.save(caminho)

# ---------------------------------------------------------------------------
# 3) PARECER TÉCNICO DE REAJUSTAMENTO
# ---------------------------------------------------------------------------
def gerar_parecer(dados, calc, t, caminho):
    doc = novo_doc("Arial", 11, (2.0, 2.0, 2.05, 1.5))
    ordn = {**DEFAULTS["ordenador"], **dados.get("ordenador", {})}
    aci = {**DEFAULTS["aci"], **dados.get("aci", {})}
    fis = dados.get("fiscal", {}); idx = dados["indice"]; base = dados.get("base", "ANUAL").lower()
    novos = calc["novos"]
    cabecalho_om(doc, dados["om_contratante_nome"])
    par(doc); par(doc)
    p = par(doc); run(p, "Parecer n° ", bold=True); run(p, dados["parecer_numero"])
    p = par(doc); run(p, "Processo nº ", bold=True); run(p, dados["nup"])
    par(doc)
    par(doc, "Assunto: Parecer Técnico de Reajustamento de Contrato.", after=8)
    par(doc, f"Referência: Contrato nº {dados['contrato']}", after=8)
    par(doc, f"Anexos: CONSULTA {idx['nome']}", after=10)

    def item(n, texto=None, partes=None, after=8, just=False):
        p = doc.add_paragraph()
        pf = p.paragraph_format; pf.left_indent = Cm(0); pf.space_after = Pt(after)
        pf.tab_stops.add_tab_stop(Cm(1.25))
        if just: p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        run(p, f"{n}.\t")
        for txt, b in (partes or [(texto, False)]): run(p, txt, bold=b)
        return p

    item(1, f"CONTRATO Nº: {dados['contrato']}")
    item(2, f"OM CONTRATANTE: {dados['om_contratante_sigla']}")
    p = item(3, partes=[("EMPRESA CONTRATADA: ", False)]); run(p, dados["empresa"]["nome"], italic=True)
    p = item(4, partes=[("OBJETO RESUMIDO: ", False)]); run(p, dados["objeto_resumido"], italic=True)
    item(5, "VALORES TOTAIS DO CONTRATO:", after=4)
    for h in dados["historico_valores"]:
        v = h.get("valor")
        par(doc, f"{h['documento'].upper()}: {brl(v) if v not in (None, '') else 'R$ (VALOR A PREENCHER)'}", after=2)
    par(doc, after=6)
    vt = calc["valor_termo"]
    ref = (f"referente ao {t['reaj_ord']} reajuste{'s' if len(novos)>1 else ''} do valor {base} do contrato.")
    comp = calc.get("complemento")
    if calc.get("mensal"):
        ref = (f"referente ao{'s' if len(novos)>1 else ''} {t['reaj_ord']} reajuste{'s' if len(novos)>1 else ''}, "
               + texto_valor_mensal(calc, t) + ".")
    if comp:
        ref = (f"referente ao {t['reaj_ord']} reajuste{'s' if len(novos)>1 else ''} do valor {base} do contrato "
               f"({brl(calc['valor_dif_anual'])}) e ao reajuste incidente sobre as unidades suprimidas pelo "
               f"{comp['doc']} no período de {comp['periodo']} ({brl(comp['total'])}), conforme memória de cálculo.")
    item(6, partes=[(f"VALOR DO {t['inst_curto'].upper()} A SER FIRMADO: ", False),
                    (f"{brl(vt)} ({extenso_reais(vt)})", True), (", " + ref, False)], just=True)
    item(7, f"ENQUADRAMENTO LEGAL: {dados.get('enquadramento_legal', DEFAULTS['enquadramento_legal'])}")
    # Motivo
    per = lista_pt([f"ao {r['n']}º Reajuste, calculado através do período de {r['inicio']} a {r['fim']}"
                    for r in novos])
    pcts = lista_pt([f"{pct(r['indice_pct'])} no {r['n']}º reajuste" for r in novos])
    k0 = len(calc["antigos"])
    res = lista_pt([f"{brl(calc['totais'][k0 + i + 1])} no {r['n']}º reajuste" for i, r in enumerate(novos)])
    fonte = idx.get("fonte_curta", "pesquisa abaixo")
    cons = links_indice(dados, calc)
    calc_cid = any(c.get("fonte") == "Calculadora do Cidadão" for c in cons)
    fim8 = (f"O índice de cada reajuste foi obtido na Calculadora do Cidadão (Banco Central do Brasil), com o valor de "
            f"referência de R$ 1,00, conforme consulta{'s' if len(cons) > 1 else ''} abaixo:"
            if calc_cid else f"Conforme {fonte}:")
    if calc.get("mensal"):
        mm = calc["mensal"]; alt = calc["etapas"]["alt"]
        sup_txt = "supressão" if calc["etapas"].get("supressao", True) else "alteração"
        txt8 = (f"{idx['nome']}, conforme estabelece {idx['clausula']}, referente {per}. "
                f"O reajuste corresponde ao percentual de {pcts}. Como o {alt['documento']} ({sup_txt}), assinado "
                f"em {alt['data_assinatura']}, alterou a quantidade do contrato durante o pagamento do reajuste, a "
                "memória de cálculo aplica o índice mês a mês, sobre a quantidade de cada mês, resultando no valor "
                f"mensal de {brl(mm['mens_qa'][-1])} a partir de {calc['reajustes'][mm['novos'][-1] - 1]['efeitos']}. "
                + fim8)
        item(8, partes=[("MOTIVO: Necessidade de reajuste pelo ", False), ("índice ", True), (txt8, False)], just=True)
    else:
        item(8, partes=[("MOTIVO: Necessidade de reajuste pelo ", False), ("índice ", True),
                        (f"{idx['nome']}, conforme estabelece {idx['clausula']}, referente {per}. "
                         f"O reajuste corresponde ao percentual de {pcts} sobre o valor {base} do contrato de "
                         f"{brl(calc['total_atual'])}"
                         + (f", vigente após a alteração quantitativa promovida pelo "
                            f"{dados['alteracoes_quantitativas'][-1]['documento']}, assinado em "
                            f"{dados['alteracoes_quantitativas'][-1]['data_assinatura']}"
                            if dados.get('alteracoes_quantitativas') else "")
                         + (f", resultando no valor corrigido {base} de {res}, conforme memória de cálculo. " + fim8
                            if calc_cid else f", resultando no valor corrigido {base} de {res}, conforme {fonte}:"),
                         False)], just=True)
    prints = dados.get("prints_indice", []) or []
    por_id = {str(x.get("id")): x.get("arquivo") for x in prints if isinstance(x, dict)}
    lista = [x.get("arquivo") if isinstance(x, dict) else x for x in prints]
    def _print(img, rotulo):
        if img and os.path.exists(img):
            p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.add_run().add_picture(img, width=Cm(11)); p.paragraph_format.space_after = Pt(10)
        else:
            par(doc, f"[INSERIR PRINT DA CONSULTA: {img or rotulo}]", bold=True, align=WD_ALIGN_PARAGRAPH.CENTER,
                after=10)
    for i, c in enumerate(cons):
        img = por_id.get(c["id"]) if por_id else (lista[i] if i < len(lista) else None)
        if c.get("fonte") == "Calculadora do Cidadão":
            ic = f"{c['indice_correcao']:.8f}".replace(".", ",")
            par(doc, f"Consulta do {c['titulo']}. Índice de correção no período {ic} "
                     f"({pct(c['percentual'])}).", bold=True, align=WD_ALIGN_PARAGRAPH.CENTER, after=4, keep=True)
        if img or c.get("fonte") == "Calculadora do Cidadão":
            _print(img, c["titulo"])
    for img in lista[len(cons):]:
        _print(img, "")
    item(9, "TABELA DE ITENS:")
    tb = doc.add_table(rows=1 + len(dados["itens"]), cols=5); tabela_bordas(tb)
    tb.alignment = WD_TABLE_ALIGNMENT.CENTER
    hdr = ["Item", "Descrição / Especificação", "QTD", f"Valor {base} atual", f"Valor {base} após o Reajuste"]
    for i, h in enumerate(hdr): cel(tb.rows[0].cells[i], h, size=10)
    for j, it in enumerate(dados["itens"]):
        cs = tb.rows[j + 1].cells
        cel(cs[0], str(it["item"]), size=10); cel(cs[1], it["descricao"], align=WD_ALIGN_PARAGRAPH.LEFT, size=10)
        cel(cs[2], fmt_qtd(it.get("qtd", 1)), size=10); cel(cs[3], brl(it["atual"]), size=10)
        cel(cs[4], brl(it["novo_valor"]), bold=True, size=10)
    larguras(tb, [1.2, 6.5, 1.8, 3.3, 3.6])
    par(doc, after=10)
    dbm, dba = mm_aaaa(dados["data_base"])
    par(doc, f"Isto posto, em face da análise efetuada da data do orçamento ({MESES[dbm].capitalize()}/{dba}), "
             "constante do Processo Administrativo de Gestão supracitado e no índice de reajuste oficial previsto "
             f"para o presente contrato, o {idx['nome']}, observado o interregno legal de doze meses da data do "
             f"orçamento, esta Fiscalização solicita o reajustamento do valor {base} do contrato de "
             f"{brl(calc['total_atual'])} para {brl(calc['total_novo'])}, conforme memória de cálculo em anexo, "
             f"com efeitos financeiros a contar de {calc['efeitos']}, por meio do {t['inst_curto']}, "
             "submetendo-o à consideração do(a) senhor(a) para fins de deferimento e adoção das medidas "
             "posteriores pertinentes.", align=WD_ALIGN_PARAGRAPH.JUSTIFY, indent_first=0.75, line=1.15)
    par(doc, "Data conforme assinatura eletrônica.", align=WD_ALIGN_PARAGRAPH.RIGHT, before=18)
    assinatura(doc, fis.get("funcao", "Gestor do Contrato"), before=48)
    par(doc, "Conferido por:", before=30)
    _om_ass, aci_funcao, od_funcao = assinantes(dados)
    assinatura(doc, aci_funcao, before=36)
    par(doc, "Aprovado por:", before=30)
    assinatura(doc, od_funcao, before=36)
    doc.save(caminho)

# ---------------------------------------------------------------------------
# 4) TERMO DE APOSTILAMENTO
# ---------------------------------------------------------------------------
def gerar_termo(dados, calc, t, caminho):
    doc = novo_doc("Calibri", 11, (3.0, 2.0, 2.5, 2.0))
    ug = DEFAULTS["ug_apoio"]; ordn = {**DEFAULTS["ordenador"], **dados.get("ordenador", {})}
    emp = dados["empresa"]; base = dados.get("base", "ANUAL")
    n = dados["numero_instrumento"]; ct = dados["contrato"]
    J = WD_ALIGN_PARAGRAPH.JUSTIFY; C = WD_ALIGN_PARAGRAPH.CENTER
    # Cabeçalho de página
    sec = doc.sections[0]; hp = sec.header.paragraphs[0]
    hp.paragraph_format.tab_stops.add_tab_stop(Cm(16.0), WD_TAB_ALIGNMENT.RIGHT)
    campo(hp, "PAGE", 9, True); run(hp, "/", italic=True, size=9); campo(hp, "NUMPAGES", 9, True)
    run(hp, f"\t{n}° Termo de Apostilamento ao Contrato de Despesa nº {ct}", italic=True, size=9)

    brasao(doc, 1.7)
    par(doc, "MINISTÉRIO DA DEFESA", bold=True, align=C, size=12)
    par(doc, "COMANDO DA AERONÁUTICA", bold=True, align=C, size=12)
    p = par(doc, dados.get("termo_om_nome", ug["nome"]), bold=True, italic=True, align=C, size=12); borda_inferior(p)
    par(doc)
    par(doc, f"{ORD_M[n]} TERMO DE APOSTILAMENTO", bold=True, align=C, size=12)
    par(doc, f"CONTRATO DE DESPESA N° {ct}", bold=True, align=C, size=12)
    par(doc)
    par(doc, f"Espécie: {n}° Termo de Apostilamento", after=6)
    par(doc, f"NUP: {dados['nup']}", bold=True)
    par(doc)
    tit = "Ordenadora" if ordn["feminino"] else "Ordenador"
    p = par(doc, align=J, after=6)
    om_od = om_texto_fixo(dados)
    if om_od in TEXTOS_FIXOS_OM:                       # texto fixo da OM tem prioridade
        run_md(p, TEXTOS_FIXOS_OM[om_od])
    elif dados.get("contratante_paragrafo"):           # OM sem texto fixo: texto do contrato inicial
        run_md(p, dados["contratante_paragrafo"])
    else:
        run(p, "I – CONTRATANTE: ", bold=True)
        run(p, "A União, Ministério da Defesa, por intermédio do Comando da Aeronáutica, representada pelo ")
        run(p, ug["nome"], bold=True)
        run(p, f", com sede na {ug['endereco']}, inscrito no CNPJ sob o n° {ug['cnpj']}, neste ato representada "
               f"pel{'a sua' if ordn['feminino'] else 'o seu'} {tit} de Despesas, ")
        run(p, f"{ordn['nome']} {ordn['posto']}", bold=True)
        run(p, f", nomead{'a' if ordn['feminino'] else 'o'} pela {ordn['portaria']}, publicada no {ordn['publicacao']}, "
               f"portador(a) da Matrícula Funcional n° {ordn['matricula']}.")
    p = par(doc, align=J, after=6)
    if dados.get("contratada_paragrafo"):
        run_md(p, dados["contratada_paragrafo"])
    else:
        run(p, f"II – CONTRATADA: {emp['nome']}", bold=True)
        run(p, f", inscrita no CNPJ/MF sob o n° {emp['cnpj']}, com sede {str(emp['endereco']).strip().rstrip('.')}, "
               "doravante denominado ")
        run(p, "CONTRATADO", bold=True)
        reps = emp.get("representantes") or [{"nome": emp["representante"],
                                              "feminino": emp.get("representante_feminino", False)}]
        for k, r in enumerate(reps):
            run(p, (", neste ato representado " if k == 0 else " e ") +
                f"pel{'a Sra.' if r.get('feminino') else 'o Sr.'} ")
            run(p, r["nome"], bold=True)
        run(p, ".")

    par(doc).add_run().add_break(WD_BREAK.PAGE)

    clausulas = ["OBJETO", "FINALIDADE E FUNDAMENTO LEGAL", "JUSTIFICATIVA DO APOSTILAMENTO", "VIGÊNCIA",
                 "DISPOSIÇÕES FINAIS"]
    par(doc, "CONTEÚDO", bold=True, align=C, after=12)
    for i, c in enumerate(clausulas): par(doc, f"CLÁUSULA {i+1}ª – {c}", after=6)
    par(doc).add_run().add_break(WD_BREAK.PAGE)

    def tit_cl(i): par(doc, f"CLÁUSULA {i}ª – {clausulas[i-1]}", bold=True, after=6, before=6, keep=True)
    tit_cl(1)
    par(doc, f"1.1 O objeto do Contrato de Despesa {ct} é {dados['objeto_completo']}", align=J, after=6)
    tit_cl(2)
    par(doc, f"2.1 – O presente Termo de Apostilamento tem por finalidade realizar o {t['reaj_label']}, "
             f"referente{'s' if len(calc['novos'])>1 else ''} ao{'s' if len(calc['novos'])>1 else ''} "
             f"período{'s' if len(calc['novos'])>1 else ''} de {t['periodos']}, sobre o valor {base.lower()} "
             f"do contrato, conforme índice {dados['indice']['nome']}, "
             + (f"com percentual de {pct(calc['novos'][0]['indice_pct'])}." if len(calc['novos']) == 1 else
                "com percentuais de " + lista_pt([f"{pct(r['indice_pct'])} no {r['n']}° reajuste"
                                                  for r in calc['novos']]) + "."), align=J, after=6)
    par(doc, "2.2. – Dessa maneira, o valor dos itens do contrato segue a tabela abaixo:", align=J, after=6)
    itens = dados["itens"]
    tb = doc.add_table(rows=len(itens) + 2, cols=3); tabela_bordas(tb); tb.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(["ITEM", f"VALOR {base} ANTES DO REAJUSTE", f"VALOR {base} APÓS O REAJUSTE"]):
        cel(tb.rows[0].cells[i], h, bold=True, size=10)
    for j, it in enumerate(itens):
        cs = tb.rows[j + 1].cells
        cel(cs[0], f"{it['item']} — {it['descricao']}", align=WD_ALIGN_PARAGRAPH.LEFT, size=10)
        cel(cs[1], brl(it["atual"]), size=10); cel(cs[2], brl(it["novo_valor"]), size=10)
    cs = tb.rows[-1].cells
    cel(cs[0], f"VALOR {base} DO CONTRATO", bold=True, size=10)
    cel(cs[1], brl(calc["total_atual"]), bold=True, size=10); cel(cs[2], brl(calc["total_novo"]), bold=True, size=10)
    larguras(tb, [8.0, 4.0, 4.0])
    par(doc, after=6)
    vt = calc["valor_termo"]
    p = par(doc, align=J, after=6)
    run(p, "2.3. - O valor do presente Termo de Apostilamento perfaz o valor de ")
    run(p, f"{brl(vt)} ({extenso_reais(vt)})", bold=True)
    comp = calc.get("complemento")
    if calc.get("mensal"):
        run(p, ", " + texto_valor_mensal(calc, t) + ", destinado à atualização do valor e do saldo contratual.")
    elif comp:
        run(p, f", sendo {brl(calc['valor_dif_anual'])} referente à diferença do valor {base.lower()} do contrato e "
               f"{brl(comp['total'])} referente ao reajuste incidente sobre as unidades suprimidas pelo {comp['doc']} "
               f"no período de {comp['periodo']}, destinado à atualização do valor e do saldo contratual.")
    else:
        run(p, ", destinado à atualização do valor e do saldo contratual.")
    tit_cl(3)
    par(doc, "3.1 – Considerando o interesse da Administração e o parecer favorável do fiscal do Contrato de "
             f"Despesa n° {ct} e d{'a' if ordn['feminino'] else 'o'} {tit} de Despesas, pelo reajuste do valor "
             f"contratual, conforme o Parecer Técnico de Reajustamento nº {dados['parecer_numero']}.",
        align=J, after=6)
    tit_cl(4)
    par(doc, "4.1 – O presente Termo de Apostilamento entrará em vigor na data de sua assinatura, com efeitos "
             f"financeiros a contar de {calc['efeitos']}, em decorrência da aplicação do reajuste contratual.",
        align=J, after=6)
    tit_cl(5)
    par(doc, "5.1 – Este Termo de Apostilamento está estabelecido em 02 (duas) vias de igual teor, sendo uma para "
             "a CONTRATANTE e outra para a CONTRATADA, dele sendo extraídas tantas cópias quantas forem necessárias "
             "à sua execução.", align=J, after=6)
    par(doc, "5.2 - E, por assim estarem acordadas, declaram as partes aceitar todas as condições estabelecidas nas "
             "cláusulas do presente TERMO DE APOSTILAMENTO, que, após lido e achado conforme, vai devidamente "
             "assinado pelos representantes e testemunhas abaixo:", align=J, after=6, keep=True)
    par(doc, keep=True)
    par(doc, f"{dados.get('cidade', DEFAULTS['cidade'])}, data conforme assinatura digital.",
        align=WD_ALIGN_PARAGRAPH.RIGHT, after=12, keep=True)
    linha = "_______________________________________"
    # Lado da CONTRATADA: um bloco por representante (contrato pode ter mais de um), depois as 2 testemunhas
    nomes_rep = [r["nome"] for r in emp.get("representantes", [])] or [emp["representante"]]
    dir_col = [("Pela CONTRATADA", "", "", linha, nomes_rep[0], "Representante da Empresa")]
    dir_col += [("", "", linha, n, "Representante da Empresa") for n in nomes_rep[1:]]
    dir_col += [("", "", linha, "Testemunha de Assinatura")] * 2
    esq_col = [("Pela CONTRATANTE", "", "", linha, "Gestor do Contrato"),
               ("", "", linha, assinantes(dados)[1]),
               ("", "", linha, assinantes(dados)[2])]
    esq_col += [("",)] * (len(dir_col) - len(esq_col))
    blocos = list(zip(esq_col, dir_col))
    for ib, (esq, dir_) in enumerate(blocos):
        tb = doc.add_table(rows=1, cols=2); sem_bordas(tb)
        trPr = tb.rows[0]._tr.get_or_add_trPr(); trPr.append(OxmlElement("w:cantSplit"))
        ultimo = ib == len(blocos) - 1
        for c, linhas in zip(tb.rows[0].cells, (esq, dir_)):
            c.text = ""
            for k, l in enumerate(linhas):
                pp = c.paragraphs[0] if k == 0 else c.add_paragraph()
                pp.alignment = C; run(pp, l)
                pp.paragraph_format.keep_with_next = not ultimo
        if not ultimo: par(doc, keep=True)
    doc.save(caminho)

def para_pdf(caminho, saida=None):
    """Converte um arquivo (memória .xlsx, parecer/termo .docx) para PDF com o LibreOffice em PORTUGUÊS DO BRASIL:
    números como 7.082,74 e 5,351170%. O separador decimal da planilha vem do idioma de quem converte; num servidor em
    inglês sairia 7,082.74. Devolve o caminho do PDF, ou None sem o soffice."""
    import subprocess, shutil
    if not shutil.which("soffice"):
        return None
    saida = saida or os.path.dirname(os.path.abspath(caminho))
    env = dict(os.environ, LANG="pt_BR.UTF-8", LC_ALL="pt_BR.UTF-8", LANGUAGE="pt_BR")
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", saida, caminho],
                   capture_output=True, timeout=180, env=env)
    pdf = os.path.join(saida, os.path.splitext(os.path.basename(caminho))[0] + ".pdf")
    return pdf if os.path.exists(pdf) else None


def verificar_ultima_pagina(docx_path):
    """Regra: a última página do termo deve ter ao menos um item (5.2) antes das assinaturas."""
    import subprocess, tempfile, shutil
    if not shutil.which("soffice") or not shutil.which("pdftotext"):
        print("AVISO: não foi possível verificar a última página do termo (sem soffice/pdftotext)."); return
    tmp = tempfile.mkdtemp()
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", tmp, docx_path],
                   capture_output=True, timeout=120)
    pdf = os.path.join(tmp, os.path.splitext(os.path.basename(docx_path))[0] + ".pdf")
    if not os.path.exists(pdf): print("AVISO: falha ao converter o termo para PDF."); return
    txt = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True).stdout
    ultima = txt.split("\f")[-2] if txt.endswith("\f") else txt.split("\f")[-1]
    if "5.2" in ultima or "5.1" in ultima:
        print("OK: última página do termo contém item de texto antes das assinaturas.")
    else:
        print("AVISO: última página do termo ficou só com assinaturas - ajustar quebra de página.")

# ---------------------------------------------------------------------------
def checar(dados, hoje=None):
    """Quadro de checagem (obrigatório antes de gerar). Devolve lista de
    {"campo", "status": "OK"|"ATENCAO"|"FALTA", "valor", "mensagem"}. Não gerar se houver "FALTA"."""
    hoje = hoje or date.today()
    q = []
    def add(campo, status, valor="", msg=""): q.append({"campo": campo, "status": status, "valor": valor, "mensagem": msg})
    obrig = [("contrato", "Nº do contrato"), ("nup", "NUP/PAG"), ("om_contratante_nome", "OM contratante"),
             ("objeto_completo", "Objeto completo"), ("objeto_resumido", "Objeto resumido"),
             ("data_base", "Data do orçamento (data-base)"), ("parecer_numero", "Nº do Parecer Técnico"),
             ("numero_instrumento", "Nº do apostilamento")]
    for k, nome in obrig:
        v = dados.get(k)
        add(nome, "OK" if v not in (None, "") else "FALTA", v if v is not None else "",
            "" if v not in (None, "") else "Informar manualmente")
    emp = dados.get("empresa") or {}
    falt = [k for k in ("nome", "cnpj", "endereco", "representante") if not emp.get(k)
            and not (k == "representante" and emp.get("representantes"))]
    add("Empresa (II – CONTRATADA)", "FALTA" if falt else "OK", emp.get("nome", ""),
        ("Faltam: " + ", ".join(falt)) if falt else "")
    idx = dados.get("indice") or {}
    add("Índice e cláusula", "OK" if idx.get("nome") and idx.get("clausula") else "FALTA",
        f"{idx.get('nome','')} – {idx.get('clausula','')}")
    # OM do Ordenador / texto fixo
    ordn = {**DEFAULTS["ordenador"], **dados.get("ordenador", {})}
    om_od = om_texto_fixo(dados)
    _om_ass, aci_f, od_f = assinantes(dados)
    add("Assinaturas (parecer, declaração e termo)", "OK", f"{aci_f} / {od_f}")
    if om_od in TEXTOS_FIXOS_OM:
        add("I – CONTRATANTE", "OK", f"Texto fixo {om_od}")
    elif dados.get("contratante_paragrafo"):
        add("I – CONTRATANTE", "ATENCAO", om_od, "Texto do contrato inicial (OM sem texto fixo) – conferir e, se aprovado, cadastrar como fixo")
    else:
        add("I – CONTRATANTE", "FALTA", om_od, "OM sem texto fixo: copiar o parágrafo da 1ª página do contrato inicial")
    # Itens
    itens = dados.get("itens") or []
    if not itens:
        add("Itens", "FALTA", "", "Sem itens")
    else:
        nums = [it.get("item") for it in itens]
        add("Numeração dos itens", "OK" if len(set(nums)) == len(nums) else "ATENCAO", ", ".join(map(str, nums)),
            "" if len(set(nums)) == len(nums) else "Numeração repetida – deve ser igual à do contrato")
        soma = sum(r2(D(str(it.get("valor_base", 0)))) for it in itens)
        tot = dados.get("itens_total_inicial")
        if tot is not None:
            ok = r2(D(str(tot))) == soma
            add("Soma dos itens = valor do contrato", "OK" if ok else "ATENCAO", f"{brl(soma)} × {brl(tot)}",
                "" if ok else "Soma dos itens difere do valor informado")
        fator = dados.get("fator_anual") or {"ANUAL": 12, "MENSAL": 1}.get(dados.get("base", "ANUAL").upper())
        for it in itens:
            if fator and it.get("valor_unit") is not None and it.get("qtd") is not None:
                calc_ = r2(D(str(it["valor_unit"])) * D(str(it["qtd"])) * fator)
                if calc_ != r2(D(str(it["valor_base"]))):
                    add(f"Item {it['item']} – unitário × qtd", "ATENCAO",
                        f"{brl(it['valor_unit'])} × {it['qtd']} × {fator} = {brl(calc_)} ≠ {brl(it['valor_base'])}",
                        "Unitário não bate com o valor do item – confirmar qual vale (usar observacoes_extras)")
    # Alterações / supressão
    alts = dados.get("alteracoes_quantitativas") or []
    datas = []
    for a in alts:
        try:
            d_, m_, a_ = map(int, a["data_assinatura"].split("/")); datas.append(date(a_, m_, d_))
        except Exception:
            add(f"{a.get('documento','TA')} – data", "FALTA", a.get("data_assinatura", ""), "Data dd/mm/aaaa (última assinatura)")
    if datas and datas != sorted(datas):
        add("Ordem dos TAs", "ATENCAO", "", "Datas fora de ordem cronológica")
    if alts and not any(it.get("qtd_inicial") is not None for it in itens):
        add("Quantidades da supressão", "FALTA", "", "Informar qtd_inicial dos itens alterados")
    if alts and itens:
        try:
            c_ = calcular(copy.deepcopy(dados))
        except Exception:
            c_ = None
        if c_ and c_.get("etapas"):
            if c_.get("mensal"):
                m_ = c_["mensal"]
                add("Supressão no meio do reajuste – memória mês a mês", "OK",
                    f"vigência {m_['inicio']:%d/%m/%Y} a {m_['fim']:%d/%m/%Y} ({m_['n_meses']} meses)")
            elif str(dados.get("base", "ANUAL")).upper() in ("ANUAL", "MENSAL"):
                add("Vigência do contrato (início e fim)", "FALTA", "",
                    "Supressão/acréscimo assinado no meio do período de um reajuste: a memória é feita mês a mês "
                    "até o fim da vigência (modelo da SCON). Informar vigencia_inicio e vigencia_fim.")
    # Histórico
    add("Histórico de valores (item 5 do parecer)", "OK" if dados.get("historico_valores") else "FALTA",
        len(dados.get("historico_valores") or []))
    # Reajustes / índice divulgado / prints
    reaj = dados.get("reajustes") or []
    novos = [r for r in reaj if r.get("novo", True)]
    add("Reajustes novos", "OK" if novos else "FALTA", len(novos))
    for r in novos:
        if r.get("indice_pct") in (None, ""):
            add(f"{r.get('n')}º reajuste – índice", "FALTA", "", "Consultar a Calculadora do Cidadão / FGV")
    if dados.get("data_base") and novos:
        PI = _modulo("periodo_indice")
        nome_i = idx.get("nome")
        p_ = PI.periodo(nome_i, dados["data_base"], max(r["n"] for r in novos))
        fm, fa = mm_aaaa(p_["fim"])
        if p_["regra"] == "FGV_MESMO_MES" and "DI" not in str(nome_i).upper():
            divulga = date(fa, fm, 28)                       # INCC-M sai no fim do próprio mês
        else:
            pm, pa = add_meses(fm, fa, 1); divulga = date(pa, pm, 12)
        if hoje < divulga:
            add("Índice do mês final divulgado?", "ATENCAO", p_["fim"], "Índice provavelmente ainda não divulgado")
        ed, em, ea = map(int, p_["efeitos"].split("/"))
        if hoje < date(ea, em, ed):
            add("Efeitos do último reajuste", "FALTA", p_["efeitos"], "Reajuste ainda não devido")
    prints = dados.get("prints_indice") or []
    precisa = len(novos)
    add("Prints da consulta do índice", "OK" if len(prints) >= precisa else "ATENCAO", f"{len(prints)} de {precisa}",
        "" if len(prints) >= precisa else
        "Um print por reajuste novo (anexo do parecer). Calculadora do Cidadão sempre com o valor de R$ 1,00: o print "
        "mostra só o índice do período")
    # Empenho
    o = dados.get("orcamento") or {}
    falt = [k for k in ("gestao_unidade", "fonte", "programa_trabalho", "plano_interno", "natureza_despesa", "exercicio")
            if not o.get(k)]
    add("Dados do empenho", "FALTA" if falt else "OK", "", ("Faltam: " + ", ".join(falt)) if falt else "")
    return q


def links_indice(dados, calc):
    """Uma entrada por CONSULTA (= um print no parecer), uma por reajuste novo, na ordem dos prints do parecer:
    Calculadora do Cidadão (já preenchida) ou a tabela anual da FGV (INCC).

    Regra do Controle Interno (04/12/2026): a Calculadora serve só para mostrar o ÍNDICE do período; toda consulta é
    feita com R$ 1,00, com ou sem supressão no meio do reajuste. Os valores reajustados do contrato ficam só na
    memória de cálculo. O que conferir no print: "Índice de correção no período" e "Valor percentual correspondente".
    Campos: id, n, titulo, fonte, indice, periodo, data_inicial, data_final, valor_correcao (sempre 1,00),
    indice_correcao (ex.: 1,05351170), percentual (ex.: 5,351170), valor_calculadora (ex.: 1,05), url_print."""
    fgv, ib = _modulo("indice_fgv"), _modulo("indice_bcb")
    nome = (dados.get("indice") or {}).get("nome", "")
    cod = nome.upper().replace(" ", "")
    out = []
    for r in calc["novos"]:
        tit = f"{r['n']}º reajuste: {nome} de {r['inicio']} a {r['fim']}"
        if fgv.eh_fgv(nome):
            out.append({"id": str(r["n"]), "n": r["n"], "titulo": tit, **fgv.links(nome, r["inicio"], r["fim"])})
            continue
        fator = (D(1) + D(str(r["indice_pct"])) / D(100)).quantize(D("0.00000001"), rounding=ROUND_HALF_UP)
        v1 = D(str(ib.VALOR_CONSULTA))
        out.append({"id": str(r["n"]), "n": r["n"], "titulo": tit, "fonte": "Calculadora do Cidadão",
                    "indice": cod, "periodo": f"{r['inicio']} a {r['fim']}",
                    "data_inicial": r["inicio"], "data_final": r["fim"],
                    "valor_correcao": float(v1), "indice_correcao": float(fator),
                    "percentual": float(D(str(r["indice_pct"]))), "valor_calculadora": float(r2(v1 * fator)),
                    "url_print": ib.url_calculadora(cod, r["inicio"], r["fim"]) if cod in ib.CALCULADORA else None})
    return out


def consultas_indice(dados):
    """Para o site montar as vagas de print ANTES de gerar: calcula numa cópia e devolve links_indice."""
    d = copy.deepcopy(dados)
    return links_indice(d, calcular(d))


def visao_mensal(dados, calc):
    """No modo mensal, parecer e termo trazem os valores MENSAIS (quantidade atual × preço de cada nível),
    os mesmos da memória."""
    m = calc["mensal"]
    k0 = len(calc["antigos"])
    itens = []
    for it in dados["itens"]:
        q = it["_q"]
        itens.append(dict(it, atual=r2(q * it["unit_mensal"][k0]), novo_valor=r2(q * it["unit_mensal"][-1])))
    dd = dict(dados, base="MENSAL", itens=itens)
    cc = dict(calc, totais=list(m["mens_qa"]), total_atual=m["mens_qa"][k0], total_novo=m["mens_qa"][-1])
    return dd, cc


def texto_valor_mensal(calc, t):
    m = calc["mensal"]; reaj = calc["reajustes"]
    partes = lista_pt([f"{brl(m['difs'][j])} do {reaj[j-1]['n']}º reajuste" for j in m["novos"]])
    return (f"calculado mês a mês, com a quantidade de cada mês, desde os efeitos de cada reajuste até o fim da "
            f"vigência do contrato ({m['fim']:%d/%m/%Y}): {partes}, conforme memória de cálculo")


def gerar(dados, saida, verificar_pdf=True, pdf_memoria=False):
    """API para uso em sistemas (site): recebe o dict de dados, gera os arquivos em `saida`
    e devolve {"arquivos": {...}, "resumo": {...}, "avisos": [...]}. Não imprime nada."""
    os.makedirs(saida, exist_ok=True)
    global BRASAO_PATH, CASAS_PCT
    BRASAO_PATH = achar_brasao(dados)
    fgv = _modulo("indice_fgv")
    eh_fgv = fgv.eh_fgv((dados.get("indice") or {}).get("nome"))
    CASAS_PCT = 2 if eh_fgv else 6
    if eh_fgv:
        dados.setdefault("indice", {}).setdefault("fonte_curta", "consulta abaixo")
    calc = calcular(dados); t = textos(dados, calc)
    if calc.get("etapas") and not calc.get("mensal") and str(dados.get("base", "ANUAL")).upper() in ("ANUAL", "MENSAL"):
        raise ValueError("Supressão/acréscimo assinado no meio do período de um reajuste: informe vigencia_inicio e "
                         "vigencia_fim do contrato – a memória é feita mês a mês até o fim da vigência.")
    nome = dados["contrato"].replace("/", "-")
    aditivo = dados.get("instrumento", "").lower().startswith("termo aditivo")
    inst = f"{dados['numero_instrumento']}TA" if aditivo else f"{dados['numero_instrumento']}Apost"
    arqs = {
        "memoria": os.path.join(saida, f"1 - Memoria de Calculo - CT {nome} - {inst}.xlsx"),
        "declaracao": os.path.join(saida, f"2 - Declaracao de Disponibilidade Orcamentaria - CT {nome} - {inst}.docx"),
        "parecer": os.path.join(saida, f"3 - Parecer Tecnico de Reajustamento - CT {nome} - {inst}.docx"),
        "termo": os.path.join(saida, f"4 - Termo de Apostilamento - CT {nome} - {inst}.docx"),
    }
    gerar_memoria(dados, calc, t, arqs["memoria"])
    if calc.get("mensal"):
        dd, cc = visao_mensal(dados, calc); tt = textos(dd, cc)
    else:
        dd, cc, tt = dados, calc, t
    gerar_declaracao(dd, cc, tt, arqs["declaracao"])
    gerar_parecer(dd, cc, tt, arqs["parecer"])
    if aditivo: arqs.pop("termo")
    else: gerar_termo(dd, cc, tt, arqs["termo"])
    avisos = list(calc["avisos"])
    if dados.get("checklist"):      # checklist do fiscal (SIM/NÃO), mesmo padrão do robô offline
        gerar_checklist = _modulo("checklist").gerar_checklist
        arqs["checklist"] = os.path.join(saida, f"5 - Checklist do Fiscal - CT {nome} - {inst}.docx")
        avisos += ["Checklist: " + a for a in gerar_checklist(dados, dados["checklist"], arqs["checklist"])]
    if not BRASAO_PATH: avisos.append("Brasão não encontrado - documentos saíram com [BRASÃO] no lugar.")
    if verificar_pdf and "termo" in arqs:
        import contextlib, io as _io
        buf = _io.StringIO()
        with contextlib.redirect_stdout(buf): verificar_ultima_pagina(arqs["termo"])
        msg = buf.getvalue().strip()
        if msg.startswith("AVISO"): avisos.append(msg.replace("AVISO: ", ""))
    comp = calc.get("complemento")
    resumo = {
        "regra_periodo": REGRA_PERIODO,
        "reajustes": [{"n": r["n"], "novo": r.get("novo", True), "inicio": r["inicio"], "fim": r["fim"],
                       "indice_pct": float(r["indice_pct"]), "efeitos": r["efeitos"]} for r in calc["reajustes"]],
        "valor_atual": float(calc["total_atual"]), "valor_reajustado": float(calc["total_novo"]),
        "diferenca_anual": float(calc["valor_dif_anual"]),
        "complemento_supressao": float(comp["total"]) if comp else 0.0,
        "valor_termo": float(calc["valor_termo"]), "valor_termo_extenso": extenso_reais(calc["valor_termo"]),
        "efeitos_financeiros": calc["efeitos"],
        "links_indice": links_indice(dados, calc),
    }
    mm = calc.get("mensal")
    if mm:
        resumo["memoria"] = "mensal"
        resumo["vigencia_meses"] = mm["n_meses"]
        resumo["diferenca_termo_aditivo"] = float(mm["difs"]["ta"])
        resumo["diferencas_reajustes"] = {str(calc["reajustes"][j-1]["n"]): float(mm["difs"][j]) for j in mm["novos"]}
        resumo["valor_global_atualizado"] = float(mm["valor_global"])
        resumo["valor_mensal_atual"] = float(mm["mens_qa"][len(calc["antigos"])])
        resumo["valor_mensal_reajustado"] = float(mm["mens_qa"][-1])
        # no modo mensal o "Conferir valores" do site mostra os valores mensais (os mesmos da memória)
        resumo["base_valores"] = "mensal"
        resumo["valor_atual"] = resumo["valor_mensal_atual"]
        resumo["valor_reajustado"] = resumo["valor_mensal_reajustado"]
    if pdf_memoria:
        pdf = para_pdf(arqs["memoria"])
        if pdf:
            arqs["memoria_pdf"] = pdf
        else:
            avisos.append("PDF da memória não gerado (LibreOffice/soffice não instalado).")
    return {"arquivos": arqs, "resumo": resumo, "avisos": avisos}


def main():
    dados = json.load(open(sys.argv[1], encoding="utf-8"))
    saida = sys.argv[2] if len(sys.argv) > 2 else "."
    r = gerar(dados, saida)
    res = r["resumo"]
    print("=== RESUMO ===")
    print("Regra do período:", res["regra_periodo"])
    for x in res["reajustes"]:
        print(f"{x['n']}º reajuste {'(NOVO)' if x['novo'] else '(já aplicado)'}: {x['inicio']} a {x['fim']} | "
              f"índice {pct(x['indice_pct'])} | efeitos {x['efeitos']}")
    print("Valor atual:", brl(res["valor_atual"]), "| Valor reajustado:", brl(res["valor_reajustado"]))
    if res["complemento_supressao"]:
        print("Complemento supressão:", brl(res["complemento_supressao"]))
    print("Valor do instrumento:", brl(res["valor_termo"]), "-", res["valor_termo_extenso"])
    print("Efeitos financeiros a contar de:", res["efeitos_financeiros"])
    for l in res.get("links_indice", []):
        print(f"CONSULTA {l['n']}º reajuste ({l['fonte']}): {l.get('url_print')}"
              + (f"  -> linha {l['linha_tabela']}, Acumulado 12 meses" if l.get("linha_tabela") else ""))
    for a in r["avisos"]: print(a if a.startswith("INFO") else "AVISO: " + a)
    for k, v in r["arquivos"].items(): print("ARQUIVO:", v)


if __name__ == "__main__":
    main()
