"""Leitura de PDF/DOCX e utilidades de texto (sem IA)."""
import re
import shutil
import subprocess
from pathlib import Path

# Linhas de rodapé/cabeçalho repetidas que atrapalham a leitura (modelos AGU, Compras.gov, SIGADAER)
RODAPES = [
    r"C[âa]mara Nacional de Modelos",
    r"Termo de contrato modelo",
    r"Modelo de Termo de Refer[êe]ncia",
    r"Aprovado pela Secretaria",
    r"Identidade visual pela",
    r"^\s*Atualiza[çc][ãa]o:\s*\w{3}/\d{4}",
    r"Documento:.*(Hash|P[áa]gina \d+/\d+)",
    r"^\s*Documento:\s*\S",
    r"Termo\s*DE\s*de\s*REFER",
    r"Refer[êe]ncia\s*-\s*P[áa]gi",
    r"^\s*-?\s*P[áa]gina\s*\d+/\d+",
    r"^\s*-\s*(P[áa]gina|Hash)\b",
    r"^\s*MD5\s*:?",
    r"^\s*-?\s*Hash MD5",
    r"^\s*[0-9a-f]{32}\s*$",
    r"P\s?á\s?g\s?i\s?n\s?a\s*\d+\s*\|\s*\d+",
    r"^\s*\d+\s+de\s+\d+\s*$",
    r"^\s*\d+/\d+\s*$",
    r"^\s*TERMO DE CONTRATO ADMINISTRATIVO N[ºo°] XX/XXXX\s*$",
    r"^\s*\d{2}/\d{2}/\d{4} \d{2}:\d{2}\s+\d+ de \d+\s*$",
]
_RODAPE_RE = re.compile("|".join(RODAPES), re.I)


def texto_pdf(caminho):
    """Texto com layout. Usa pdftotext (poppler) se existir; senão pdfplumber (puro Python)."""
    caminho = str(caminho)
    if shutil.which("pdftotext"):
        r = subprocess.run(["pdftotext", "-layout", caminho, "-"], capture_output=True, text=True)
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout
    import pdfplumber
    partes = []
    with pdfplumber.open(caminho) as pdf:
        for pg in pdf.pages:
            partes.append(pg.extract_text(layout=True) or "")
    return "\n\f".join(partes)


def texto_docx(caminho):
    from docx import Document
    doc = Document(str(caminho))
    linhas = [p.text for p in doc.paragraphs]
    for t in doc.tables:
        for row in t.rows:
            linhas.append("  ".join(c.text for c in row.cells))
    return "\n".join(linhas)


def ler(caminho):
    caminho = Path(caminho)
    if caminho.suffix.lower() == ".docx":
        return texto_docx(caminho)
    return texto_pdf(caminho)


def tabelas(caminho):
    """Tabelas (lista de linhas de células) via pdfplumber ou python-docx."""
    caminho = Path(caminho)
    out = []
    if caminho.suffix.lower() == ".docx":
        from docx import Document
        for t in Document(str(caminho)).tables:
            out.append([[c.text for c in row.cells] for row in t.rows])
        return out
    try:
        import pdfplumber
        with pdfplumber.open(str(caminho)) as pdf:
            for pg in pdf.pages[:6]:  # tabelas de itens ficam no início
                # rodapé/marca d'água do modelo AGU (corpo 6) invade a última célula da página: fica de fora
                pg = pg.filter(lambda o: o.get("object_type") != "char" or (o.get("size") or 10) > 6.5)
                for t in pg.extract_tables():
                    out.append([[(c or "").replace("\n", " ").strip() for c in row] for row in t])
    except Exception:
        pass
    return out


def limpar(txt):
    """Remove rodapés repetidos e normaliza espaços no fim das linhas."""
    linhas = []
    for l in txt.replace("\f", "\n").split("\n"):
        if _RODAPE_RE.search(l):
            continue
        linhas.append(l.rstrip())
    return "\n".join(linhas)


def uma_linha(t):
    """Junta quebras de linha e espaços repetidos. Hífen no fim da linha é mantido
    (nesses documentos ele quase sempre é real: econômico-financeiro, representá-lo)."""
    t = re.sub(r"-\n\s*", "-", t or "")
    return re.sub(r"\s+", " ", t).strip()


def num_br(s):
    """'299.970,0000' -> 299970.0 ; '99,99' -> 99.99 ; None se não for número."""
    if s is None:
        return None
    s = str(s).replace("R$", "").strip()
    m = re.search(r"-?[\d.]+(?:,\d+)?", s)
    if not m:
        return None
    v = m.group(0).replace(".", "").replace(",", ".")
    try:
        return float(v)
    except ValueError:
        return None


def moeda(v):
    s = f"{float(v):,.2f}"
    return "R$ " + s.replace(",", "X").replace(".", ",").replace("X", ".")


PAG_RE = re.compile(r"\b(\d{5}\.\d{6}/\d{4}-\d{2})\b")
CNPJ_RE = re.compile(r"\b(\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2})\b")
ITEM_RE = re.compile(r"^\s*(\d+(?:\.\d+)+)\.?\s+(\S.*)$")
