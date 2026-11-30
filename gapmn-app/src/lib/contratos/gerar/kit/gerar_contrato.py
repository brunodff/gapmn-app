#!/usr/bin/env python3
"""gerar_contrato.py - Contrato Inicial (SCON/GAP-MN) - gera o Termo de Contrato (.docx).

Uso:
    python3 gerar_contrato.py contrato.json saida.docx [--brasao brasao.png]
    python3 gerar_contrato.py --extenso 299970.00        (valor por extenso, em reais)

Entrada (contrato.json): ver kit/contrato_schema.json. Em resumo:
    numero, pag_tr, pag_desmembrado (opcional), licitacao, unidade (registro do cadastro de unidades
    apoiadas - o mesmo usado em Reajustes e Termos Aditivos), contratada, blocos.
O preambulo e o quadro de assinaturas sao montados AQUI a partir do cadastro da
unidade: sempre o Ordenador de Despesas da unidade que assina o contrato.

Marcacao nos textos: **negrito** e [[pendente]] (sai destacado em amarelo, sem os colchetes).
Campo do cadastro vazio vira [[pendente]] automaticamente.
Requer: python-docx.
"""
import json
import re
import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt

FONTE = "Arial"
TAM = Pt(10.5)
LARG_UTIL_CM = 17.0  # A4 (21 cm) - margens de 2 cm

# ---------------------------------------------------------------- extenso
UN = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze",
      "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"]
DZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"]
CT = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos",
      "oitocentos", "novecentos"]


def _ate999(n):
    if n == 0:
        return ""
    if n == 100:
        return "cem"
    c, r = divmod(n, 100)
    p = [CT[c]] if c else []
    if r < 20:
        if r:
            p.append(UN[r])
    else:
        d, u = divmod(r, 10)
        p.append(DZ[d] + (" e " + UN[u] if u else ""))
    return " e ".join(p)


def _inteiro(n):
    if n == 0:
        return "zero"
    grupos = []
    while n > 0:
        n, g = divmod(n, 1000)
        grupos.append(g)
    nomes = [("", ""), ("mil", "mil"), ("milhão", "milhões"), ("bilhão", "bilhões")]
    partes = []
    for i in range(len(grupos) - 1, -1, -1):
        g = grupos[i]
        if not g:
            continue
        t = "mil" if (i == 1 and g == 1) else _ate999(g) + ((" " + nomes[i][0 if g == 1 else 1]) if i else "")
        partes.append((t, g))
    s = partes[0][0]
    for k, (t, g) in enumerate(partes[1:], start=1):
        ultimo = k == len(partes) - 1
        s += (" e " + t) if (ultimo and (g < 100 or g % 100 == 0)) else (", " + t)
    return s


def extenso(valor):
    cent = round(float(valor) * 100)
    r, c = divmod(cent, 100)
    s = ""
    if r:
        s = _inteiro(r) + (" real" if r == 1 else (" de reais" if r >= 10**6 and r % 10**6 == 0 else " reais"))
    if c:
        s += (" e " if r else "") + _inteiro(c) + (" centavo" if c == 1 else " centavos")
    return s or "zero reais"


def moeda(valor):
    s = f"{float(valor):,.2f}"
    return "R$ " + s.replace(",", "X").replace(".", ",").replace("X", ".")


# ---------------------------------------------------------------- helpers docx
_RE = re.compile(r"(\*\*(?:(?!\*\*).)+\*\*|\[\[[^\]]+\]\])")


def add_runs(par, txt, bold=False, italic=False, size=None, underline=False):
    txt = "" if txt is None else str(txt)
    pos = 0
    for m in _RE.finditer(txt):
        if m.start() > pos:
            _run(par, txt[pos:m.start()], bold, italic, size, underline)
        t = m.group(0)
        if t.startswith("**"):
            add_runs(par, t[2:-2], True, italic, size, underline)
        else:
            _run(par, t[2:-2], bold, italic, size, underline, amarelo=True)
        pos = m.end()
    if pos < len(txt):
        _run(par, txt[pos:], bold, italic, size, underline)


