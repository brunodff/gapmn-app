"""Motor do 'Gerar Contrato' SEM IA (regras fixas), para o gapmn.app.

Uso em Python:
    from motor import ler, montar
    ext = ler(tr, minuta, homologacao, proposta, empenho=None, form=form)   # -> tela de conferência
    contrato = montar(ext, form, unidade)                                     # -> contrato.json
"""
import sys
from pathlib import Path

_KIT = str(Path(__file__).resolve().parent.parent)
if _KIT not in sys.path:
    sys.path.insert(0, _KIT)

from .montar import ler, montar  # noqa: E402,F401
