"""Linha de comando do motor sem IA.

  # passo 1 – ler os documentos (gera os campos da tela de conferência)
  python3 -m motor ler --tr TR.pdf --minuta MINUTA.pdf --homologacao HOMOLOGACAO.pdf --proposta PROPOSTA.pdf \
                       [--solicitacao SOLICITACAO_EMPENHO.pdf] --form formulario.json --saida extraidos.json

  # passo 2 – montar e gerar (depois da conferência; o site grava as correções em extraidos.json["campos"])
  python3 -m motor gerar --extraidos extraidos.json --form formulario.json --unidades unidades_apoiadas.json \
                         --saida-json contrato.json --saida-docx contrato.docx

  # os dois de uma vez (teste)
  python3 -m motor tudo --tr ... --minuta ... --homologacao ... --proposta ... [--solicitacao ...] \
                        --form formulario.json --unidades unidades_apoiadas.json --pasta saida/
"""
import argparse
import json
import sys
from pathlib import Path

from . import ler, montar
import gerar_contrato
import validar_contrato
from servico import nome_arquivo, numero_completo


def _unidade(unidades_json, sigla):
    dados = json.loads(Path(unidades_json).read_text(encoding="utf-8"))
    for u in dados.get("unidades", dados if isinstance(dados, list) else []):
        if u.get("sigla", "").upper() == str(sigla).upper() or str(sigla).upper() in [s.upper() for s in u.get("outras_siglas", [])]:
            return u
    sys.exit(f"Unidade '{sigla}' não está no cadastro.")


def _dump(obj, caminho):
    Path(caminho).write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="motor")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for nome in ("ler", "tudo"):
        p = sub.add_parser(nome)
        for d in ("tr", "minuta", "homologacao", "proposta"):
            p.add_argument(f"--{d}", required=True)
        p.add_argument("--empenho", "--solicitacao", dest="empenho",
                       help="solicitação de empenho (SILOMS) ou nota de empenho – opcional")
        p.add_argument("--form", required=True)
        if nome == "ler":
            p.add_argument("--saida", required=True)
        else:
            p.add_argument("--unidades", required=True)
            p.add_argument("--pasta", required=True)
    p = sub.add_parser("gerar")
    p.add_argument("--extraidos", required=True)
    p.add_argument("--form", required=True)
    p.add_argument("--unidades", required=True)
    p.add_argument("--saida-json", required=True)
    p.add_argument("--saida-docx", required=True)
    a = ap.parse_args(argv)

    form = json.loads(Path(a.form).read_text(encoding="utf-8"))
    if a.cmd in ("ler", "tudo"):
        ext = ler(a.tr, a.minuta, a.homologacao, a.proposta, a.empenho, form)
        if a.cmd == "ler":
            _dump(ext, a.saida)
            print("OK ->", a.saida)
            return
        pasta = Path(a.pasta)
        pasta.mkdir(parents=True, exist_ok=True)
        _dump(ext, pasta / "extraidos.json")
        a.extraidos, a.saida_json = pasta / "extraidos.json", pasta / "contrato.json"
        a.saida_docx = None  # nome padrão (CT_<nº>_<EMPRESA>.docx), definido depois de montar
    ext = json.loads(Path(a.extraidos).read_text(encoding="utf-8"))
    unidade = _unidade(a.unidades, form.get("unidade_sigla"))
    form = {**form, "numero": numero_completo(form, unidade)}
    contrato = montar(ext, form, unidade)
    v = validar_contrato.validar(contrato)
    contrato["relatorio"]["validacao"] = v
    _dump(contrato, a.saida_json)
    if v["erros"]:
        print(json.dumps(v, ensure_ascii=False, indent=1))
        sys.exit("Há erros que impedem gerar o contrato (ver acima).")
    if a.saida_docx is None:
        a.saida_docx = Path(a.pasta) / nome_arquivo(contrato)
    gerar_contrato.gerar(contrato, str(a.saida_docx), Path(gerar_contrato.__file__).with_name("brasao.png"))
    print("OK ->", a.saida_json, a.saida_docx)
    print(json.dumps(v, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
