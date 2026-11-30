"""Quem é o representante da empresa na proposta – sem IA.

Cada proposta vem num formato. Por isso o nome é procurado de várias formas e cada achado ganha
pontos conforme a força da pista; vence o nome com mais pontos:

  100  rótulo com o nome na mesma linha .... "Representante: FULANO", "Representante legal – Fulano",
                                              "Nome do representante: ...", "Procurador(a): ...", "Responsável legal: ..."
   95  bloco "Dados do representante" ....... "Nome: Fulano" logo abaixo
   90  rótulo sozinho na linha .............. "Representante Legal" com o nome na linha de cima/baixo
   85  texto corrido ........................ "neste ato representada por seu procurador, o Sr. Fulano, ..."
   70  bloco de assinatura .................. nome logo abaixo de "______" com CPF/RG/cargo por perto
   60  carimbo de assinatura digital ........ "Assinado de forma digital por FULANO:12345678900"
  +5   por repetição do mesmo nome no documento

O tratamento (Sr./Sra.) só é preenchido quando o próprio documento indica ("a Sra.", "brasileira",
"portadora", "procuradora" ...). Se não indicar, fica vazio para a SCON escolher.
"""
import re
import unicodedata

PARTICULAS = {"de", "da", "do", "dos", "das", "e", "d'", "di", "del", "van", "von"}
# palavras que não podem estar num nome de pessoa (empresa, cargo, rótulo, lugar)
PROIBIDAS = set("""
ltda sa s/a eireli me epp mei empresa comercio comércio servicos serviços industria indústria telecom telecomunicacoes
telecomunicações brasil government sales solutions top clients proposta comercial pregao pregão eletronico eletrônico
cnpj cpf rg ssp endereco endereço telefone fone email e-mail cep representante legal procurador procuradora diretor
diretora gerente socio sócio socia sócia administrador administradora presidente cargo assinatura data local nome
responsavel responsável contratada licitante fornecedor razao razão social banco agencia agência conta valor item
classificado publico público documento pagina página hash md5 atenciosamente aeronautica aeronáutica comando grupamento
apoio manaus ministerio ministério defesa uasg sr sra senhor senhora dr dra ilmo ilma prezado prezados
""".split())
PALAVRA = r"[A-ZÁÉÍÓÚÂÊÔÃÕÇÀÜ][A-Za-zÁÉÍÓÚÂÊÔÃÕÇÀÜáéíóúâêôãõçàü'´`-]*"
TRAT = r"(?:(?:o|a)\s+(?=(?:Sr|Sra|Srta|Senhor|Senhora|Dr|Dra)\b))?(?:(?:Sr|Sra|Srta|Dr|Dra)\b\.?|(?:Senhor|Senhora)\b)?\s*"

ROTULOS_LINHA = (
    r"Nome\s+(?:completo\s+)?do\s+(?:seu\s+)?Representante(?:\s+Legal)?",
    r"Representante(?:\s+Legal)?(?:\s+(?:da|do)\s+(?:Empresa|Licitante|Contratada|Proponente|Fornecedor[a]?))?",
    r"Respons[áa]vel(?:\s+Legal|\s+pela\s+(?:assinatura|empresa)(?:\s+do\s+contrato)?)?",
    r"Procurador[a]?(?:\s+Legal)?",
    r"S[óo]ci[oa](?:[\s-]+(?:Administrador[a]?|Gerente|Diretor[a]?))?",
    r"Signat[áa]rio",
    r"Representada\s+por",
)
ROTULO_SOZINHO = re.compile(
    r"(?:Representante(?:\s+Legal)?(?:\s+da\s+Empresa)?|Procurador[a]?|S[óo]ci[oa][\s-]*(?:Administrador[a]?|Gerente|Diretor[a]?)?|"
    r"Diretor[a]?(?:\s+\w+)?|Administrador[a]?|Respons[áa]vel\s+Legal)\s*[:\-–]?", re.I)


def _sem_acento(t):
    return "".join(ch for ch in unicodedata.normalize("NFD", t) if unicodedata.category(ch) != "Mn")


