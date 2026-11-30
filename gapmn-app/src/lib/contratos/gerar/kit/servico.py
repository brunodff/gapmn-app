"""Serviço da aba "Gerar Contrato" para o backend do gapmn.app – SEM IA.

Só regras fixas (regex + tabelas), como nas abas Reajustes e Termos Aditivos.
Não chama API externa nenhuma: não precisa de chave, nem de internet.

Duas chamadas, uma por tela:

    from servico import etapa_ler, etapa_gerar

    # botão "Ler documentos e conferir"
    r = etapa_ler(arquivos, form, unidade)
    #   arquivos = {"tr": ..., "minuta": ..., "homologacao": ..., "proposta": ...,
    #               "empenho": ... (opcional: solicitação de empenho do SILOMS ou nota de empenho)}
    #              cada valor: caminho do arquivo OU (nome_do_arquivo, bytes)
    #   form     = dados do formulário (ver exemplos/tim/formulario.json)
    #   unidade  = registro da unidade que assina, do cadastro único de unidades apoiadas
    #   r["extraidos"]  -> guardar no rascunho (vai de volta na etapa_gerar)
    #   r["campos"]     -> preencher a tela de conferência (todos editáveis)
    #   r["erros"], r["alertas"], r["pendencias"] -> mostrar no topo da conferência

    # botão "Confirmar e gerar .docx"
    g = etapa_gerar(r["extraidos"], campos_editados, form, unidade)
    #   campos_editados = só o que a SCON mudou na conferência (mesmas chaves de r["campos"])
    #   g["ok"] False -> mostrar g["erros"] (não gera)
    #   g["ok"] True  -> g["docx"] (bytes), g["nome_arquivo"], g["relatorio"], g["contrato"]
"""
import copy
import re
import tempfile
from pathlib import Path

import motor  # noqa: F401  (ajusta o sys.path para a pasta kit/)
from motor import ler, montar
import gerar_contrato
import validar_contrato

KIT = Path(__file__).resolve().parent
BRASAO = KIT / "brasao.png"


# ------------------------------------------------------------------ apoio
def _para_arquivo(valor, pasta, chave):
    if valor is None:
        return None
    if isinstance(valor, (str, Path)):
        return str(valor)
    nome, dados = valor
    ext = Path(nome or "").suffix.lower()
    if ext not in (".pdf", ".docx"):
        ext = ".pdf" if dados[:4] == b"%PDF" else ".docx" if dados[:2] == b"PK" else ".pdf"
    caminho = Path(pasta) / f"{chave}{ext}"
    caminho.write_bytes(dados)
    return str(caminho)


def numero_completo(form, unidade):
    """'013' + sufixo da unidade + ano -> '013/GAPMN-DACTAIV/2026'. Já completo: fica como está."""
    n = str(form.get("numero") or "").strip()
    if not n or n.upper() == "XXX":
        n = "[[XXX]]"
    if "/" in n:
        return n
    suf = form.get("sufixo") or unidade.get("sufixo_numero_contrato") or "[[sufixo]]"
    return f"{n}/{suf}/{form.get('ano') or '[[ano]]'}"


def nome_arquivo(contrato):
    num = re.sub(r"\[\[|\]\]", "", str(contrato.get("numero") or "XXX")).replace("/", "-")
    emp = re.sub(r'[\\/:*?"<>|]', "", (contrato.get("contratada") or {}).get("razao_social") or "EMPRESA").strip()
    return f"CT_{num}_{emp}.docx"


def _aplicar_edicoes(extraidos, campos_editados):
    ext = copy.deepcopy(extraidos)
    c = ext["campos"]
    for k, v in (campos_editados or {}).items():
        if isinstance(v, dict) and isinstance(c.get(k), dict):
            c[k] = {**c[k], **v}
        else:
            c[k] = v
    ed = campos_editados or {}
    if "itens" in ed and "valor_total" not in ed:  # mexeu nos itens: refaz os totais
        itens = c.get("itens") or []
        c["valor_total"] = round(sum(float(i.get("valor_total") or 0) for i in itens), 2) or None
        meses = {i.get("meses") for i in itens if i.get("meses")}
        c["meses"] = meses.pop() if len(meses) == 1 else None
        c["valor_mensal"] = (round(sum(float(i.get("valor_mensal") or 0) for i in itens), 2)
                             if c["meses"] and all(i.get("valor_mensal") for i in itens) else None)
    if isinstance(ed.get("dotacao"), dict) and ed["dotacao"]:
        # o que a SCON digitou/confirmou na dotação sai sem amarelo (campo a campo)
        d = c["dotacao"]
        campos_dot = ("gestao_unidade", "fonte", "programa_trabalho", "natureza_despesa", "plano_interno", "nota_empenho")
        if "campos_doc" in d:
            ja = set(d["campos_doc"])
        else:
            ja = set(campos_dot) if d.get("origem") in ("nota_empenho", "conferida") else set()
        ja |= {k for k, v in ed["dotacao"].items() if k in campos_dot and v}
        d["campos_doc"] = [k for k in campos_dot if k in ja]
    return ext


def _montar_validar(extraidos, form, unidade):
    f = {**form, "numero": numero_completo(form, unidade)}
    contrato = montar(extraidos, f, unidade)
    v = validar_contrato.validar(contrato)
    contrato["relatorio"]["validacao"] = v
    return contrato, v


# ------------------------------------------------------------------ etapas
def etapa_ler(arquivos, form, unidade):
    with tempfile.TemporaryDirectory() as tmp:
        arquivos = {**arquivos, "empenho": arquivos.get("empenho") or arquivos.get("solicitacao_empenho")}
        cam = {k: _para_arquivo(arquivos.get(k), tmp, k) for k in ("tr", "minuta", "homologacao", "proposta", "empenho")}
        faltam = [k for k in ("tr", "minuta", "homologacao", "proposta") if not cam[k]]
        if faltam:
            return {"ok": False, "erros": [f"Falta o documento: {', '.join(faltam)}."], "alertas": [], "pendencias": []}
        extraidos = ler(cam["tr"], cam["minuta"], cam["homologacao"], cam["proposta"], cam["empenho"], form)
    contrato, v = _montar_validar(extraidos, form, unidade)
    return {"ok": True, "extraidos": extraidos, "campos": extraidos["campos"],
            "erros": v["erros"], "alertas": v["alertas"] + contrato["relatorio"]["inconsistencias"],
            "pendencias": contrato["relatorio"]["pendencias"], "ajustes": contrato["relatorio"]["ajustes"]}


def etapa_gerar(extraidos, campos_editados, form, unidade):
    ext = _aplicar_edicoes(extraidos, campos_editados)
    contrato, v = _montar_validar(ext, form, unidade)
    if v["erros"]:
        return {"ok": False, "erros": v["erros"], "alertas": v["alertas"], "contrato": contrato}
    with tempfile.TemporaryDirectory() as tmp:
        saida = Path(tmp) / "contrato.docx"
        gerar_contrato.gerar(contrato, str(saida), BRASAO)
        dados = saida.read_bytes()
    return {"ok": True, "docx": dados, "nome_arquivo": nome_arquivo(contrato), "relatorio": contrato["relatorio"],
            "alertas": v["alertas"], "contrato": contrato}
