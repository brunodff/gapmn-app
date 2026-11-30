"""Ponte do kit do Gerar Contrato da SCON (rev4, sem IA) com o site, no Pyodide do navegador.

O site grava os documentos no sistema de arquivos do Pyodide e chama as funções do kit/servico.py sem mudança:
  ler      -> servico.etapa_ler   (botão "Ler documentos e conferir")
  conferir -> o mesmo montar + validar do serviço, com as correções da conferência (alertas ao vivo)
  gerar    -> servico.etapa_gerar (botão "Confirmar e gerar .docx"); o .docx vai para o caminho `saida`
Tudo entra e sai em JSON (texto).
"""
import json
import sys

sys.path.insert(0, "/contrato/kit")
import servico  # noqa: E402


def ler(arquivos_json, form_json, unidade_json):
    r = servico.etapa_ler(json.loads(arquivos_json), json.loads(form_json), json.loads(unidade_json))
    return json.dumps(r, ensure_ascii=False)


def conferir(extraidos_json, editados_json, form_json, unidade_json):
    ext = servico._aplicar_edicoes(json.loads(extraidos_json), json.loads(editados_json))
    contrato, v = servico._montar_validar(ext, json.loads(form_json), json.loads(unidade_json))
    rel = contrato["relatorio"]
    return json.dumps({"erros": v["erros"], "alertas": v["alertas"] + rel.get("inconsistencias", []),
                       "pendencias": rel.get("pendencias", []), "ajustes": rel.get("ajustes", [])}, ensure_ascii=False)


def gerar(extraidos_json, editados_json, form_json, unidade_json, saida):
    g = servico.etapa_gerar(json.loads(extraidos_json), json.loads(editados_json), json.loads(form_json), json.loads(unidade_json))
    docx = g.pop("docx", None)
    if g.get("ok") and docx:
        with open(saida, "wb") as f:
            f.write(docx)
    return json.dumps(g, ensure_ascii=False)