_PROIB = {_sem_acento(p) for p in PROIBIDAS}


def extrair_nome(trecho):
    """Pega o nome de pessoa no começo do trecho (para no 1º termo que não é nome)."""
    t = re.sub(r"^\s*" + TRAT, "", trecho.strip())
    t = re.sub(r"^[,:;\-–]\s*", "", t)
    t = re.sub(r"^" + TRAT, "", t)
    nome = []
    for w in re.split(r"\s+", t):
        w = w.strip()
        limpa = w.rstrip(",;:.)")
        if not limpa:
            break
        if limpa.lower() in PARTICULAS and nome:
            nome.append(limpa.lower() if not limpa.isupper() else limpa)
        elif re.fullmatch(PALAVRA, limpa) and _sem_acento(limpa.lower()) not in _PROIB:
            nome.append(limpa)
        else:
            break
        if limpa != w:  # vírgula/ponto final encerra o nome
            break
    while nome and nome[-1].lower() in PARTICULAS:
        nome.pop()
    validos = [w for w in nome if w.lower() not in PARTICULAS]
    if len(validos) < 2 or len(nome) > 8 or sum(len(w) for w in validos) < 8:
        return None
    if any(len(w) == 1 for w in validos[:1]):  # "A Empresa", iniciais soltas
        return None
    return " ".join(nome)


def _tratamento(texto, nome):
    """Sr./Sra. só se o documento disser: tratamento logo antes do nome, cargo/qualificação no feminino
    ou masculino logo antes ou logo depois. Formas neutras como "Procurador(a)" não contam."""
    i = texto.upper().find(nome.upper())
    if i < 0:
        return None
    antes = re.sub(r"\w+\(a\)", "", texto[max(0, i - 60):i])
    depois = re.sub(r"\w+\(a\)", "", texto[i + len(nome): i + len(nome) + 200])
    colado = texto[max(0, i - 15):i]
    if re.search(r"\b(?:Sra\.?|Senhora|Srta\.?)\s*$", colado, re.I):
        return "Sra."
    if re.search(r"\b(?:Sr\.?|Senhor)\s*$", colado, re.I):
        return "Sr."
    f_antes = r"\b(?:s[óo]cia|diretora|procuradora|administradora|gerente\s+geral,\s+a|representante\s+legal,\s+a)\b"
    m_antes = r"\b(?:s[óo]cio|diretor|procurador|administrador|representante\s+legal,\s+o)\b"
    f_dep = r"\b(?:brasileira|portadora|inscrita\s+no\s+CPF|casada|solteira|divorciada|vi[úu]va|s[óo]cia|diretora|procuradora|administradora)\b"
    m_dep = r"\b(?:brasileiro|portador|inscrito\s+no\s+CPF|casado|solteiro|divorciado|vi[úu]vo|s[óo]cio|diretor|procurador|administrador)\b"
    fem = re.search(f_antes, antes, re.I) or re.search(f_dep, depois, re.I)
    mas = re.search(m_antes, antes, re.I) or re.search(m_dep, depois, re.I)
    if fem and not mas:
        return "Sra."
    if mas and not fem:
        return "Sr."
    return None