def _run(par, text, bold, italic, size, underline, amarelo=False):
    r = par.add_run(text)
    r.bold, r.italic, r.underline = bold, italic, underline
    r.font.name = FONTE
    r._element.rPr.rFonts.set(qn("w:eastAsia"), FONTE)
    r.font.size = size or TAM
    if amarelo:
        r.font.highlight_color = WD_COLOR_INDEX.YELLOW
    return r


def para(cont, txt="", align=WD_ALIGN_PARAGRAPH.JUSTIFY, before=0, after=6, line=1.15, left_cm=0,
         keep_next=False, bold=False, size=None, underline=False, italic=False):
    p = cont.add_paragraph()
    f = p.paragraph_format
    f.alignment = align
    f.space_before, f.space_after = Pt(before), Pt(after)
    f.line_spacing = line
    f.keep_together = True
    f.keep_with_next = keep_next
    if left_cm:
        f.left_indent = Cm(left_cm)
    add_runs(p, txt, bold=bold, size=size, underline=underline, italic=italic)
    return p


def _borda_par(p, lado="bottom", sz=6):
    pPr = p._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    b = OxmlElement(f"w:{lado}")
    b.set(qn("w:val"), "single"); b.set(qn("w:sz"), str(sz)); b.set(qn("w:space"), "1"); b.set(qn("w:color"), "000000")
    pbdr.append(b)
    pPr.insert_element_before(pbdr, "w:shd", "w:tabs", "w:suppressAutoHyphens", "w:kinsoku", "w:wordWrap",
                              "w:overflowPunct", "w:topLinePunct", "w:autoSpaceDE", "w:autoSpaceDN", "w:bidi",
                              "w:adjustRightInd", "w:snapToGrid", "w:spacing", "w:ind", "w:contextualSpacing",
                              "w:mirrorIndents", "w:suppressOverlap", "w:jc", "w:textDirection", "w:textAlignment",
                              "w:textboxTightWrap", "w:outlineLvl", "w:divId", "w:cnfStyle", "w:rPr", "w:sectPr",
                              "w:pPrChange")


def _campo(par, instr, size):
    r = _run(par, "", False, False, size, False)
    for tipo, txt in (("begin", None), (None, instr), ("separate", None), (None, "1"), ("end", None)):
        if tipo:
            e = OxmlElement("w:fldChar"); e.set(qn("w:fldCharType"), tipo)
        elif txt == instr:
            e = OxmlElement("w:instrText"); e.set(qn("xml:space"), "preserve"); e.text = f" {instr} "
        else:
            e = OxmlElement("w:t"); e.text = txt
        r._element.append(e)


def _bordas_tabela(tab, visivel=True):
    tblPr = tab._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{lado}")
        e.set(qn("w:val"), "single" if visivel else "nil")
        if visivel:
            e.set(qn("w:sz"), "4"); e.set(qn("w:space"), "0"); e.set(qn("w:color"), "000000")
        b.append(e)
    tblPr.insert_element_before(b, "w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook", "w:tblCaption",
                                "w:tblDescription", "w:tblPrChange")


def _margens_celula(tab, cm):
    mar = OxmlElement("w:tblCellMar")
    for lado in ("top", "left", "bottom", "right"):
        e = OxmlElement(f"w:{lado}"); e.set(qn("w:w"), str(int(cm * 567))); e.set(qn("w:type"), "dxa")
        mar.append(e)
    tab._tbl.tblPr.insert_element_before(mar, "w:tblLook", "w:tblCaption", "w:tblDescription", "w:tblPrChange")


def _sombra(cel, cor="D9D9D9"):
    tcPr = cel._tc.get_or_add_tcPr()
    s = OxmlElement("w:shd"); s.set(qn("w:val"), "clear"); s.set(qn("w:color"), "auto"); s.set(qn("w:fill"), cor)
    tcPr.insert_element_before(s, "w:noWrap", "w:tcMar", "w:textDirection", "w:tcFitText", "w:vAlign",
                               "w:hideMark", "w:headers", "w:cellIns", "w:cellDel", "w:cellMerge", "w:tcPrChange")


