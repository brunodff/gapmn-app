"""Leitura da minuta (modelo AGU - Lei 14.133) e regras fixas de montagem das cláusulas - sem IA."""
import re

from .texto import ITEM_RE, limpar, uma_linha

CLAUSULA_RE = re.compile(r"^\s*(\d{1,2})\s*\.\s*(CL[ÁA]USULA\s+.+?)\s*$", re.I)
FIM_RE = re.compile(r"^\s*\[Local\]|^\s*_{5,}|Representante legal do|^\s*TESTEMUNHAS|^\s*\d+\.\s*Respons[áa]veis\s*$", re.I)
OU_RE = re.compile(r"^\s*OU\s*$")


def ler_minuta(txt):
    linhas = limpar(txt).split("\n")
    r = {"clausulas": [], "preambulo": ""}
    pre, atual, item = [], None, None
    for l in linhas:
        if FIM_RE.search(l):
            break
        m = CLAUSULA_RE.match(l)
        if m:
            titulo = re.sub(r"\s*[–-]\s*", " – ", m.group(2).strip(), count=1).upper()
            atual = {"num": m.group(1), "titulo": titulo, "itens": []}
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
