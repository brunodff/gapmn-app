#!/usr/bin/env python3
"""validar_contrato.py - checagens automáticas (sem IA) do contrato.json antes de gerar o .docx.

Uso:  python3 validar_contrato.py contrato.json            -> imprime JSON {"erros": [...], "alertas": [...]}
Erros impedem gerar (dados obrigatórios ausentes ou conta errada); alertas aparecem na tela de conferência.
"""
import json
import re
import sys
from pathlib import Path

CATALOGO = Path(__file__).with_name("catalogo_natureza_despesa.json")

PAG_RE = re.compile(r"^\d{5}\.\d{6}/\d{4}-\d{2}$")


def cnpj_valido(c):
    n = re.sub(r"\D", "", c or "")
    if len(n) != 14 or n == n[0] * 14:
        return False
    def dv(base, pesos):
        s = sum(int(a) * b for a, b in zip(base, pesos)) % 11
        return "0" if s < 2 else str(11 - s)
    p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    d1 = dv(n[:12], p1)
    d2 = dv(n[:12] + d1, [6] + p1)
    return n[12:] == d1 + d2


def digitos(t):
    return re.sub(r"\D", "", str(t or ""))


def texto_objeto(d):
    partes = []
    for b in d.get("blocos", []):
        if b.get("tipo") == "item" and limpo(b.get("texto", "")).startswith("1.1."):
            partes.append(limpo(b["texto"]))
        if b.get("tipo") == "tabela":
            partes += [limpo(" ".join(l)) for l in b.get("linhas", [])]
    return " ".join(partes)


def regra_nd(objeto, catalogo):
    for r in catalogo["regras"]:
        if all(re.search(pad, objeto, re.I) for pad in r["se"]):
            return r
    return None


def checar_natureza(d, alertas, catalogo):
    """ND do empenho (ou do TR) x objeto do contrato, pelo catálogo."""
    ne = d.get("nota_empenho") or {}
    dot = next((b for b in d.get("blocos", []) if b.get("tipo") == "dotacao"), {})
    if ne.get("natureza_despesa"):
        nd, sub = digitos(ne["natureza_despesa"])[:6], digitos(ne.get("subelemento"))[:2]
        fonte = "solicitação de empenho" if ne.get("documento") == "solicitacao_empenho" else "nota de empenho"
    else:
        nd, sub, fonte = digitos(dot.get("natureza_despesa"))[:6], "", "TR"
    if not nd:
        return
    r = regra_nd(texto_objeto(d), catalogo)
    if not r:
        return
    desc = catalogo["subelementos"].get(r["nd"], {}).get(r["sub"], catalogo["elementos"].get(r["nd"], ""))
    esperado = f"{r['nd'][:2]}.{r['nd'][2:4]}.{r['nd'][4:]}" + (f".{r['sub']}" if r["sub"] else "")
    if nd != r["nd"]:
        alertas.append(f"Natureza de despesa {nd} ({fonte}) não condiz com o objeto: o esperado é {esperado}"
                       f" – {desc}. {r['motivo']} Confirme com a Seção de Orçamento/Finanças antes de empenhar/assinar.")
    elif sub and "/" not in r["sub"] and r["sub"] and sub != r["sub"]:
        alertas.append(f"Subelemento {sub} da nota de empenho não condiz com o objeto: o esperado é {esperado} – {desc}.")


