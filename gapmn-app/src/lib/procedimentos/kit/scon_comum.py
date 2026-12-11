# -*- coding: utf-8 -*-
"""
scon_comum.py – biblioteca comum dos kits de Encerramento e Rescisão (SCON/GAP-MN).

Mesmas convenções dos kits de Aditivos e Reajuste:
- A4, margens 2 cm, Arial 11 (ofícios: NSCA 5-3 → Calibri/Carlito 12, margens 2/2/3/2, recuo 2,5 cm);
- cabeçalho com brasão (arquivo brasao.png na mesma pasta do kit; sem ele, sai um marcador),
  MINISTÉRIO DA DEFESA / COMANDO DA AERONÁUTICA / OM signatária sublinhada;
- termos com "1/3" no canto superior esquerdo e o título do termo à direita;
- assinaturas só com o cargo (o nome entra pela assinatura eletrônica), presas ao texto anterior;
- 2 casas decimais e valor por extenso.

Sem dependências além de python-docx (pip install python-docx).
"""
import json
import os
import re
from datetime import date, datetime, timedelta

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

KIT_DIR = os.path.dirname(os.path.abspath(__file__))
BRASAO = os.path.join(KIT_DIR, "brasao.png")

# ----------------------------------------------------------------------------- dados

def carregar(caminho):
    with open(caminho, encoding="utf-8") as f:
        return json.load(f)


def g(d, caminho, padrao=None):
    """Busca segura: g(dados, 'om_signataria.sigla')."""
    atual = d
    for parte in caminho.split("."):
        if isinstance(atual, dict) and parte in atual and atual[parte] is not None:
            atual = atual[parte]
        else:
            return padrao
    return atual


def marcador(texto):
    """Campo não informado: sai entre colchetes (e em amarelo no .docx)."""
    return "[" + texto + "]"


# ----------------------------------------------------------------------------- números

def fmt_brl(v):
    if v is None:
        return marcador("valor")
    s = f"{float(v):,.2f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


_UNI = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze",
        "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"]
_DEZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"]
_CEN = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos",
        "oitocentos", "novecentos"]


def _ate999(n):
    if n == 0:
        return ""
    if n == 100:
        return "cem"
    c, r = divmod(n, 100)
    partes = []
    if c:
        partes.append(_CEN[c])
    if r:
        if r < 20:
            partes.append(_UNI[r])
        else:
            d, u = divmod(r, 10)
            partes.append(_DEZ[d] + (" e " + _UNI[u] if u else ""))
    return " e ".join(partes)


def extenso_inteiro(n):
    n = int(n)
    if n == 0:
        return "zero"
    nomes = [("", ""), ("mil", "mil"), ("milhão", "milhões"), ("bilhão", "bilhões")]
    grupos = []
    i = 0
    while n > 0:
        n, g3 = divmod(n, 1000)
        grupos.append((i, g3))
        i += 1
    partes = []
    for i, g3 in reversed(grupos):
        if g3 == 0:
            continue
        if i == 0:
            partes.append((g3, _ate999(g3)))
        elif i == 1:
            partes.append((g3 * 1000, "mil" if g3 == 1 else _ate999(g3) + " mil"))
        else:
            sing, plur = nomes[i]
            partes.append((g3 * 1000 ** i, _ate999(g3) + " " + (sing if g3 == 1 else plur)))
    if len(partes) == 1:
        return partes[0][1]
    ultimo_valor = partes[-1][0]
    ultimo_grupo = ultimo_valor if ultimo_valor < 1000 else None
    texto = ", ".join(p[1] for p in partes[:-1])
    usa_e = ultimo_grupo is not None and (ultimo_grupo < 100 or ultimo_grupo % 100 == 0)
    if ultimo_grupo is None:  # último grupo é milhar/milhão "redondo"
        usa_e = True
    return texto + (" e " if usa_e else ", ") + partes[-1][1]


def extenso_brl(v, maiuscula=False):
    if v is None:
        return marcador("valor por extenso")
    if float(v) < 0:
        return "menos " + extenso_brl(-float(v), maiuscula)
    centavos_tot = int(round(float(v) * 100))
    reais, cent = divmod(centavos_tot, 100)
    moeda_s, moeda_p = ("Real", "Reais") if maiuscula else ("real", "reais")
    partes = []
    if reais:
        t = extenso_inteiro(reais)
        if reais >= 1_000_000 and reais % 1_000_000 == 0:
            t += " de"
        partes.append(t + " " + (moeda_s if reais == 1 else moeda_p))
    if cent:
        partes.append(extenso_inteiro(cent) + (" centavo" if cent == 1 else " centavos"))
    if not partes:
        return "zero " + moeda_p
    return " e ".join(partes)


