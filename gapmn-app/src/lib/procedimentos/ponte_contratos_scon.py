# -*- coding: utf-8 -*-
"""
ponte_contratos_scon.py – ponte entre o gapmn.app (worker com Pyodide) e os kits da SCON de
Encerramento, Rescisão e Conta Vinculada. Mesmo padrão do ponte_aditivo.py: o site manda o JSON do
formulário, a ponte devolve JSON (lista de verificação, condições e alertas) ou gera os .docx + .zip.

Estrutura esperada no sistema de arquivos do Pyodide (o worker grava os arquivos):
    /scon/ponte_contratos_scon.py
    /scon/kit/scon_comum.py, docs_comuns.py, gerar_encerramento.py, gerar_rescisao.py,
              gerar_conta_vinculada.py, brasao.png

Pacotes: micropip → python-docx (o lxml vem do loadPackage, como no worker dos aditivos). Nada mais.

Funções chamadas pelo worker (todas recebem e devolvem texto JSON):
    conferir(aba, dados_json)          → {"ok", "itens": [...], "condicoes": {...}, "alertas": [...], "resumo": {...}}
    gerar(aba, dados_json, pasta_saida)→ {"ok", "arquivos": [...], "zip": caminho, "saida": texto}
    abas()                             → ["encerramento", "rescisao", "conta_vinculada"]
aba = "encerramento" | "rescisao" | "conta_vinculada".
"""
import contextlib
import importlib
import io
import json
import os
import shutil
import sys
import traceback

AQUI = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.join(AQUI, "kit")
if KIT not in sys.path:
    sys.path.insert(0, KIT)

MODULOS = {"encerramento": "gerar_encerramento", "rescisao": "gerar_rescisao", "conta_vinculada": "gerar_conta_vinculada"}


def _json(obj):
    return json.dumps(obj, ensure_ascii=False, default=str)


def _modulo(aba):
    if aba not in MODULOS:
        raise ValueError(f"aba desconhecida: {aba}")
    return importlib.import_module(MODULOS[aba])


def _itens(lista):
    """Normaliza os itens da Lista (5 campos no Encerramento/Rescisão; 6 na Conta Vinculada, com o responsável)."""
    out = []
    for n, it in enumerate(lista, 1):
        if len(it) == 6:
            chave, texto, resp, base, ger, arq = it
        else:
            chave, texto, base, ger, arq = it
            resp = ""
        out.append({"n": n, "chave": chave, "texto": texto, "responsavel": resp, "fundamento": base,
                    "gerado": bool(ger), "arquivo": f"{n:02d} - {arq}.docx" if ger else None})
    return out


def abas():
    return _json(list(MODULOS))


def conferir(aba, dados_json):
    """Prévia da Lista de Verificação, condições e alertas – sem gerar arquivos (para mostrar na tela)."""
    try:
        m = _modulo(aba)
        d = json.loads(dados_json)
        with contextlib.redirect_stdout(io.StringIO()):
            c = m.calcular(d)
            itens = m.montar_itens(d, c)
        alertas = [{"cor": {"🔴": "vermelho", "🟡": "amarelo"}.get(cor, cor), "texto": t} for cor, t in c.get("alertas", [])]
        resumo = {}
        if aba == "conta_vinculada":
            resumo = {"totais": c["tot"], "pagamento_direto": c["b"]["total"], "prazo_banco": c["prazo_banco"]}
        elif aba == "encerramento":
            resumo = {"totais": c.get("tot"), "garantia": c.get("gar")}
        return _json({"ok": True, "itens": _itens(itens), "condicoes": c.get("cond", {}), "alertas": alertas,
                      "resumo": resumo})
    except Exception as e:  # o site mostra a mensagem
        return _json({"ok": False, "erro": str(e), "detalhe": traceback.format_exc()})


def gerar(aba, dados_json, pasta_saida="/tmp/saida"):
    """Gera os .docx numerados pela Lista, o 'Resumo e alertas.txt' e o .zip; devolve os caminhos para o worker ler."""
    try:
        m = _modulo(aba)
        shutil.rmtree(pasta_saida, ignore_errors=True)
        os.makedirs(pasta_saida, exist_ok=True)
        entrada = pasta_saida.rstrip("/") + "_dados.json"
        with open(entrada, "w", encoding="utf-8") as f:
            f.write(dados_json)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            arquivos = m.gerar(entrada, pasta_saida)
        zips = [os.path.join(pasta_saida, n) for n in os.listdir(pasta_saida) if n.endswith(".zip")]
        resumo = os.path.join(pasta_saida, "Resumo e alertas.txt")
        return _json({"ok": True, "arquivos": arquivos + ([resumo] if os.path.exists(resumo) else []),
                      "zip": zips[0] if zips else None, "saida": buf.getvalue()})
    except Exception as e:
        return _json({"ok": False, "erro": str(e), "detalhe": traceback.format_exc()})