def _larguras(tab, cms):
    tab.autofit = False
    grid = tab._tbl.tblGrid
    for i, gc in enumerate(grid.findall(qn("w:gridCol"))):
        gc.set(qn("w:w"), str(int(cms[i] * 567)))
    for row in tab.rows:
        for i, c in enumerate(row.cells):
            c.width = Cm(cms[i])


def _nao_quebrar_linha(row, cabecalho=False):
    trPr = row._tr.get_or_add_trPr()
    e = OxmlElement("w:cantSplit"); trPr.append(e)
    if cabecalho:
        h = OxmlElement("w:tblHeader"); trPr.append(h)


# ---------------------------------------------------------------- textos montados do cadastro
def P(v, nome):
    """valor do cadastro ou [[pendente]]"""
    v = (v or "").strip() if isinstance(v, str) else v
    return v if v else f"[[{nome}]]"


def preambulo(d):
    u, od, c = d["unidade"], d["unidade"].get("ordenador", {}), d["contratada"]
    fem_u = u.get("artigo", "do") == "da"
    fem_od = bool(od.get("feminino"))
    pelo = "pela" if fem_u else "pelo"
    o_a = "a" if fem_u else "o"
    end_u = P(u.get("endereco"), "endereço da unidade")
    nome_od = f"{P(od.get('posto'), 'posto/quadro')} {P(od.get('nome'), 'nome do Ordenador de Despesas')}"
    trat_od = "a Sra." if fem_od else "o Sr."
    rep = c.get("representante") or {}
    trat_rep = rep.get("tratamento") or "[[Sr./Sra.]]"
    rep_pelo = "pela" if trat_rep.startswith("Sra") else ("pelo" if trat_rep.startswith("Sr") else "pelo(a)")
    ato = (od.get("ato_nomeacao") or "").strip()
    portaria = ato.upper().startswith(("PORTARIA", "RESOLUÇÃO"))
    pelo_ato, publicad = ("pela", "publicada") if portaria else ("pelo", "publicado")
    return (
        f"A União, Ministério da Defesa, por intermédio do Comando da Aeronáutica, representada {pelo} "
        f"**{P(u.get('nome'), 'nome da unidade')}**, com sede na {end_u}, inscrit{o_a} no CNPJ sob o nº "
        f"{P(u.get('cnpj'), 'CNPJ da unidade')}, neste ato representad{o_a} {'pela sua Ordenadora' if fem_od else 'pelo seu Ordenador'} de Despesas, "
        f"{trat_od} **{nome_od}**, nomead{'a' if fem_od else 'o'} {pelo_ato} {P(ato, 'ato de nomeação')}, "
        f"{publicad} no {P(od.get('publicacao'), 'publicação da nomeação')}, portador{'a' if fem_od else ''} da Matrícula Funcional nº "
        f"{P(od.get('matricula'), 'matrícula')}, doravante denominad{o_a} **CONTRATANTE**, e por outro lado a empresa "
        f"**{P(c.get('razao_social'), 'razão social')}**, inscrita no CNPJ/MF sob o nº **{P(c.get('cnpj'), 'CNPJ')}**, "
        f"com sede na {P(c.get('endereco'), 'endereço da empresa')}, doravante denominado **CONTRATADO**, neste ato representado "
        f"{rep_pelo} {trat_rep} **{P(rep.get('nome'), 'representante legal')}**, conforme "
        f"{P(rep.get('instrumento'), 'procuração/atos constitutivos')}, tendo em vista o que consta no Processo nº "
        f"{texto_processo(d)} e em observância às disposições da Lei nº 14.133, de 1º de abril de 2021, e demais "
        f"legislações aplicáveis, resolvem celebrar o presente Termo de Contrato, decorrente do "
        f"**{P(d.get('licitacao'), 'modalidade e nº da licitação')}**, mediante as cláusulas e condições a seguir enunciadas."
    )