def brl(v, maiuscula=False):
    """'R$ 1.234,50 (mil, duzentos e trinta e quatro reais e cinquenta centavos)'."""
    if v is None:
        return "R$ " + marcador("valor")
    return f"R$ {fmt_brl(v)} ({extenso_brl(v, maiuscula)})"


def numero_extenso(n, genero="m"):
    t = extenso_inteiro(n)
    if genero == "f":
        t = re.sub(r"\bum\b", "uma", t)
        t = re.sub(r"\bdois\b", "duas", t)
        t = re.sub(r"entos\b", "entas", t)
    return f"{n} ({t})"


# ----------------------------------------------------------------------------- datas

MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
         "outubro", "novembro", "dezembro"]


def pdata(s):
    if not s:
        return None
    if isinstance(s, date):
        return s
    try:
        return datetime.strptime(str(s).strip(), "%d/%m/%Y").date()
    except ValueError:
        return None  # marcador como "[dd/mm/aaaa]" ou data incompleta


def fdata(d):
    return d.strftime("%d/%m/%Y") if d else marcador("dd/mm/aaaa")


def data_extenso(d):
    if not d:
        return marcador("data")
    dia = "1º" if d.day == 1 else str(d.day)
    return f"{dia} de {MESES[d.month - 1]} de {d.year}"


def _ultimo_dia(ano, mes):
    if mes == 12:
        return 31
    return (date(ano, mes + 1, 1) - timedelta(days=1)).day


def somar_meses(d, n):
    """Contagem de data a data (Lei 14.133, art. 183): sem o dia equivalente, usa o último dia do mês."""
    total = d.year * 12 + (d.month - 1) + n
    ano, mes = divmod(total, 12)
    mes += 1
    return date(ano, mes, min(d.day, _ultimo_dia(ano, mes)))


