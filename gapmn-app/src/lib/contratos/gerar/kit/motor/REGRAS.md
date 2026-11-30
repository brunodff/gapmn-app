# Regras fixas do motor (sem IA)

O motor lê os documentos com **regex e tabelas** e monta o contrato com **regras fixas**. Não chama IA nem API externa. Mesma entrada → mesmo contrato, sempre.

## 1. Leitura (o que sai de cada documento)

| Documento | Arquivo | O que lê |
|---|---|---|
| TR | `tr.py` | PAG; objeto (item 1.1); vigência (prazo e termo inicial); natureza (contínuo / escopo / emergencial art. 75, VIII); tabela de itens (especificação, CATSER/CATMAT, unidade, qtd, meses); faixas de itens para as remissões (execução, subcontratação, garantia, pagamento, reajuste, sanções); garantia (exigida? %); data do orçamento e índice de reajuste; item do preposto; dotação (Gestão/UG, fonte, PTRES, ND, PI) |
| Minuta | `minuta.py` | Cláusulas e itens numerados (para no "FIM"; pula as linhas "OU"); nº da licitação e contratante que a minuta traz (só para o aviso de inconsistência) |
| Homologação | `homologacao.py` | Título da 1ª página → modalidade e nº **exatos** ("PREGÃO 184/2026" → "Pregão Eletrônico nº 184/2026"); processo; por item: descrição, qtd, adjudicatário, CNPJ, valor (negociado, se houver) |
| Proposta | `proposta.py` | Endereço, representante legal, detalhamento qtd × meses × unitário (só aceita se a conta fechar) |
| Nota de empenho | `empenho.py` | nº NE, UG, gestão, ND + subelemento, fonte, PTRES, PI, valor, favorecido, licitação |

PDF: `pdftotext -layout` (se o servidor tiver poppler-utils), senão `pdfplumber`. Os dois caminhos dão o mesmo contrato no caso TIM. DOCX: python-docx. Rodapés da AGU, "Documento: … Hash MD5" e nº de página são retirados antes da leitura.

## 2. Montagem, cláusula por cláusula (`montar.py`)

O tipo da cláusula vem do título da minuta (GARANTIA, SUBCONTRAT, REAJUSTE, DOTA, EXTIN, VIG, PREÇO …).

| Cláusula | Regra |
|---|---|
| Objeto | 1.1 gerado do item 1.1 do TR ("O objeto do presente instrumento é a …, nas condições estabelecidas no Termo de Referência."); 1.2 tabela só com os itens da empresa (homologação + proposta + tabela do TR); "Vinculam esta contratação": Edital / Aviso de Dispensa / Autorização de Contratação Direta conforme a modalidade |
| Vigência | **Contínuo:** 2.1 "… contados a partir de [data], na forma do art. 105 …, prorrogável sucessivamente por até 10 (dez) anos, na forma dos arts. 106 e 107 …" + condições de prorrogação da minuta; sai a prorrogação automática e as opções de 15 anos/dispensa. **Escopo:** 2.1 sem prorrogação sucessiva + prorrogação automática. **Emergencial:** "improrrogável, na forma do art. 75, VIII". Termo inicial incerto no TR ("previsão", "após") → data em amarelo |
| Execução, Subcontratação, Pagamento, Sanções | Texto da minuta + remissão ao TR: "Termo de Referência, item 8, subitens 8.33 a 8.38, anexo …". Subcontratação vedada no TR → "…, que não admite a subcontratação do objeto contratual." |
| Preço | Contínuo com valor mensal: "valor mensal R$ …, perfazendo o valor total de R$ …, para o período de N meses"; senão só o total. Valores por extenso. Mantém "No valor acima…" e "meramente estimativo" |
| Reajuste | Só remissão ao TR + **data do orçamento** + **índice** (x.1, x.2, x.2.1, x.2.2) |
| Obrigações do contratado | Se o TR dispensa o preposto no local → texto do preposto ajustado com o item do TR |
| Garantia | Exigida: "%" + valor calculado sobre o total + extenso + remissão ao TR. Não exigida: "Não haverá exigência de garantia contratual da execução." |
| Extinção | Fica só o bloco da natureza do contrato (contínuo / escopo / emergencial) |
| Dotação | Com NE: dados da NE. Sem NE: dados do TR **em amarelo**. Mantém o item dos exercícios seguintes |
| Demais | Texto da minuta, renumerado |

**Em todas:** lacunas do modelo (`[...]`, `(inserir …)`, `xxxx`) viram amarelo; correções fixas ("de de", "Seção Judiciária do Amazonas, para", "Lei 14.133" → "Lei nº 14.133", "30 dias" → "30 (trinta) dias", "o contratado/contratante" → CONTRATADO/CONTRATANTE); renumeração sequencial.

**Fora das cláusulas:** título, ementa, preâmbulo, cabeçalho e assinaturas vêm do **cadastro de unidades** e do formulário (`gerar_contrato.py`), nunca dos documentos.

## 3. Relatório

- **Pendências em amarelo** (onde / o quê).
- **Ajustes feitos na minuta** (o que a regra mudou e por quê).
- **Inconsistências** (licitação da minuta ≠ homologação; contratante da minuta ≠ unidade que assina; empresa não adjudicatária dos itens).
- **Validação** (`validar_contrato.py`): erros bloqueiam; alertas (inclusive natureza de despesa × objeto) só avisam.

## 4. Onde mexer quando aparecer um modelo novo

- Texto de cláusula com outra redação → padrões no topo de `minuta.py` (`VIG_*`, `EXT_*`) e `tipo_clausula`.
- TR com outro título de seção → `tr.py` (`faixa(...)` usa o título da subseção).
- Homologação/NE com outro layout → `homologacao.py` / `empenho.py`.
- Toda mudança: rodar `python3 -m motor tudo …` nos exemplos e comparar com `exemplos/*/saida_motor/`.