def pag_tr(d):
    return d.get("pag_tr") or d.get("processo")


def texto_processo(d):
    """Preâmbulo: PAG original (do TR) e, se houver, o PAG desmembrado logo em seguida."""
    t = P(pag_tr(d), "PAG do TR")
    if d.get("pag_desmembrado"):
        t += f", PAG desmembrado: {d['pag_desmembrado']},"
    return t


def pag_topo(d):
    """Topo do contrato: o PAG do contrato (desmembrado, se houver; senão o do TR)."""
    return P(d.get("pag_desmembrado") or pag_tr(d), "PAG")


def ementa(d):
    u = d["unidade"]
    art = "A" if u.get("artigo") == "da" else "O"
    return (f"TERMO DE CONTRATO ADMINISTRATIVO Nº {P(d.get('numero'), 'nº do contrato')}, QUE FAZEM ENTRE SI "
            f"{art} {P(u.get('nome'), 'nome da unidade').upper()} E A EMPRESA "
            f"{P(d['contratada'].get('razao_social'), 'razão social').upper()}.")


def assinaturas(d):
    u = d["unidade"]
    art, sig = u.get("artigo", "do"), P(u.get("sigla"), "sigla")
    od = "Ordenadora" if u.get("ordenador", {}).get("feminino") else "Ordenador"
    contratante = ["Gestor do Contrato", f"Agente de Controle Interno {art} {sig}", f"{od} de Despesas {art} {sig}"]
    rep = (d["contratada"].get("representante") or {}).get("nome")
    return contratante, P(rep, "representante legal")


# ---------------------------------------------------------------- blocos especiais
def bloco_reajuste(b):
    n = b.get("num", 7)
    rem = b.get("remissao")
    itens = []
    if rem:
        itens.append((0, f"{n}.1. As regras acerca do reajuste do valor contratual são aquelas definidas no Termo de "
                         f"Referência, {rem}, anexo a este Contrato."))
    else:
        itens.append((0, f"{n}.1. As regras acerca do reajuste do valor contratual são aquelas definidas no Termo de "
                         f"Referência, anexo a este Contrato."))
    itens.append((0, f"{n}.2. Para fins de reajuste, considera-se:"))
    itens.append((1, f"{n}.2.1. Data do orçamento estimado: {P(b.get('data_orcamento'), 'data do orçamento')};"))
    itens.append((1, f"{n}.2.2. Índice de reajuste: {P(b.get('indice'), 'índice de reajuste')}."))
    return itens


def bloco_dotacao(b, ug):
    """Cláusula de dotação. Destaque em amarelo campo a campo (ver campos_doc)."""
    # campos_doc = campos lidos da solicitação/nota de empenho ou confirmados na conferência: saem normais;
    # os demais saem em amarelo. Sem campos_doc: origem nota_empenho/conferida = tudo normal; senão tudo amarelo.
    if "campos_doc" in b:
        ok = set(b.get("campos_doc") or [])
    else:
        ok = set(CAMPOS_DOT) if b.get("origem") in ("nota_empenho", "conferida") else set()

    def v(chave, val, nome):
        t = P(val, nome)
        return t if (chave in ok or t.startswith("[[")) else f"[[{t}]]"
    return [
        f"Gestão/Unidade: {v('gestao_unidade', b.get('gestao_unidade') or (f'00001/{ug}' if ug else ''), 'Gestão/Unidade')}",
        f"Fonte de Recursos: {v('fonte', b.get('fonte'), 'fonte')}",
        f"Programa de Trabalho: {v('programa_trabalho', b.get('programa_trabalho'), 'PTRES')}",
        f"Elemento de Despesa: {v('natureza_despesa', b.get('natureza_despesa'), 'natureza de despesa')}",
        f"Plano Interno: {v('plano_interno', b.get('plano_interno'), 'PI')}",
        f"Nota de Empenho: {v('nota_empenho', b.get('nota_empenho'), '____NE______')}",
    ]