def _pascoa(ano):
    a = ano % 19
    b, c = divmod(ano, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g_ = (b - f + 1) // 3
    h = (19 * a + b - d - g_ + 15) % 30
    i, k = divmod(c, 4)
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    mes = (h + l_ - 7 * m + 114) // 31
    dia = ((h + l_ - 7 * m + 114) % 31) + 1
    return date(ano, mes, dia)


def feriados(ano, incluir_locais=True):
    """Feriados nacionais + pontos facultativos federais usuais + locais de Manaus/AM (conferir a cada ano)."""
    fixos = [(1, 1), (21, 4), (1, 5), (7, 9), (12, 10), (2, 11), (15, 11), (20, 11), (25, 12)]
    if incluir_locais:
        fixos += [(5, 9), (24, 10), (8, 12)]  # elevação do AM a província; aniversário de Manaus; N. Sra. da Conceição
    s = {date(ano, m, d) for d, m in fixos}
    p = _pascoa(ano)
    s |= {p - timedelta(days=48), p - timedelta(days=47), p - timedelta(days=2), p + timedelta(days=60)}
    return s


def somar_dias_uteis(d, n):
    """Prazo em dias úteis: exclui o dia do começo e inclui o do vencimento (art. 183, I, Lei 14.133)."""
    atual = d
    cont = 0
    while cont < n:
        atual += timedelta(days=1)
        if atual.weekday() < 5 and atual not in feriados(atual.year):
            cont += 1
    return atual


# ----------------------------------------------------------------------------- textos padrão

def artigo_om(om):
    """'do'/'da' do cadastro → ('o','a'), ('do','da'), ('pelo','pela'), ('ao','à'), ('situado','situada')."""
    fem = (om or {}).get("artigo", "do") == "da"
    return {
        "o": "a" if fem else "o", "do": "da" if fem else "do", "pelo": "pela" if fem else "pelo",
        "ao": "à" if fem else "ao", "situado": "situada" if fem else "situado",
        "este": "esta" if fem else "este", "neste": "nesta" if fem else "neste",
    }


def objeto_txt(d):
    """Objeto com artigo para 'cujo objeto é ...' (o campo 'objeto_artigo' força 'a'/'o'/'')."""
    obj = (d.get("objeto") or "").strip()
    if not obj:
        return marcador("objeto")
    art = d.get("objeto_artigo")
    if art is None:
        prim = obj.split()[0].lower()
        fem = ("prestação", "aquisição", "contratação", "locação", "execução", "manutenção", "cessão", "concessão")
        masc = ("fornecimento", "serviço", "serviços", "registro")
        art = "a" if prim in fem else ("o" if prim in masc else "")
    return (art + " " if art else "") + obj[0].lower() + obj[1:]


def nome_contrato(d):
    tipo = "Receita" if d.get("tipo_contrato") == "receita" else "Despesa"
    return f"Contrato de {tipo} nº {d.get('contrato') or marcador('nº do contrato')}"


def lei_nome(d, curta=True):
    if d.get("lei") == "8666":
        return "Lei nº 8.666, de 1993" if curta else "Lei nº 8.666, de 21 de junho de 1993"
    return "Lei nº 14.133, de 2021" if curta else "Lei nº 14.133, de 1º de abril de 2021"


def eh_14133(d):
    return d.get("lei", "14133") != "8666"


def eh_demo(d):
    return d.get("natureza") in ("servico_continuo_demo",) or bool(g(d, "demo.dedicacao_exclusiva"))


def tem_garantia(d):
    return bool(g(d, "garantia.exige"))


def cargo_dirigente(om):
    om = om or {}
    if om.get("cargo_dirigente"):
        return om["cargo_dirigente"]
    if om.get("sigla") == "GAP-MN":
        return "Chefe do Grupamento de Apoio de Manaus"
    a = artigo_om(om)
    return f"Ordenador de Despesas {a['do']} {om.get('nome') or marcador('OM')}"


def cargo_od(om):
    a = artigo_om(om)
    return f"Ordenador de Despesas {a['do']} {om.get('sigla') or marcador('sigla')}"


def cargo_aci(om):
    a = artigo_om(om)
    return f"Agente de Controle Interno {a['do']} {om.get('sigla') or marcador('sigla')}"


def qualificacao_partes(d):
    """Cláusulas obrigatórias do RADA-e Manual I (itens 4.2.31 'a' e 4.3.25 'a')."""
    om = d.get("om_signataria", {})
    a = artigo_om(om)
    od = om.get("ordenador") or {}
    c = d.get("contratada", {})
    rep = c.get("representante") or {}
    nome_fant = f" ({c['nome_fantasia']})" if c.get("nome_fantasia") else ""
    contratante = (
        f"I – CONTRATANTE: UNIÃO, Ministério da Defesa, por meio do Comando da Aeronáutica, representada "
        f"{a['pelo']} {om.get('nome') or marcador('OM')}, {a['situado']} {om.get('endereco') or marcador('endereço')}, "
        f"na figura de seu Ordenador de Despesas, {od.get('nome') or marcador('NOME')} – "
        f"{od.get('posto') or marcador('Posto')}, designado para a função pelo "
        f"{od.get('designacao') or marcador('Bol. Int. nº')}; e"
    )
    contratada = (
        f"II – CONTRATADA: {c.get('razao_social') or marcador('RAZÃO SOCIAL')}{nome_fant}, inscrita no CNPJ "
        f"sob o nº {c.get('cnpj') or marcador('CNPJ')}, situada {c.get('endereco') or marcador('endereço')}, "
        f"representada pelo(a) Sr.(a) {rep.get('nome') or marcador('NOME')}, CPF nº "
        f"{rep.get('cpf') or marcador('CPF')}, na qualidade de {rep.get('qualidade') or marcador('representante legal')}."
    )
    return contratante, contratada


# ----------------------------------------------------------------------------- docx: base

def novo_documento(tipo="scon"):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.orientation = WD_ORIENT.PORTRAIT
    if tipo == "oficio":  # NSCA 5-3: sup 2, inf 2, esq 3, dir 2
        sec.top_margin, sec.bottom_margin, sec.left_margin, sec.right_margin = Cm(2), Cm(2), Cm(3), Cm(2)
        fonte, tam = "Calibri", 12
    else:
        sec.top_margin = sec.bottom_margin = sec.left_margin = sec.right_margin = Cm(2)
        fonte, tam = "Arial", 11
    sec.header_distance = Cm(1)
    st = doc.styles["Normal"]
    st.font.name = fonte
    st.font.size = Pt(tam)
    rpr = st.element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    for att in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        rfonts.set(qn(att), fonte)
    pf = st.paragraph_format
    pf.space_before = Pt(0)
    pf.space_after = Pt(6)
    pf.line_spacing = 1.0
    doc._scon_tipo = tipo
    doc._scon_fonte = fonte
    doc._scon_tam = tam
    return doc


_MARC = re.compile(r"(\*\*.+?\*\*|\[[^\]]+\])")


def _runs(p, texto, bold=False, size=None, color=None, italic=False, underline=False):
    """Escreve texto com **negrito** inline; [marcadores] saem destacados em amarelo."""
    for parte in _MARC.split(texto or ""):
        if not parte:
            continue
        b = bold
        hl = False
        if parte.startswith("**") and parte.endswith("**"):
            parte = parte[2:-2]
            b = True
        elif parte.startswith("[") and parte.endswith("]"):
            hl = True
        r = p.add_run(parte)
        r.bold = b
        r.italic = italic
        r.underline = underline
        if size:
            r.font.size = Pt(size)
        if color:
            r.font.color.rgb = RGBColor.from_string(color)
        if hl:
            rpr = r._element.get_or_add_rPr()
            h = OxmlElement("w:highlight")
            h.set(qn("w:val"), "yellow")
            rpr.append(h)
    return p


def par(doc, texto="", bold=False, align="just", recuo=None, size=None, antes=0, depois=6,
        manter=False, italic=False, color=None, recuo_esq=None, underline=False, linhas=None):
    p = doc.add_paragraph()
    _runs(p, texto, bold=bold, size=size, color=color, italic=italic, underline=underline)
    pf = p.paragraph_format
    pf.alignment = {"just": WD_ALIGN_PARAGRAPH.JUSTIFY, "c": WD_ALIGN_PARAGRAPH.CENTER,
                    "e": WD_ALIGN_PARAGRAPH.LEFT, "d": WD_ALIGN_PARAGRAPH.RIGHT}[align]
    if recuo is not None:
        pf.first_line_indent = Cm(recuo)
    if recuo_esq is not None:
        pf.left_indent = Cm(recuo_esq)
    pf.space_before = Pt(antes)
    pf.space_after = Pt(depois)
    if linhas:
        pf.line_spacing = linhas
    if manter:
        pf.keep_with_next = True
    return p


def titulo(doc, texto, size=None, depois=10, antes=6, sublinhado=False):
    return par(doc, texto, bold=True, align="c", size=size, antes=antes, depois=depois, manter=True,
               underline=sublinhado)


def clausula(doc, texto):
    """Título de cláusula (negrito, preso ao subitem seguinte)."""
    return par(doc, texto, bold=True, align="just", antes=8, depois=4, manter=True)


def minuta(doc):
    par(doc, "MINUTA", bold=True, align="c", size=14, color="C00000", depois=4)


def cabecalho_om(doc, om, com_endereco=False):
    """Brasão + MINISTÉRIO DA DEFESA / COMANDO DA AERONÁUTICA / NOME DA OM (sublinhado)."""
    if os.path.exists(BRASAO):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(2)
        p.add_run().add_picture(BRASAO, width=Cm(1.9))
    else:
        par(doc, "[BRASÃO – copiar brasao.png do kit de Aditivos para a pasta do kit]", align="c", size=8, depois=2)
    tam = 10 if doc._scon_tipo != "oficio" else 11
    par(doc, "MINISTÉRIO DA DEFESA", bold=True, align="c", size=tam, depois=0)
    par(doc, "COMANDO DA AERONÁUTICA", bold=True, align="c", size=tam, depois=0)
    par(doc, (om.get("nome") or marcador("OM")).upper(), bold=True, align="c", size=tam, depois=0, underline=True)
    if com_endereco:
        end = om.get("endereco_postal") or om.get("endereco") or marcador("endereço postal")
        cep = om.get("cep") or marcador("CEP")
        cid = om.get("cidade", "Manaus") + " – " + om.get("uf", "AM")
        par(doc, f"{end} – {cep} – {cid}", align="c", size=9, depois=0)
        tel = om.get("telefone") or marcador("telefone")
        mail = om.get("email") or marcador("e-mail")
        par(doc, f"Tel: {tel} / e-mail: {mail}", align="c", size=9, depois=8)
    else:
        par(doc, "", depois=4)


def _campo(run, instr):
    f1 = OxmlElement("w:fldChar")
    f1.set(qn("w:fldCharType"), "begin")
    it = OxmlElement("w:instrText")
    it.set(qn("xml:space"), "preserve")
    it.text = instr
    f2 = OxmlElement("w:fldChar")
    f2.set(qn("w:fldCharType"), "end")
    run._r.append(f1)
    run._r.append(it)
    run._r.append(f2)


def cabecalho_paginado(doc, texto_direita):
    """'1/3' no canto superior esquerdo e o título do termo à direita (padrão do Termo Aditivo)."""
    sec = doc.sections[0]
    hp = sec.header.paragraphs[0]
    hp.text = ""
    largura = sec.page_width - sec.left_margin - sec.right_margin
    hp.paragraph_format.tab_stops.add_tab_stop(largura, WD_TAB_ALIGNMENT.RIGHT)
    r = hp.add_run()
    r.font.size = Pt(9)
    _campo(r, "PAGE")
    r2 = hp.add_run("/")
    r2.font.size = Pt(9)
    r3 = hp.add_run()
    r3.font.size = Pt(9)
    _campo(r3, "NUMPAGES")
    r4 = hp.add_run("\t" + texto_direita)
    r4.font.size = Pt(9)
    r4.italic = True


def _sem_bordas(tabela):
    tbl = tabela._tbl
    tblPr = tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{lado}")
        e.set(qn("w:val"), "nil")
        b.append(e)
    tblPr.append(b)


def _nao_quebrar(tabela, prender=True):
    for row in tabela.rows:
        trPr = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        trPr.append(cs)
        if prender:
            for cell in row.cells:
                for p in cell.paragraphs:
                    p.paragraph_format.keep_with_next = True


def _larguras(tabela, larguras_cm):
    """Fixa as larguras (Word e LibreOffice): tblW, tblLayout fixo, gridCol e cada célula."""
    tbl = tabela._tbl
    tblPr = tbl.tblPr
    total = int(sum(larguras_cm) * 567)
    tblW = tblPr.find(qn("w:tblW"))
    if tblW is None:
        tblW = OxmlElement("w:tblW")
        tblPr.append(tblW)
    tblW.set(qn("w:w"), str(total))
    tblW.set(qn("w:type"), "dxa")
    lay = OxmlElement("w:tblLayout")
    lay.set(qn("w:type"), "fixed")
    tblPr.append(lay)
    grid = tbl.tblGrid
    cols = grid.findall(qn("w:gridCol"))
    for i, gc in enumerate(cols):
        if i < len(larguras_cm):
            gc.set(qn("w:w"), str(int(larguras_cm[i] * 567)))
    for row in tabela.rows:
        for i, cell in enumerate(row.cells):
            if i < len(larguras_cm):
                cell.width = Cm(larguras_cm[i])


def _sombrear(cell, cor="D9D9D9"):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), cor)
    tcPr.append(shd)


