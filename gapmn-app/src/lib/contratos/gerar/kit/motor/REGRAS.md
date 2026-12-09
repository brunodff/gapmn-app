# Regras fixas do motor (sem IA)

O motor lê os documentos com **regex e tabelas** e monta o contrato com **regras fixas**. Não chama IA nem API externa. Mesma entrada → mesmo contrato, sempre.

## 1. Leitura (o que sai de cada documento)

| Documento | Arquivo | O que lê |
|---|---|---|
| TR | `tr.py` | PAG; objeto (texto do item 1.1, sem a tabela); vigência (prazo e termo inicial); natureza (contínuo / escopo / emergencial art. 75, VIII); tabela de itens (especificação, CATSER/CATMAT, unidade, qtd, meses); faixas de itens para as remissões (execução, subcontratação, garantia, pagamento, reajuste, sanções); garantia (exigida? %); data do orçamento e índice de reajuste; item do preposto; dotação (Gestão/UG, fonte, PTRES, ND, PI) |
| Minuta | `minuta.py` | Cláusulas e itens numerados (títulos "1. CLÁUSULA PRIMEIRA – …" ou só "CLÁUSULA PRIMEIRA – …"; para no "FIM"; pula as linhas "OU"; **cláusula repetida** – sumário, opção "OU", título no topo da página – **fica uma só**: a que tem texto); nº da licitação e contratante que a minuta traz (só para o aviso de inconsistência) |
| Homologação | `homologacao.py` | Título da 1ª página → modalidade e nº **exatos** ("PREGÃO 184/2026" → "Pregão Eletrônico nº 184/2026"); processo; por item: descrição, qtd, adjudicatário, CNPJ, valor (negociado, se houver) |
| Proposta | `proposta.py` + `representante.py` | Endereço; **representante** (vários formatos, com pontuação por pista: "Representante: Fulano" 100, bloco "Dados do representante" 95, rótulo de assinatura com o nome em cima/embaixo 90, "representada por…/por intermédio de…" 85, bloco de assinatura com CPF/cargo 70, carimbo de assinatura digital 60; Sr./Sra. só se o texto indicar; CPF informativo); detalhamento qtd × meses × unitário (só aceita se a conta fechar) |
| Solicitação de empenho (ou NE) | `empenho.py` | **UGCRED** (vira Gestão/Unidade, como está escrito); **número depois de "ND"** (vira Elemento/Natureza de Despesa, como está escrito; 8 dígitos = elemento + subelemento); nº da NE (aaaaNEnnnnnn) se houver; fonte, PTRES, PI, valor, favorecido, licitação. Rótulo e valor na mesma linha ou em tabela (valor embaixo, na mesma coluna) |

PDF: `pdftotext -layout` (se o servidor tiver poppler-utils), senão `pdfplumber`. Os dois caminhos dão o mesmo contrato no caso TIM. DOCX: python-docx. Rodapés da AGU, "Documento: … Hash MD5" e nº de página são retirados antes da leitura.

## 2. Montagem, cláusula por cláusula (`montar.py`)

O tipo da cláusula vem do título da minuta (GARANTIA, SUBCONTRAT, REAJUSTE, DOTA, EXTIN, VIG, PREÇO …).

| Cláusula | Regra |
|---|---|
| Objeto | **1.1 = cópia fiel do item 1.1 do TR** (mesmo texto, sem prefixo, sem correções), parando antes da tabela que vem depois (cabeçalho com nomes de coluna, linha em colunas largas ou fim do parágrafo); 1.2 "Objeto da contratação:" + tabela só com os itens da empresa (homologação + proposta + tabela do TR); "Vinculam esta contratação": Edital / Aviso de Dispensa / Autorização de Contratação Direta conforme a modalidade |
| Vigência | **Contínuo:** 2.1 "… contados a partir de [data], na forma do art. 105 …, prorrogável sucessivamente por até 10 (dez) anos, na forma dos arts. 106 e 107 …" + condições de prorrogação da minuta; sai a prorrogação automática e as opções de 15 anos/dispensa. **Escopo:** 2.1 sem prorrogação sucessiva + prorrogação automática. **Emergencial:** "improrrogável, na forma do art. 75, VIII". Termo inicial incerto no TR ("previsão", "após") → data em amarelo |
| Execução, Subcontratação, Pagamento, Sanções | Texto da minuta + remissão ao TR: "Termo de Referência, item 8, subitens 8.33 a 8.38, anexo …". Subcontratação vedada no TR → "…, que não admite a subcontratação do objeto contratual." |
| Preço | Contínuo com valor mensal: "valor mensal R$ …, perfazendo o valor total de R$ …, para o período de N meses"; senão só o total. Valores por extenso. Mantém "No valor acima…" e "meramente estimativo" |
| Reajuste | Só remissão ao TR + **data do orçamento** + **índice** (x.1, x.2, x.2.1, x.2.2) |
| Obrigações do contratado | Se o TR dispensa o preposto no local → texto do preposto ajustado com o item do TR |
| Garantia | Exigida: "%" + valor calculado sobre o total + extenso + remissão ao TR. Não exigida: "Não haverá exigência de garantia contratual da execução." |
| Extinção | Fica só o bloco da natureza do contrato (contínuo / escopo / emergencial) |
| Dotação | Com solicitação de empenho: campo achado nela sai normal; campo que falta sai com o valor do TR **em amarelo**; sem nº de NE → "____NE______" em amarelo (preencher à mão). Sem solicitação: tudo do TR em amarelo. Mantém o item dos exercícios seguintes |
| Demais | Texto da minuta, renumerado |

**Uma vez só:** objeto, vigência, preço, reajuste, garantia, extinção e dotação são montados uma única vez; a tabela do objeto também. Cláusula repetida no resultado bloqueia a geração (`validar_contrato.py`).

**Em todas:** lacunas do modelo (`[...]`, `(inserir …)`, `xxxx`) viram amarelo; correções fixas ("de de", "Seção Judiciária do Amazonas, para", "Lei 14.133" → "Lei nº 14.133", "30 dias" → "30 (trinta) dias", "o contratado/contratante" → CONTRATADO/CONTRATANTE); renumeração sequencial.

**Responsabilidade por danos (08/12/2026):** o item em que o CONTRATADO responde por danos à Administração/CONTRATANTE e a terceiros é trocado pelo texto padrão (art. 120 da Lei nº 14.133/2021), mantendo o número e a pontuação final (`motor/responsabilidade_danos.py`).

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
- Toda mudança: rodar `python3 testes_motor.py` (na pasta `kit/`) e `python3 -m motor tudo …` nos exemplos, comparando com `exemplos/*/saida_motor/`.
