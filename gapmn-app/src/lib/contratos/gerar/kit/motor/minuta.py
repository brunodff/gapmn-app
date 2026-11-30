"""Leitura da minuta (modelo AGU - Lei 14.133) e regras fixas de montagem das cláusulas - sem IA."""
import re

from .texto import ITEM_RE, limpar, uma_linha

CLAUSULA_RE = re.compile(r"^\s*(\d{1,2})\s*\.\s*(CL[ÁA]USULA\s+.+?)\s*$", re.I)
# minuta sem o número na frente: "CLÁUSULA PRIMEIRA – OBJETO"
CLAUSULA_SEM_NUM_RE = re.compile(r"^\s*(CL[ÁA]USULA\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ]+(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]+)?)\s*[–\-—:].+?)\s*$")
_UNID = {"PRIMEIRA": 1, "SEGUNDA": 2, "TERCEIRA": 3, "QUARTA": 4, "QUINTA": 5, "SEXTA": 6, "SÉTIMA": 7, "SETIMA": 7,
         "OITAVA": 8, "NONA": 9}
_DEZ = {"DÉCIMA": 10, "DECIMA": 10, "VIGÉSIMA": 20, "VIGESIMA": 20, "TRIGÉSIMA": 30, "TRIGESIMA": 30}


def _ordinal(txt):
    p = txt.upper().split()
    if not p:
        return None
    if p[0] in _UNID and len(p) == 1:
        return _UNID[p[0]]
    if p[0] in _DEZ:
        return _DEZ[p[0]] + (_UNID.get(p[1], 0) if len(p) > 1 else 0)
    return _UNID.get(p[0])


def _cabecalho_clausula(l):
    m = CLAUSULA_RE.match(l)
    if m:
        return m.group(1), m.group(2)
    m = CLAUSULA_SEM_NUM_RE.match(l)
    if m:
        n = _ordinal(m.group(2))
        if n:
            return str(n), m.group(1)
    return None
FIM_RE = re.compile(r"^\s*\[Local\]|^\s*_{5,}|Representante legal do|^\s*TESTEMUNHAS|^\s*\d+\.\s*Respons[áa]veis\s*$", re.I)
OU_RE = re.compile(r"^\s*OU\s*$")


def ler_minuta(txt):
    linhas = limpar(txt).split("\n")
    r = {"clausulas": [], "preambulo": ""}
    pre, atual, item = [], None, None
    for l in linhas:
        if FIM_RE.search(l):
            break
        cab = _cabecalho_clausula(l)
        if cab:
            titulo = re.sub(r"\s*[–\-—:]\s*", " – ", cab[1].strip(), count=1).upper()
            atual = {"num": cab[0], "titulo": titulo, "itens": []}
            r["clausulas"].append(atual)
            item = None
            continue
        if atual is None:
            pre.append(l)
            continue
        if OU_RE.match(l) or not l.strip():
            continue
        m = ITEM_RE.match(l)
        if m and m.group(1).split(".")[0] == atual["num"]:
            item = {"num": m.group(1), "texto": m.group(2)}
            atual["itens"].append(item)
        elif item is not None:
            item["texto"] += "\n" + l
    r["clausulas"], r["duplicadas"] = _sem_repeticao(r["clausulas"])
    for c in r["clausulas"]:
        for it in c["itens"]:
            t = uma_linha(it["texto"])
            t = re.sub(r"\s+\d+(?:\.\d+)+\s*$", "", t)        # número solto no fim (ex.: "1.4.1")
            t = re.sub(r"\s*\.\.\.\s*$", "", t)
            it["texto"] = t
        c["itens"] = [i for i in c["itens"] if i["texto"]]
    r["preambulo"] = uma_linha("\n".join(pre))
    m = re.search(r"decorrente d[oa](?:\(a\))?\s+(.+?)\s*,\s*mediante", r["preambulo"], re.I)
    r["licitacao_minuta"] = m.group(1) if m else None
    m = re.search(r"representad[oa] pel[oa]\s+(.+?)\s*,\s*com sede", r["preambulo"], re.I)
    r["contratante_minuta"] = m.group(1).strip() if m else None
    return r


def _sem_repeticao(clausulas):
    """A mesma cláusula pode aparecer 2 vezes na minuta (sumário no início, opção "OU" com outro texto,
    título repetido no topo da página). Fica UMA por número: a que tem itens (a primeira, se as duas tiverem);
    também cai a cláusula sem itens cujo título já apareceu. Devolve (cláusulas, títulos descartados)."""
    por_num, ordem, fora = {}, [], []
    for c in clausulas:
        n = c["num"]
        if n not in por_num:
            por_num[n] = c
            ordem.append(n)
            continue
        guardada = por_num[n]
        if not guardada["itens"] and c["itens"]:
            por_num[n] = c          # a 1ª era só o título (sumário): fica a que tem texto
            fora.append(guardada["titulo"])
        else:
            fora.append(c["titulo"])  # repetida (ex.: opção "OU"): fica a primeira
    out = [por_num[n] for n in ordem]
    # título repetido com outro número e sem itens (sumário numerado diferente)
    vistos, final = set(), []
    for c in out:
        chave = re.sub(r"\W+", "", c["titulo"].split("–")[-1])
        if chave in vistos and not c["itens"]:
            fora.append(c["titulo"])
            continue
        vistos.add(chave)
        final.append(c)
    return final, fora