def tabela(doc, cabecalho, linhas, larguras_cm, size=9, negrito_ultima=False, alinhar=None):
    """Tabela com grade; 'alinhar' = lista de 'e'/'c'/'d' por coluna."""
    t = doc.add_table(rows=1, cols=len(cabecalho))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    al = {"e": WD_ALIGN_PARAGRAPH.LEFT, "c": WD_ALIGN_PARAGRAPH.CENTER, "d": WD_ALIGN_PARAGRAPH.RIGHT}
    for i, h in enumerate(cabecalho):
        c = t.rows[0].cells[i]
        c.width = Cm(larguras_cm[i])
        c.paragraphs[0].text = ""
        _runs(c.paragraphs[0], h, bold=True, size=size)
        c.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
        c.paragraphs[0].paragraph_format.space_after = Pt(0)
        _sombrear(c)
    for li, linha in enumerate(linhas):
        cells = t.add_row().cells
        for i, v in enumerate(linha):
            cells[i].width = Cm(larguras_cm[i])
            p = cells[i].paragraphs[0]
            _runs(p, str(v), size=size, bold=(negrito_ultima and li == len(linhas) - 1))
            p.paragraph_format.space_after = Pt(0)
            if alinhar:
                p.alignment = al[alinhar[i]]
    _larguras(t, larguras_cm)
    # repete o cabeçalho em nova página
    trPr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    trPr.append(th)
    _nao_quebrar(t, prender=False)
    par(doc, "", depois=2)
    return t