def achar_representante(bruto, razao_social=None):
    """Devolve {'nome', 'tratamento', 'cpf', 'pista'} ou None."""
    linhas = [l.strip() for l in bruto.split("\n")]
    corrido = re.sub(r"\s+", " ", bruto)
    pontos, pista = {}, {}
    empresa = {_sem_acento(w.lower()) for w in re.findall(r"\w+", razao_social or "") if len(w) > 2}

    def add(nome, p, como):
        if not nome:
            return
        if empresa and {_sem_acento(w.lower()) for w in nome.split()} <= empresa:
            return  # é o nome da empresa
        k = _sem_acento(nome.upper())
        if k in pontos:
            if p > pista[k][2]:
                pista[k] = (nome, como, p)
            pontos[k] = max(pontos[k], p) + 5
        else:
            pontos[k], pista[k] = p, (nome, como, p)

    # 100 – rótulo + nome na mesma linha
    for rot in ROTULOS_LINHA:
        for m in re.finditer(r"(?<![A-Za-zÀ-ÿ])" + rot + r"\s*(?:\([^)]*\))?\s*[:\-–]\s*(.{4,120})", bruto, re.I):
            add(extrair_nome(m.group(1).split("\n")[0]), 100, "rótulo na mesma linha")
    # 95 – bloco "Dados do representante" -> "Nome: ..."
    for i, l in enumerate(linhas):
        if re.search(r"(?:Dados|Identifica[çc][ãa]o|Qualifica[çc][ãa]o)\s+do\s+(?:Representante|Respons[áa]vel|Procurador|Signat[áa]rio)", l, re.I):
            for nxt in linhas[i + 1:i + 8]:
                m = re.match(r"Nome(?:\s+completo)?\s*[:\-–]\s*(.+)", nxt, re.I)
                if m:
                    add(extrair_nome(m.group(1)), 95, "bloco de dados do representante")
                    break
    # 90 – rótulo sozinho na linha, nome na linha de baixo ou de cima
    for i, l in enumerate(linhas):
        if l and ROTULO_SOZINHO.fullmatch(l):
            vizinhas = [x for x in linhas[i + 1:i + 4] if x][:2] + [x for x in reversed(linhas[max(0, i - 3):i]) if x and not set(x) <= set("_-. ")][:1]
            for v in vizinhas:
                n = extrair_nome(v)
                if n and len(n) >= len(v.strip()) - 2:  # a linha é só o nome
                    add(n, 90, "rótulo de assinatura")
                    break
    # 85 – texto corrido
    for m in re.finditer(r"(?:representad[ao]\s+(?:neste\s+ato\s+|legalmente\s+|aqui\s+)*(?:por|pel[ao])|"
                         r"(?:por\s+interm[ée]dio|atrav[ée]s|por\s+meio)\s+d[eoa]s?)\s+(?:seu|sua)?\s*"
                         r"(?:representante\s+legal|procurador[a]?|s[óo]ci[oa](?:[\s-]+administrador[a]?)?|diretor[a]?(?:\s+\w+)?|"
                         r"administrador[a]?)?\s*,?\s*(.{4,120})", corrido, re.I):
        add(extrair_nome(m.group(1)), 85, "texto da proposta (representada por …)")
    # 70 – bloco de assinatura: "_____" e o nome logo abaixo, com CPF/RG/cargo por perto
    for i, l in enumerate(linhas):
        if re.fullmatch(r"_{8,}.*|-{12,}", l):
            for v in [x for x in linhas[i + 1:i + 3] if x][:1]:
                n = extrair_nome(v)
                ctx = " ".join(linhas[i + 1:i + 8])
                if n and len(n) >= len(v.strip()) - 2 and re.search(r"CPF|RG|Representante|Procurador|S[óo]ci|Diretor|Gerente|Administrador", ctx, re.I):
                    add(n, 70, "bloco de assinatura")
    # 60 – carimbo de assinatura digital
    for m in re.finditer(r"(?:Assinado\s+(?:de\s+forma\s+digital|digitalmente|eletronicamente)\s+por)\s*:?\s*([^\n:]{4,120})", bruto, re.I):
        add(extrair_nome(m.group(1)), 60, "carimbo de assinatura digital")

    if not pontos:
        return None
    k = max(pontos, key=lambda x: pontos[x])
    nome, como = pista[k][0], pista[k][1]
    cpf = None
    for mi in re.finditer(re.escape(nome), corrido, re.I):  # CPF logo depois de alguma ocorrência do nome
        mc = re.search(r"CPF\s*(?:n[ºo°.]*)?\s*(?:sob\s+o\s+n[ºo°.]*)?\s*:?\s*(\d{3}\.?\d{3}\.?\d{3}-?\d{2})", corrido[mi.end():mi.end() + 300], re.I)
        if mc:
            cpf = mc.group(1)
            break
    return {"nome": nome.upper(), "tratamento": _tratamento(corrido, nome), "cpf": cpf, "pista": como, "pontos": pontos[k]}