CAMPOS_DOT = ("gestao_unidade", "fonte", "programa_trabalho", "natureza_despesa", "plano_interno", "nota_empenho")


# ---------------------------------------------------------------- documento
def gerar(d, saida, brasao=None):
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name, st.font.size = FONTE, TAM
    st.element.rPr.rFonts.set(qn("w:eastAsia"), FONTE)
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.top_margin = sec.bottom_margin = sec.left_margin = sec.right_margin = Cm(2)
    sec.header_distance = sec.footer_distance = Cm(1)

    # cabeçalho: OSTENSIVO centralizado + nº do contrato à direita, linha embaixo
    hp = sec.header.paragraphs[0]
    hp.paragraph_format.tab_stops.add_tab_stop(Cm(LARG_UTIL_CM / 2), WD_TAB_ALIGNMENT.CENTER)
    hp.paragraph_format.tab_stops.add_tab_stop(Cm(LARG_UTIL_CM), WD_TAB_ALIGNMENT.RIGHT)
    # nº da página no canto superior ESQUERDO (fora da área das assinaturas digitais): "1/11"
    _campo(hp, "PAGE", Pt(9))
    _run(hp, "/", False, False, Pt(9), False)
    _campo(hp, "NUMPAGES", Pt(9))
    _run(hp, "\tOSTENSIVO", True, False, Pt(11), False)
    _run(hp, "\t", False, False, Pt(7.5), False)
    add_runs(hp, f"Termo de Contrato nº {P(d.get('numero'), 'nº do contrato')}", italic=True, size=Pt(7.5))
    _borda_par(hp)
    # rodapé vazio de propósito: o carimbo da assinatura digital costuma cair no pé da página

    # brasão + títulos
    if brasao and Path(brasao).exists():
        pb = para(doc, "", align=WD_ALIGN_PARAGRAPH.CENTER, after=6)
        pb.add_run().add_picture(str(brasao), width=Cm(1.75))
    C = WD_ALIGN_PARAGRAPH.CENTER
    para(doc, "**MINISTÉRIO DA DEFESA**", align=C, after=0)
    para(doc, "COMANDO DA AERONÁUTICA", align=C, after=0)
    para(doc, P(d["unidade"].get("nome"), "nome da unidade").upper(), align=C, after=12, underline=True)
    para(doc, f"(Processo Administrativo nº {pag_topo(d)})", align=C, after=12)
    para(doc, f"**{ementa(d)}**", left_cm=7.5, after=18, line=1.5)
    para(doc, preambulo(d), after=12)

    for b in d["blocos"]:
        t = b.get("tipo")
        if t == "clausula":
            para(doc, f"**{b['texto']}**", before=12, after=6, keep_next=True)
        elif t == "item":
            para(doc, b["texto"], left_cm=0.635 * b.get("nivel", 0), keep_next=bool(b.get("manter_com_proximo")))
        elif t == "linha":
            para(doc, b["texto"], left_cm=1.27, after=0)
        elif t == "reajuste":
            itens = bloco_reajuste(b)
            for k, (nivel, txt) in enumerate(itens):
                para(doc, txt, left_cm=0.635 * nivel, keep_next=k < len(itens) - 1)
        elif t == "dotacao":
            if b.get("introducao"):
                para(doc, b["introducao"], keep_next=True)
            linhas = bloco_dotacao(b, d["unidade"].get("ug"))
            for k, txt in enumerate(linhas):
                para(doc, txt, left_cm=1.27, after=0, keep_next=k < len(linhas) - 1)
            para(doc, "", after=0)
        elif t == "tabela":
            _tabela(doc, b)
        else:
            raise ValueError(f"tipo de bloco desconhecido: {t}")

    para(doc, d.get("local_data") or "MANAUS, DATA CONFORME ASSINATURA DIGITAL.",
         align=WD_ALIGN_PARAGRAPH.RIGHT, before=18)

    # assinaturas (página própria, 2 colunas, só cargos - exceto o representante da empresa)
    contratante, rep = assinaturas(d)
    pq = para(doc, "ASSINATURAS", align=WD_ALIGN_PARAGRAPH.LEFT, after=12)
    pq.paragraph_format.page_break_before = True
    tab = doc.add_table(rows=1, cols=2)
    _bordas_tabela(tab, visivel=False)
    _larguras(tab, [LARG_UTIL_CM / 2, LARG_UTIL_CM / 2])
    esq, dir_ = tab.rows[0].cells
    _ass_coluna(esq, "Pela CONTRATANTE", [(None, c) for c in contratante])
    _ass_coluna(dir_, "Pela CONTRATADA", [(rep, "Representante da Empresa"),
                                          (None, "Testemunhas de Assinatura"), (None, "Testemunhas de Assinatura")])
    z = doc.settings.element.find(qn("w:zoom"))
    if z is not None and z.get(qn("w:percent")) is None:
        z.set(qn("w:percent"), "100")
    doc.save(saida)
    return saida