def tabela_rotulo_valor(doc, pares, larguras=(5.5, 11.5), size=10):
    """Quadro-resumo de 2 colunas (rótulo sombreado | valor)."""
    t = doc.add_table(rows=0, cols=2)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for rot, val in pares:
        cells = t.add_row().cells
        cells[0].width, cells[1].width = Cm(larguras[0]), Cm(larguras[1])
        cells[0].paragraphs[0].text = ""
        _runs(cells[0].paragraphs[0], rot, bold=True, size=size)
        _sombrear(cells[0], "F2F2F2")
        _runs(cells[1].paragraphs[0], str(val), size=size)
        for c in cells:
            c.paragraphs[0].paragraph_format.space_after = Pt(0)
    _larguras(t, larguras)
    _nao_quebrar(t, prender=False)
    par(doc, "", depois=2)
    return t


def prender_anterior(doc):
    """
    Assinatura nunca sozinha na página: prende ao bloco de data/assinatura o último conteúdo real que vem antes
    (o último parágrafo com texto ou a última linha da tabela anterior), passando pelos parágrafos vazios
    ou já presos.
    """
    from docx.table import Table
    from docx.text.paragraph import Paragraph
    body = doc.element.body
    filhos = [e for e in body.iterchildren() if e.tag in (qn("w:p"), qn("w:tbl"))]
    for el in reversed(filhos):
        if el.tag == qn("w:tbl"):
            t = Table(el, doc)
            for cell in t.rows[-1].cells:
                for p in cell.paragraphs:
                    p.paragraph_format.keep_with_next = True
            if len(t.rows) > 1:
                for cell in t.rows[-2].cells:
                    for p in cell.paragraphs:
                        p.paragraph_format.keep_with_next = True
            return
        p = Paragraph(el, doc)
        ja_preso = p.paragraph_format.keep_with_next
        p.paragraph_format.keep_with_next = True
        if p.text.strip() and not ja_preso:
            return


