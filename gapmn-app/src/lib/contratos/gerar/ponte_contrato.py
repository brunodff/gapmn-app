"""Ponte do kit do Gerar Contrato da SCON com o site (Pyodide, no navegador).

O site manda o contrato.json (resposta da IA + formulário + cadastro da unidade + correções da conferência); aqui rodam
o validar_contrato.py e o gerar_contrato.py do kit, sem mudança. Antes, os números que a IA às vezes devolve como texto
("R$ 9.999,00") viram número, porque o validador faz conta com eles.
"""
import copy
import json
import re
import sys

sys.path.insert(0, "/contrato/kit")
import gerar_contrato  # noqa: E402
import validar_contrato  # noqa: E402

BRASAO = "/contrato/kit/brasao.png"


def _num(v):
    if v is None or v == "" or isinstance(v, bool):
        return None if v in (None, "") else v
    if isinstance(v, (int, float)):
        return float(v)
    s = re.sub(r"R\$\s*", "", str(v)).strip()
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def _normalizar(d):
    d = copy.deepcopy(d)
    for it in d.get("itens") or []:
        for k in ("quantidade", "meses", "valor_unitario", "valor_mensal", "valor_total"):
            if k in it:
                it[k] = _num(it[k])
    if "valor_total" in d:
        d["valor_total"] = _num(d["valor_total"])
    rel = d.get("relatorio") or {}
    if "valor_homologado" in rel:
        rel["valor_homologado"] = _num(rel["valor_homologado"])
    ne = d.get("nota_empenho")
    if isinstance(ne, dict):
        if not any(v not in (None, "") for v in ne.values()):
            d["nota_empenho"] = None
        elif "valor" in ne:
            ne["valor"] = _num(ne["valor"])
    return d


def validar(texto):
    d = _normalizar(json.loads(texto))
    return json.dumps(validar_contrato.validar(d), ensure_ascii=False)


def gerar(texto, saida):
    d = _normalizar(json.loads(texto))
    r = validar_contrato.validar(d)
    if r["erros"]:
        return json.dumps({"ok": False, **r}, ensure_ascii=False)
    gerar_contrato.gerar(d, saida, BRASAO)
    return json.dumps({"ok": True, **r}, ensure_ascii=False)


def extenso(valor):
    return gerar_contrato.extenso(valor)