# ---------------------------------------------------------------- tipos de cláusula
def tipo_clausula(titulo):
    t = titulo.upper().split("–")[-1]
    ordem = (("GARANTIA", "garantia"), ("SUBCONTRAT", "subcontratacao"), ("REAJUSTE", "reajuste"), ("REPACTUA", "reajuste"),
             ("LGPD", "lgpd"), ("DOTA", "dotacao"), ("OMISSO", "omissos"), ("PUBLICA", "publicacao"), ("FORO", "foro"),
             ("EXTIN", "extincao"), ("ALTERA", "alteracoes"), ("PAGAMENTO", "pagamento"), ("OBJETO", "objeto"),
             ("VIG", "vigencia"), ("DO CONTRATANTE", "obrig_contratante"), ("DO CONTRATAD", "obrig_contratado"),
             ("SANÇ", "sancoes"), ("SANC", "sancoes"), ("INFRA", "sancoes"), ("EXECU", "execucao"), ("PREÇO", "preco"), ("PRECO", "preco"))
    for chave, tipo in ordem:
        if chave in t:
            return tipo
    return "outra"


def _sem_filhos(itens, pred):
    """Remove itens que casam com pred, junto com os subitens deles."""
    fora = [i["num"] for i in itens if pred(i["texto"])]
    return [i for i in itens if not any(i["num"] == f or i["num"].startswith(f + ".") for f in fora)]


def _casa(*rx):
    return lambda t: any(re.search(r, t, re.I) for r in rx)


# padrões do modelo AGU
VIG_PRAZO = _casa(r"O prazo de vig[êe]ncia da contrata[çc][ãa]o [ée] de")
VIG_AUTOMATICA = _casa(r"automaticamente prorrogado")
VIG_CONTINUO = _casa(r"vantajosidade da prorroga", r"direito subjetivo [àa] prorroga", r"prorroga[çc][ãa]o de contrato dever[áa] ser promovida",
                     r"custos n[ãa]o renov[áa]veis", r"penalizado nas san[çc][õo]es")
EXT_ESCOPO = _casa(r"extinto quando cumpridas as obriga", r"vig[êe]ncia ficar[áa] prorrogada at[ée] a conclus", r"n[ãa]o conclus[ãa]o do contrato referida")
EXT_CONTINUO = _casa(r"extinto quando vencido o prazo nele estipulado, independentemente", r"antes do prazo nele fixado, sem [ôo]nus",
                     r"pr[óo]xima data de anivers[áa]rio", r"notifica[çc][ãa]o da n[ãa]o-?\s?continuidade")
EXT_EMERG = _casa(r"art\.?\s*75,?\s*inciso\s*VIII")


def placeholders(t):
    """Lacunas do modelo viram [[...]] (amarelo)."""
    t = re.sub(r"\[\s*\.{2,}\s*\]\s*\(((?:inserir|indicar|preencher)[^)]*)\)", r"[[\1]]", t, flags=re.I)
    t = re.sub(r"\[(?!\[)([^\[\]]*)\](?!\])", r"[[\1]]", t)
    t = re.sub(r"\((inserir|indicar|preencher)[^)]*\)", lambda m: f"[[{m.group(0)}]]", t, flags=re.I)
    t = re.sub(r"\b[xX]{3,}\b", "[[xxxx]]", t)
    return t


def correcoes(t):
    t = re.sub(r"\bde de\b", "de", t)
    t = re.sub(r"Se[çc][ãa]o Judici[áa]ria de Amazonas", "Seção Judiciária do Amazonas", t)
    t = re.sub(r"\s+([,;.])", r"\1", t)
    t = re.sub(r",(?=[A-Za-zÀ-ÿ])", ", ", t)
    t = re.sub(r"(Seção Judiciária do Amazonas)(?!,)\s+para", r"\1, para", t)
    t = re.sub(r"\bLei (?=\d{1,2}\.\d{3}\b)", "Lei nº ", t)
    # contratado/contratante como parte do contrato vão em maiúsculas (padrão do CT 012)
    t = re.sub(r"\b(o|ao|do|pelo|no|O|Ao|Do|Pelo|No)\s+(contratado|contratante)\b", lambda m: f"{m.group(1)} {m.group(2).upper()}", t)
    t = re.sub(r"(sem ônus para o CONTRATANTE, quando) esta\b", r"\1 este", t)
    # número sem extenso: "30 dias" -> "30 (trinta) dias"
    t = re.sub(r"\b(\d{1,3}) (dias|meses|anos)\b", lambda m: f"{m.group(1)} ({_ext(int(m.group(1)))}) {m.group(2)}", t)
    return t


def _ext(n):
    try:
        import gerar_contrato
        return gerar_contrato._inteiro(n)
    except Exception:
        return str(n)


def renumerar(clausula_num, itens):
    """itens: [{'nivel': 0.., 'texto': ...}] -> textos com numeração sequencial (x.y, x.y.z ...)."""
    cont, out = [], []
    for it in itens:
        n = it["nivel"]
        cont = cont[:n + 1]
        while len(cont) < n + 1:
            cont.append(0)
        cont[n] += 1
        num = ".".join([str(clausula_num)] + [str(c) for c in cont])
        out.append({**it, "num": num})
    return out