def data_assinatura(doc, cidade="Manaus", texto=None):
    prender_anterior(doc)
    par(doc, texto or f"{cidade}, data conforme assinatura eletrônica.", align="d", antes=10, depois=6, manter=True)


def assinaturas(doc, blocos, colunas=1, titulo_bloco=None):
    """
    blocos: lista de cargos (str) ou (cargo, subtítulo).
    Gera linhas de assinatura presas ao texto anterior (nada de assinatura sozinha na página).
    """
    if titulo_bloco:
        par(doc, titulo_bloco, bold=True, align="e", antes=6, depois=2, manter=True)
    blocos = [(b, None) if isinstance(b, str) else b for b in blocos]
    linhas = [blocos[i:i + colunas] for i in range(0, len(blocos), colunas)]
    t = doc.add_table(rows=0, cols=colunas)
    _sem_bordas(t)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    largura = 17.0 / colunas
    for linha in linhas:
        cells = t.add_row().cells
        for i in range(colunas):
            cells[i].width = Cm(largura)
            p = cells[i].paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            if i >= len(linha):
                continue
            cargo, sub = linha[i]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(26)
            _runs(p, "_______________________________________", size=9)
            p2 = cells[i].add_paragraph()
            p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p2.paragraph_format.space_after = Pt(0)
            _runs(p2, cargo, bold=True, size=10)
            if sub:
                p3 = cells[i].add_paragraph()
                p3.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p3.paragraph_format.space_after = Pt(0)
                _runs(p3, sub, size=9)
    _larguras(t, [largura] * colunas)
    _nao_quebrar(t, prender=True)
    # o último parágrafo da tabela não precisa prender
    last = t.rows[-1].cells[-1].paragraphs[-1]
    last.paragraph_format.keep_with_next = False
    return t


def caixa_marcar(sim):
    return "X" if sim is True else ""


def salvar(doc, pasta, nome):
    os.makedirs(pasta, exist_ok=True)
    caminho = os.path.join(pasta, nome)
    doc.save(caminho)
    return caminho


# ----------------------------------------------------------------------------- ofício externo (padrão GAP-MN)