def _ass_coluna(cel, titulo, linhas):
    p0 = cel.paragraphs[0]
    add_runs(p0, titulo)
    for nome, cargo in linhas:
        para(cel, "_____________________________________", align=WD_ALIGN_PARAGRAPH.CENTER, before=30, after=0, line=1)
        if nome:
            para(cel, f"**{nome}**", align=WD_ALIGN_PARAGRAPH.CENTER, after=0, line=1)
        para(cel, cargo, align=WD_ALIGN_PARAGRAPH.CENTER, after=0, line=1)


def _tabela(doc, b):
    col = b["colunas"]
    cms = b.get("larguras_cm") or _larg_padrao(len(col))
    tam = Pt(b.get("fonte_pt", 8))
    tab = doc.add_table(rows=1 + len(b["linhas"]), cols=len(col))
    tab.alignment = WD_TABLE_ALIGNMENT.CENTER
    _bordas_tabela(tab, True)
    _margens_celula(tab, 0.08)
    _larguras(tab, cms)
    for r_i, linha in enumerate([col] + b["linhas"]):
        row = tab.rows[r_i]
        _nao_quebrar_linha(row, cabecalho=(r_i == 0))
        for c_i, txt in enumerate(linha):
            cel = row.cells[c_i]
            cel.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cel.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.keep_with_next = True
            add_runs(p, f"**{txt}**" if r_i == 0 else txt, size=tam)
            if r_i == 0:
                _sombra(cel)
    para(doc, "", after=6)


def _larg_padrao(n):
    if n == 9:   # ITEM | ESPECIFICAÇÃO | CATSER | UNIDADE | QTD | MESES | UNITÁRIO | MENSAL | TOTAL
        return [1.0, 4.3, 1.5, 1.9, 1.0, 1.3, 1.8, 1.9, 2.3]
    if n == 7:   # ITEM | ESPECIFICAÇÃO | CATMAT/CATSER | UNIDADE | QTD | UNITÁRIO | TOTAL
        return [1.0, 6.4, 1.6, 1.9, 1.3, 2.2, 2.6]
    larg_espec = LARG_UTIL_CM - 1.0 - (n - 2) * 1.8
    return [1.0, larg_espec] + [1.8] * (n - 2)


if __name__ == "__main__":
    a = sys.argv[1:]
    if a and a[0] == "--extenso":
        print(extenso(a[1]))
        sys.exit(0)
    if len(a) < 2:
        print(__doc__)
        sys.exit(1)
    brasao = None
    if "--brasao" in a:
        brasao = a[a.index("--brasao") + 1]
    else:
        padrao = Path(__file__).with_name("brasao.png")
        brasao = padrao if padrao.exists() else None
    dados = json.loads(Path(a[0]).read_text(encoding="utf-8"))
    print("OK ->", gerar(dados, a[1], brasao))