def checar_empenho(d, erros, alertas):
    ne = d.get("nota_empenho")
    dot = next((b for b in d.get("blocos", []) if b.get("tipo") == "dotacao"), None)
    campos_dot = ("gestao_unidade", "fonte", "programa_trabalho", "natureza_despesa", "plano_interno", "nota_empenho")
    completa = bool(dot) and (set(dot.get("campos_doc") or []) >= set(campos_dot) or
                              ("campos_doc" not in dot and dot.get("origem") == "conferida"))
    if not ne:
        if not completa:
            alertas.append("Sem solicitação/nota de empenho: a dotação sai em amarelo (dados do TR) para conferir e completar.")
        return
    if not ne.get("numero") and not (dot and "nota_empenho" in (dot.get("campos_doc") or [])):
        alertas.append("A solicitação de empenho não traz o nº da Nota de Empenho: preencher à mão (sai em amarelo).")
    c = d.get("contratada") or {}
    if ne.get("favorecido_cnpj") and digitos(ne["favorecido_cnpj"]) != digitos(c.get("cnpj")):
        erros.append(f"A nota de empenho é de outro favorecido ({ne.get('favorecido_cnpj')} {ne.get('favorecido_nome', '')}),"
                     f" não da contratada ({c.get('cnpj')}).")
    ug = digitos((d.get("unidade") or {}).get("ug"))
    if ne.get("ug_emitente") and ug and digitos(ne["ug_emitente"]) != ug:
        alertas.append(f"UG emitente da NE ({ne['ug_emitente']}) diferente da UG da unidade que assina ({ug}): confira.")
    if ne.get("valor") and d.get("valor_total") and float(ne["valor"]) > float(d["valor_total"]) + 0.005:
        alertas.append(f"Valor da NE ({ne['valor']:.2f}) maior que o valor total do contrato ({d['valor_total']:.2f}).")
    lic_ne, lic = re.search(r"(\d[\d.]*/\d{4})", ne.get("licitacao") or ""), re.search(r"(\d[\d.]*/\d{4})", limpo(d.get("licitacao")))
    if lic_ne and lic and lic_ne.group(1) != lic.group(1):
        alertas.append(f"A NE cita a licitação {ne.get('licitacao')}, diferente da do contrato ({limpo(d.get('licitacao'))}).")
    tr = (d.get("relatorio") or {}).get("dotacao_tr") or {}
    pares = (("natureza_despesa", "natureza_despesa", "Natureza de despesa"), ("fonte", "fonte", "Fonte"),
             ("ptres", "programa_trabalho", "PTRES/Programa de Trabalho"), ("plano_interno", "plano_interno", "PI"))
    for k_ne, k_tr, nome in pares:
        v_ne = re.sub(r"[^0-9A-Z]", "", str(ne.get(k_ne) or "").upper())
        v_tr = re.sub(r"[^0-9A-Z]", "", str(limpo(tr.get(k_tr)) or "").upper())
        if k_ne == "natureza_despesa":  # compara o elemento (6 dígitos); o subelemento o TR quase nunca traz
            v_ne, v_tr = v_ne[:6], v_tr[:6]
        if v_ne and v_tr and v_ne != v_tr:
            doc = "da solicitação de empenho" if ne.get("documento") == "solicitacao_empenho" else "da NE"
            alertas.append(f"{nome} {doc} ({v_ne}) diferente do TR ({v_tr}): o contrato usa o {doc}.")
    if dot is not None and dot.get("origem") not in ("nota_empenho", "conferida"):
        alertas.append("Há documento de empenho, mas a dotação não foi preenchida com ele (origem diferente de 'nota_empenho').")


def limpo(t):
    return re.sub(r"\[\[|\]\]|\*\*", "", t or "")