def oficio_externo(doc, d, assunto, paragrafos, fecho="Atenciosamente,", destinatario=None,
                   vocativo=None, cumprimento="respeitosamente", contato=None, tratamento=None):
    """
    Ofício externo ao COMAER (NSCA 5-3, art. 51, § 9º) com a Estrutura padrão do GAP-MN:
    § 1 'Ao respeitosamente cumprimentar o Senhor, passo a tratar ...', § 2 'Sobre o tema, ...',
    último § 'Sendo essas as mais respeitosas considerações ...' com o contato da SCON.
    'paragrafos': lista de strings (o 1º já deve começar por 'passo a tratar' sem a saudação;
    o 2º em diante já vem redigido). Assinatura: só o cargo – o SIGADAER completa nome e posto.
    """
    om = d.get("om_signataria", {})
    a = artigo_om(om)
    cabecalho_om(doc, om, com_endereco=True)
    ofc = d.get("oficio", {})
    par(doc, f"Ofício nº {ofc.get('numero') or marcador('nº')}/{ofc.get('setor', 'SCON')}/"
             f"{ofc.get('ordem') or marcador('nº de ordem')}", align="e", depois=0)
    par(doc, f"Protocolo COMAER nº {d.get('pag') or marcador('NUP')}", align="e", depois=6)
    dt = pdata(ofc.get("data")) if ofc.get("data") else None
    par(doc, f"{om.get('cidade', 'Manaus')}, {data_extenso(dt) if dt else marcador('d de mês de aaaa')}.",
        align="d", depois=10)
    c = d.get("contratada", {})
    rep = c.get("representante") or {}
    trat = tratamento or rep.get("tratamento", "Senhor")
    dest = destinatario or [
        f"A Sua Senhoria {'a' if trat == 'Senhora' else 'o'} {trat}",
        (rep.get("nome") or marcador("NOME DO REPRESENTANTE")).upper(),
        (rep.get("qualidade") or "Representante Legal").capitalize(),
        c.get("razao_social") or marcador("EMPRESA"),
        c.get("endereco") or marcador("endereço completo"),
    ]
    for i, linha in enumerate(dest):
        par(doc, linha, align="e", depois=0 if i < len(dest) - 1 else 10)
    par(doc, f"**Assunto: {assunto}**", align="just", depois=10)
    par(doc, vocativo or f"{trat} {'Representante Legal' if not rep.get('cargo_vocativo') else rep['cargo_vocativo']},",
        recuo=2.5, depois=8)
    pron = "a Senhora" if trat == "Senhora" else "o Senhor"
    pron2 = "da Senhora" if trat == "Senhora" else "do Senhor"
    textos = [f"Ao {cumprimento} cumprimentar {pron}, {paragrafos[0]}"] + list(paragrafos[1:])
    ct = contato or d.get("contato_scon") or {}
    nome_ct = ct.get("nome") or marcador("nome do contato da SCON")
    posto_ct = ct.get("posto") or marcador("posto")
    funcao_ct = ct.get("funcao", "Chefe da Seção de Contratos do GAP-MN")
    tel_ct = ct.get("telefone") or marcador("telefone")
    mail_ct = ct.get("email") or marcador("e-mail")
    estrutura = f"{a['do']} {om.get('nome') or marcador('OM')}"
    textos.append(
        f"Sendo essas as mais respeitosas considerações, coloco à disposição {pron2} a estrutura {estrutura} "
        f"para as interações julgadas necessárias, na pessoa do {posto_ct} {nome_ct}, {funcao_ct}, no telefone "
        f"{tel_ct} e endereço eletrônico {mail_ct}."
    )
    for i, t in enumerate(textos, 1):
        par(doc, f"{i}. {t}", recuo=2.5, depois=6, manter=(i == len(textos)))
    par(doc, fecho, recuo=2.5, antes=6, depois=0, manter=True)
    assinaturas(doc, [cargo_dirigente(om)])
    return doc


def recibo_entrega(doc, documento="deste ofício"):
    """Manual I, item 4.4.12 'c' e 'd' – entrega ao preposto com recibo ou com duas testemunhas."""
    par(doc, "", depois=4)
    par(doc, "RECIBO DE ENTREGA (preencher só na entrega pessoal ao preposto – Manual I, item 4.4.12)",
        bold=True, size=9, align="e", depois=2, manter=True)
    par(doc, f"Recebi a via original {documento} em ____/____/______, às ____h____.", size=9, align="e", depois=2,
        manter=True)
    par(doc, "Nome: ______________________________________  CPF: ________________  Assinatura: _________________",
        size=9, align="e", depois=2, manter=True)
    par(doc, "Em caso de recusa: Testemunha 1 ___________________________  Testemunha 2 ___________________________",
        size=9, align="e", depois=0)