def validar(d):
    erros, alertas = [], []
    u = d.get("unidade") or {}
    od = u.get("ordenador") or {}
    c = d.get("contratada") or {}

    # dados do formulário
    if not d.get("numero"):
        erros.append("Falta o nº do contrato.")
    suf = u.get("sufixo_numero_contrato")
    if suf and d.get("numero") and f"/{suf}/" not in limpo(d["numero"]):
        alertas.append(f"O nº do contrato ({limpo(d['numero'])}) não tem o sufixo da unidade que assina ({suf}).")
    for campo, nome in (("pag_tr", "PAG do TR"), ("pag_desmembrado", "PAG desmembrado")):
        v = limpo(d.get(campo))
        if v and not PAG_RE.match(v):
            alertas.append(f"{nome} fora do formato 00000.000000/0000-00: {v}")
    if not d.get("pag_tr"):
        erros.append("PAG do TR não encontrado no TR: informe manualmente.")
    if d.get("pag_desmembrado") and limpo(d["pag_desmembrado"]) == limpo(d.get("pag_tr")):
        alertas.append("PAG desmembrado igual ao PAG do TR: confira se é mesmo desmembrado.")
    if not cnpj_valido(c.get("cnpj")):
        erros.append(f"CNPJ da empresa inválido: {c.get('cnpj')}")

    # cadastro da unidade
    faltam = [n for k, n in (("nome", "nome"), ("endereco", "endereço"), ("cnpj", "CNPJ"), ("sigla", "sigla"))
              if not u.get(k)]
    faltam += [n for k, n in (("posto", "posto do OD"), ("nome", "nome do OD"), ("ato_nomeacao", "ato de nomeação do OD"),
                              ("publicacao", "publicação da nomeação"), ("matricula", "matrícula do OD")) if not od.get(k)]
    if faltam:
        alertas.append(f"Cadastro da unidade {u.get('sigla', '?')} incompleto (sai em amarelo): " + ", ".join(faltam))
    if u.get("cnpj") and not cnpj_valido(u["cnpj"]):
        alertas.append(f"CNPJ da unidade {u.get('sigla')} inválido no cadastro: {u['cnpj']}")

    # itens e valores
    total = 0.0
    for it in d.get("itens", []):
        q, m, vu = it.get("quantidade"), it.get("meses") or 1, it.get("valor_unitario")
        if q is None or vu is None:
            alertas.append(f"Item {it.get('item')}: falta quantidade ou valor unitário.")
            continue
        calc = round(q * vu * m, 2)
        if it.get("valor_total") is not None and abs(calc - it["valor_total"]) > 0.005:
            erros.append(f"Item {it.get('item')}: {q} x {vu} x {m} meses = {calc:.2f}, mas o total informado é {it['valor_total']:.2f}.")
        if it.get("valor_mensal") is not None and abs(round(q * vu, 2) - it["valor_mensal"]) > 0.005:
            erros.append(f"Item {it.get('item')}: valor mensal não bate com quantidade x unitário.")
        total += it.get("valor_total") or calc
    if d.get("valor_total") is not None and abs(round(total, 2) - d["valor_total"]) > 0.005:
        erros.append(f"Soma dos itens ({total:.2f}) diferente do valor total ({d['valor_total']:.2f}).")
    hom = (d.get("relatorio") or {}).get("valor_homologado")
    if hom is not None and d.get("valor_total") is not None and abs(hom - d["valor_total"]) > 0.005:
        alertas.append(f"Valor total ({d['valor_total']:.2f}) diferente do valor homologado ({hom:.2f}).")

    # licitação: modalidade e nº exatamente como no título do termo de homologação
    lic_h = ((d.get("relatorio") or {}).get("extraidos") or {}).get("licitacao_homologacao")
    lic = limpo(d.get("licitacao"))
    if not lic:
        erros.append("Falta a modalidade e o nº da licitação (título do termo de homologação).")
    elif lic_h:
        m = re.search(r"(\d[\d.]*/\d{4})", lic_h)
        m2 = re.search(r"(\d[\d.]*/\d{4})", lic)
        if m and (not m2 or m2.group(1) != m.group(1)):
            erros.append(f"Nº da licitação ({lic}) diferente do termo de homologação ({lic_h}): copiar exatamente.")
        mod_h = lic_h.split()[0].upper() if lic_h.split() else ""
        if mod_h and not lic.upper().startswith(mod_h):
            alertas.append(f"Modalidade ({lic}) diferente da homologação ({lic_h}).")
    if "[[" in (d.get("licitacao") or ""):
        alertas.append("Licitação em amarelo: deve vir confirmada do termo de homologação.")

    # blocos
    blocos = d.get("blocos", [])
    texto = "\n".join(b.get("texto", "") for b in blocos)
    reaj = [b for b in blocos if b.get("tipo") == "reajuste"]
    if not reaj and not re.search(r"irreajust", texto, re.I):
        alertas.append("Não há cláusula de reajuste (bloco 'reajuste'): confira se o TR prevê reajuste.")
    for b in reaj:
        if not limpo(b.get("data_orcamento")):
            alertas.append("Reajuste sem data do orçamento: preencher na conferência.")
        if not limpo(b.get("indice")):
            alertas.append("Reajuste sem índice: preencher na conferência.")
    if not any(b.get("tipo") == "dotacao" for b in blocos):
        alertas.append("Não há bloco de dotação orçamentária.")
    for padrao, msg in ((r"(?m)^\s*OU\s*$", "Sobrou um 'OU' da minuta."), (r"\[\.{2,}\]|\[\s*\.\.\.\s*\]", "Sobrou lacuna '[...]' da minuta."),
                        (r"(?i)\bx{3,}\b", "Sobrou 'xxxx' da minuta."), (r"(?i)câmara nacional de modelos", "Sobrou rodapé da AGU."),
                        (r"\bde de\b", "Erro de digitação 'de de'.")):
        if re.search(padrao, re.sub(r"\[\[[^\]]*\]\]", "", texto)):  # o que já está em amarelo vai para as pendências
            alertas.append(msg)
    # nota de empenho e natureza de despesa x objeto
    checar_empenho(d, erros, alertas)
    if CATALOGO.exists():
        checar_natureza(d, alertas, json.loads(CATALOGO.read_text(encoding="utf-8")))
    # numeração das cláusulas
    nums = [int(m.group(1)) for b in blocos if b.get("tipo") == "clausula" for m in [re.match(r"(\d+)\.", b.get("texto", ""))] if m]
    if nums and nums != list(range(1, len(nums) + 1)):
        alertas.append(f"Numeração das cláusulas fora de sequência: {nums}")
    titulos = [re.sub(r"^\d+\.\s*", "", b.get("texto", "")).strip().upper() for b in blocos if b.get("tipo") == "clausula"]
    repetidos = sorted({t for t in titulos if titulos.count(t) > 1})
    if repetidos:
        erros.append(f"Cláusula repetida no contrato: {'; '.join(repetidos)}.")
    if sum(1 for b in blocos if b.get("tipo") == "tabela") > 1:
        erros.append("A tabela do objeto saiu mais de uma vez.")
    n11 = sum(1 for b in blocos if b.get("tipo") == "item" and re.match(r"1\.1\.\s", b.get("texto", "")))
    if n11 > 1:
        erros.append("O item 1.1 (objeto) saiu mais de uma vez.")
    return {"erros": erros, "alertas": alertas}


if __name__ == "__main__":
    dados = json.load(open(sys.argv[1], encoding="utf-8"))
    r = validar(dados)
    print(json.dumps(r, ensure_ascii=False, indent=1))
    sys.exit(1 if r["erros"] else 0)
