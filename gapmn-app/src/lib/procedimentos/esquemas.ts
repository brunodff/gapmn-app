// Formulários das abas Encerramento, Rescisão e Conta Vinculada (pacote da SCON de 10/12/2026, rev3). Cada campo aponta
// para a MESMA chave do "dados.json" que o kit lê (kit/exemplo_*.json; ESPECIFICACAO - Aba *.md): o site guarda o objeto
// em contratos_procedimentos.dados e o entrega ao kit no navegador. As perguntas de condição são "Sim / Não / deixar o
// kit deduzir" (resposta explícita vence a dedução, docs_comuns.condicoes).
import type { Aba } from "./procedimentos.worker";

export type TipoCampo =
  | "texto" | "longo" | "data" | "numero" | "inteiro" | "simnao" | "simnaoAuto" | "opcoes"
  | "listaTexto" | "multi" | "lista" | "duasDatas";
export type Dados = Record<string, unknown>;
export interface Campo {
  /** caminho no dados.json (relativo ao item, nas listas) */
  p: string;
  r: string;
  t: TipoCampo;
  op?: [string, string][] | ((d: Dados) => [string, string][]);
  dica?: string;
  /** colunas na grade (1 a 4) */
  larg?: 1 | 2 | 3 | 4;
  /** só aparece quando a condição vale (com o dados.json inteiro) */
  se?: (d: Dados) => boolean;
  /** listas: campos de cada item e o rótulo do botão */
  campos?: Campo[];
  novo?: string;
  placeholder?: string;
  /** só a SCON (ADMIN e DEV) altera; os outros veem o valor */
  soScon?: boolean;
}
export interface SecaoForm { id: string; titulo: string; dica?: string; campos: Campo[]; se?: (d: Dados) => boolean }

/** Valor no caminho "a.b.c" (listas não entram no caminho) */
export function ler(d: unknown, caminho: string): unknown {
  let v: unknown = d;
  for (const k of caminho.split(".")) { if (v == null || typeof v !== "object") return undefined; v = (v as Record<string, unknown>)[k]; }
  return v;
}
/** Cópia do objeto com o valor gravado no caminho (cria os objetos do meio) */
export function gravar<T extends object>(d: T, caminho: string, valor: unknown): T {
  const ks = caminho.split(".");
  const raiz: Record<string, unknown> = Array.isArray(d) ? ([...d] as unknown as Record<string, unknown>) : { ...(d as Record<string, unknown>) };
  let o = raiz;
  for (let i = 0; i < ks.length - 1; i++) {
    const atual = o[ks[i]];
    const copia = atual && typeof atual === "object" ? (Array.isArray(atual) ? [...atual] : { ...(atual as Record<string, unknown>) }) : {};
    o[ks[i]] = copia;
    o = copia as Record<string, unknown>;
  }
  o[ks[ks.length - 1]] = valor;
  return raiz as T;
}

const SIM = (p: string) => (d: Dados) => ler(d, p) === true;
const NAO_FALSO = (p: string) => (d: Dados) => ler(d, p) !== false;
const eh14133 = (d: Dados) => String(ler(d, "lei") ?? "14133") !== "8666";
const mod = (m: string) => (d: Dados) => (ler(d, "rescisao.modalidade") ?? "unilateral") === m;

export const NATUREZAS: [string, string][] = [
  ["servico_continuo_sem_demo", "Serviço contínuo sem dedicação exclusiva de mão de obra"],
  ["servico_continuo_demo", "Serviço contínuo com dedicação exclusiva de mão de obra (DEMO)"],
  ["tic", "Tecnologia da informação (TIC)"],
  ["fornecimento_continuo", "Fornecimento contínuo"],
  ["fornecimento", "Fornecimento (entrega única ou parcelada)"],
  ["servico_escopo", "Obra ou serviço por escopo"],
];
/** Hipóteses de extinção unilateral (tabelas HIP_14133 e HIP_8666 do gerar_rescisao.py), com o tipo */
export const HIP_14133: [string, string][] = [
  ["137_I", "I – não cumprimento ou cumprimento irregular de normas editalícias, cláusulas, especificações, projetos ou prazos (culpa)"],
  ["137_II", "II – desatendimento das determinações regulares da fiscalização ou de autoridade superior (culpa)"],
  ["137_III", "III – alteração social ou da estrutura da empresa que restrinja a capacidade de concluir o contrato (culpa)"],
  ["137_IV", "IV – falência, insolvência civil, dissolução da sociedade ou falecimento do contratado"],
  ["137_V", "V – caso fortuito ou força maior, regularmente comprovados (sem culpa)"],
  ["137_VI", "VI – atraso ou impossibilidade da licença ambiental (da Administração)"],
  ["137_VII", "VII – atraso na liberação das áreas de desapropriação, desocupação ou servidão (da Administração)"],
  ["137_VIII", "VIII – razões de interesse público justificadas pela autoridade máxima (da Administração)"],
  ["137_IX", "IX – descumprimento da reserva de cargos (PcD, reabilitado, aprendiz) (culpa)"],
];
export const HIP_8666: [string, string][] = [
  ["78_I", "I – não cumprimento de cláusulas, especificações, projetos ou prazos (culpa)"],
  ["78_II", "II – cumprimento irregular de cláusulas, especificações, projetos e prazos (culpa)"],
  ["78_III", "III – lentidão que comprove a impossibilidade de conclusão no prazo (culpa)"],
  ["78_IV", "IV – atraso injustificado no início (culpa)"],
  ["78_V", "V – paralisação sem justa causa e prévia comunicação (culpa)"],
  ["78_VI", "VI – subcontratação, cessão, fusão, cisão ou incorporação não admitidas (culpa)"],
  ["78_VII", "VII – desatendimento das determinações da fiscalização (culpa)"],
  ["78_VIII", "VIII – cometimento reiterado de faltas anotadas (culpa)"],
  ["78_IX", "IX – falência ou insolvência civil"],
  ["78_X", "X – dissolução da sociedade ou falecimento do contratado"],
  ["78_XI", "XI – alteração social que prejudique a execução (culpa)"],
  ["78_XII", "XII – razões de interesse público de alta relevância (da Administração)"],
  ["78_XVII", "XVII – caso fortuito ou força maior (sem culpa)"],
  ["78_XVIII", "XVIII – descumprimento do art. 27, V – trabalho de menor (culpa)"],
];
const GARANTIA_MOD: [string, string][] = [["seguro-garantia", "Seguro-garantia"], ["fiança bancária", "Fiança bancária"], ["caução em dinheiro", "Caução em dinheiro"], ["caução em títulos da dívida pública", "Caução em títulos da dívida pública"]];

// ── blocos comuns às três abas ─────────────────────────────────────────────────────────────────────────────────
const CONTRATO: SecaoForm = {
  id: "contrato", titulo: "Contrato", dica: "Vem do cadastro (Contratos SCON e Reajustes): confira.",
  campos: [
    { p: "contrato", r: "Nº do contrato", t: "texto" },
    { p: "pag", r: "PAG (processo)", t: "texto" },
    { p: "lei", r: "Lei do contrato", t: "opcoes", op: [["14133", "Lei 14.133/2021"], ["8666", "Lei 8.666/1993"]] },
    { p: "tipo_contrato", r: "Tipo", t: "opcoes", op: [["despesa", "Despesa"], ["receita", "Receita"]] },
    { p: "natureza", r: "Natureza do objeto", t: "opcoes", op: NATUREZAS, larg: 2 },
    { p: "licitacao", r: "Licitação de origem", t: "texto", larg: 2 },
    { p: "objeto", r: "Objeto", t: "longo", larg: 4 },
    { p: "vigencia.inicio", r: "Início da vigência", t: "data" },
    { p: "vigencia.fim", r: "Fim da vigência", t: "data" },
  ],
};
const OM: SecaoForm = {
  id: "om", titulo: "OM que assina", dica: "Dados de Reajustes › Configurações (unidades apoiadas); complete o que faltar. Nos documentos vão só os cargos.",
  campos: [
    { p: "om_signataria.nome", r: "Nome da OM", t: "texto", larg: 2 },
    { p: "om_signataria.sigla", r: "Sigla", t: "texto" },
    { p: "om_signataria.ug", r: "UG", t: "texto" },
    { p: "om_signataria.artigo", r: "Artigo", t: "opcoes", op: [["do", "do"], ["da", "da"]] },
    { p: "om_signataria.cargo_dirigente", r: "Cargo do dirigente (assina os ofícios)", t: "texto", larg: 3, placeholder: "Chefe do Grupamento de Apoio de Manaus" },
    { p: "om_signataria.endereco", r: "Endereço (no texto: \"na Avenida…\")", t: "texto", larg: 2 },
    { p: "om_signataria.endereco_postal", r: "Endereço postal", t: "texto", larg: 2 },
    { p: "om_signataria.cep", r: "CEP", t: "texto" },
    { p: "om_signataria.cidade", r: "Cidade", t: "texto" },
    { p: "om_signataria.uf", r: "UF", t: "texto" },
    { p: "om_signataria.telefone", r: "Telefone da OM", t: "texto" },
    { p: "om_signataria.email", r: "E-mail institucional da OM", t: "texto", larg: 2 },
    { p: "om_signataria.ordenador.posto", r: "Ordenador de Despesas – posto", t: "texto" },
    { p: "om_signataria.ordenador.designacao", r: "Ordenador – designação (boletim)", t: "texto" },
  ],
};
const CONTRATADA: SecaoForm = {
  id: "contratada", titulo: "Contratada",
  campos: [
    { p: "contratada.razao_social", r: "Razão social", t: "texto", larg: 2 },
    { p: "contratada.nome_fantasia", r: "Nome fantasia", t: "texto" },
    { p: "contratada.cnpj", r: "CNPJ", t: "texto" },
    { p: "contratada.endereco", r: "Endereço (no texto: \"na Rua…\")", t: "texto", larg: 4 },
    { p: "contratada.representante.nome", r: "Representante", t: "texto", larg: 2 },
    { p: "contratada.representante.qualidade", r: "Qualidade (sócio-administrador…)", t: "texto" },
    { p: "contratada.representante.tratamento", r: "Tratamento", t: "opcoes", op: [["Senhor", "Senhor"], ["Senhora", "Senhora"]] },
  ],
};
const CONTATO: SecaoForm = {
  id: "contato", titulo: "Contato da SCON nos ofícios", dica: "Último parágrafo dos ofícios externos (\"na pessoa do…\").",
  campos: [
    { p: "contato_scon.posto", r: "Posto/graduação", t: "texto" },
    { p: "contato_scon.nome", r: "Nome", t: "texto", larg: 2 },
    { p: "contato_scon.funcao", r: "Função", t: "texto", placeholder: "Chefe da Seção de Contratos do GAP-MN" },
    { p: "contato_scon.telefone", r: "Telefone", t: "texto" },
    { p: "contato_scon.email", r: "E-mail", t: "texto", larg: 2 },
  ],
};
const OFICIO: SecaoForm = {
  id: "oficio", titulo: "Numeração dos documentos", dica: "Vazio sai como campo a preencher.",
  campos: [
    { p: "oficio.numero", r: "Nº do ofício", t: "texto" },
    { p: "oficio.setor", r: "Setor", t: "texto", placeholder: "SCON" },
    { p: "oficio.ordem", r: "Ordem", t: "texto" },
    { p: "oficio.data", r: "Data", t: "data" },
  ],
};
const VALORES: SecaoForm = {
  id: "valores", titulo: "Valores, empenhos e histórico",
  campos: [
    { p: "valores.inicial", r: "Valor inicial", t: "numero" },
    { p: "valores.global_atualizado", r: "Valor global atualizado", t: "numero" },
    { p: "valores.total_contratado", r: "Total contratado (acumulado)", t: "numero" },
    { p: "valores.executado", r: "Executado (Total Faturado SILOMS)", t: "numero" },
    { p: "valores.pago", r: "Pago", t: "numero" },
    { p: "empenhos", r: "Empenhos", t: "lista", larg: 4, novo: "+ empenho", campos: [
      { p: "numero", r: "NE", t: "texto" }, { p: "exercicio", r: "Exercício", t: "inteiro" },
      { p: "empenhado", r: "Empenhado", t: "numero" }, { p: "liquidado", r: "Liquidado", t: "numero" },
      { p: "pago", r: "Pago", t: "numero" }, { p: "executado_nao_pago", r: "Executado não pago", t: "numero" },
    ] },
    { p: "historico", r: "Histórico (contrato inicial, aditivos, apostilamentos)", t: "lista", larg: 4, novo: "+ documento", campos: [
      { p: "documento", r: "Documento", t: "texto" }, { p: "data", r: "Data", t: "data" },
      { p: "descricao", r: "Descrição", t: "texto", larg: 2 }, { p: "valor", r: "Valor", t: "numero" },
    ] },
  ],
};
const CONDICOES: SecaoForm = {
  id: "condicoes", titulo: "Perguntas (uma por condição)", dica: "Cada resposta liga ou desliga itens da Lista e documentos. \"Deixar o kit deduzir\" usa os valores e o cadastro.",
  campos: [
    { p: "condicoes.executado_nao_pago", r: "1. Há serviço executado (ou bem entregue) e ainda não pago?", t: "simnaoAuto", larg: 4 },
    { p: "condicoes.demo", r: "2. O contrato tem dedicação exclusiva de mão de obra (DEMO)?", t: "simnaoAuto", larg: 4 },
    { p: "condicoes.verbas_comprovadas", r: "2a. A empresa já comprovou as verbas rescisórias / a realocação?", t: "simnaoAuto", larg: 4, se: NAO_FALSO("condicoes.demo") },
    { p: "condicoes.conta_vinculada", r: "2b. Há Conta-Depósito Vinculada?", t: "simnaoAuto", larg: 4, se: NAO_FALSO("condicoes.demo") },
    { p: "condicoes.garantia", r: "3. O contrato tem garantia?", t: "simnaoAuto", larg: 4 },
  ],
};
const PENDENTES: SecaoForm = {
  id: "pendentes", titulo: "Serviços executados e não pagos", se: NAO_FALSO("condicoes.executado_nao_pago"),
  campos: [
    { p: "execucao.pendentes", r: "Pendências de pagamento", t: "lista", larg: 4, novo: "+ pendência", campos: [
      { p: "documento", r: "Documento / NF", t: "texto", larg: 2 }, { p: "competencia", r: "Competência", t: "texto" },
      { p: "ne", r: "NE", t: "texto" }, { p: "situacao", r: "Situação", t: "texto" }, { p: "valor", r: "Valor", t: "numero" },
    ] },
  ],
};
const DEMO: SecaoForm = {
  id: "demo", titulo: "Dedicação exclusiva de mão de obra e conta vinculada", se: NAO_FALSO("condicoes.demo"),
  campos: [
    { p: "demo.dedicacao_exclusiva", r: "Contrato com DEMO", t: "simnao" },
    { p: "demo.verbas_rescisorias_comprovadas", r: "Verbas rescisórias comprovadas", t: "simnao" },
    { p: "demo.prazo_comprovacao_dias_uteis", r: "Prazo para a empresa comprovar (dias úteis)", t: "inteiro" },
    { p: "demo.conta_vinculada.existe", r: "Há conta vinculada", t: "simnao" },
    { p: "demo.conta_vinculada.banco", r: "Banco", t: "texto", se: SIM("demo.conta_vinculada.existe") },
    { p: "demo.conta_vinculada.agencia", r: "Agência", t: "texto", se: SIM("demo.conta_vinculada.existe") },
    { p: "demo.conta_vinculada.conta", r: "Conta vinculada", t: "texto", se: SIM("demo.conta_vinculada.existe") },
    { p: "demo.conta_vinculada.saldo", r: "Saldo", t: "numero", se: SIM("demo.conta_vinculada.existe") },
    { p: "demo.conta_vinculada.gerente", r: "Gerente", t: "texto", se: SIM("demo.conta_vinculada.existe") },
    { p: "demo.conta_vinculada.banco_destino", r: "Banco de destino (empresa)", t: "texto", se: SIM("demo.conta_vinculada.existe") },
    { p: "demo.conta_vinculada.conta_destino", r: "Conta de destino (empresa)", t: "texto", se: SIM("demo.conta_vinculada.existe") },
  ],
};
const GARANTIA = (rescisao: boolean): SecaoForm => ({
  id: "garantia", titulo: "Garantia", se: NAO_FALSO("condicoes.garantia"),
  campos: [
    { p: "garantia.exige", r: "O contrato exige garantia", t: "simnao" },
    { p: "garantia.modalidade", r: "Modalidade", t: "opcoes", op: GARANTIA_MOD },
    { p: "garantia.valor", r: "Valor", t: "numero" },
    { p: "garantia.apolice", r: "Nº da apólice / carta / documento", t: "texto" },
    { p: "garantia.validade", r: "Validade", t: "data" },
    { p: "garantia.emitente", r: "Emitente (seguradora / banco / CAIXA)", t: "texto", larg: 2 },
    { p: "garantia.responsavel_emitente", r: "Responsável no emitente (destinatário)", t: "texto" },
    { p: "garantia.endereco_emitente", r: "Endereço do emitente", t: "texto", larg: 4 },
    { p: "garantia.situacao", r: "Situação", t: "opcoes", larg: 2, op: rescisao
      ? [["auto", "Automático (pelas regras)"], ["executar", "Executar"], ["reter", "Reter"], ["liberar", "Liberar"]]
      : [["auto", "Automático (pelas regras)"], ["liberar", "Liberar"], ["reter", "Reter"]] },
  ],
});
const LISTA_OBS: SecaoForm = {
  id: "observacao", titulo: "Observação da Lista", campos: [{ p: "observacao", r: "Observação (texto livre)", t: "longo", larg: 4 }],
};

// ── Encerramento ───────────────────────────────────────────────────────────────────────────────────────────────
const ENCERRAMENTO: SecaoForm[] = [
  CONTRATO, CONDICOES,
  { id: "encerramento", titulo: "Encerramento", campos: [
    { p: "encerramento.motivo", r: "Motivo", t: "opcoes", op: [["termino_vigencia", "Término da vigência"], ["conclusao_objeto", "Conclusão do objeto (escopo)"]] },
    { p: "encerramento.data", r: "Data do encerramento", t: "data" },
    { p: "encerramento.numero_termo", r: "Nº do Termo de Encerramento", t: "texto" },
    { p: "encerramento.quitacao_mutua", r: "Quitação mútua (assina o representante)", t: "simnao" },
    { p: "execucao.objeto_integral", r: "Objeto entregue integralmente", t: "simnao" },
    { p: "execucao.recebimento_definitivo", r: "Recebimento definitivo", t: "data" },
  ] },
  PENDENTES, VALORES, DEMO, GARANTIA(false),
  { id: "pendencias", titulo: "Multas, PAAI e pedidos pendentes", campos: [
    { p: "pendencias.paai", r: "PAAI em andamento (nº)", t: "texto" },
    { p: "pendencias.penalidades_aplicadas", r: "Penalidades aplicadas na execução", t: "texto", larg: 3 },
    { p: "pendencias.multas", r: "Multas pendentes (uma por linha)", t: "listaTexto", larg: 2 },
    { p: "pendencias.pedidos_reequilibrio", r: "Pedidos de reajuste/repactuação/reequilíbrio pendentes (um por linha)", t: "listaTexto", larg: 2 },
  ] },
  { id: "relatorio_final", titulo: "Relatório Final (Contratos.gov.br)", campos: [
    { p: "relatorio_final.satisfacao", r: "Grau de satisfação", t: "opcoes", op: [["Alto", "Alto"], ["Médio", "Médio"], ["Baixo", "Baixo"]] },
    { p: "relatorio_final.necessidade_atendida", r: "Necessidade do planejamento atendida", t: "simnao" },
    { p: "relatorio_final.signatario", r: "Signatário", t: "texto", larg: 2 },
    { p: "relatorio_final.consecucao", r: "Consecução dos objetivos", t: "longo", larg: 2 },
    { p: "relatorio_final.licoes", r: "Sugestões / lições aprendidas", t: "longo", larg: 2 },
    { p: "relatorio_final.observacao", r: "Observação", t: "texto", larg: 4 },
  ] },
  OM, CONTRATADA, CONTATO, OFICIO, LISTA_OBS,
];

// ── Rescisão ───────────────────────────────────────────────────────────────────────────────────────────────────
const RESCISAO: SecaoForm[] = [
  CONTRATO,
  { id: "modalidade", titulo: "Modalidade", dica: "Inadimplemento da contratada → unilateral (a amigável fica bloqueada – TCU). As duas partes querem encerrar → amigável. Falta de crédito ou perda de vantajosidade → art. 106 (só na Lei 14.133).", campos: [
    { p: "rescisao.modalidade", r: "Modalidade da extinção", t: "opcoes", larg: 2, op: [["unilateral", "Unilateral (art. 137 / art. 78)"], ["amigavel", "Amigável (acordo entre as partes)"], ["sem_credito", "Art. 106, III – falta de crédito / perda de vantajosidade"]] },
    { p: "rescisao.ha_inadimplemento", r: "Há inadimplemento da contratada?", t: "simnao" },
    { p: "rescisao.data_referencia", r: "Data de referência", t: "data" },
  ] },
  CONDICOES,
  { id: "hipoteses", titulo: "Hipóteses e fatos", se: mod("unilateral"), campos: [
    { p: "rescisao.hipoteses", r: "Hipóteses (marque as que se aplicam)", t: "multi", larg: 4, op: (d) => (eh14133(d) ? HIP_14133 : HIP_8666) },
    { p: "rescisao.resumo_fatos", r: "Resumo dos fatos (1 frase)", t: "texto", larg: 4 },
    { p: "rescisao.motivacao", r: "Motivação", t: "longo", larg: 4 },
    { p: "rescisao.fatos", r: "Fatos (um por linha)", t: "listaTexto", larg: 2 },
    { p: "rescisao.clausulas_descumpridas", r: "Cláusulas descumpridas (uma por linha)", t: "listaTexto", larg: 2 },
    { p: "rescisao.notificacoes_previas", r: "Notificações prévias", t: "lista", larg: 4, novo: "+ notificação", campos: [
      { p: "documento", r: "Documento", t: "texto", larg: 2 }, { p: "data", r: "Data", t: "data" }, { p: "resumo", r: "Resumo", t: "texto" },
    ] },
  ] },
  { id: "defesa", titulo: "Notificação e defesa", se: mod("unilateral"), campos: [
    { p: "rescisao.prazo_defesa_dias_uteis", r: "Prazo de defesa (dias úteis; 15 na 14.133, 5 na 8.666)", t: "inteiro", larg: 2 },
    { p: "rescisao.notificacao.data_recebimento", r: "Recebimento da notificação", t: "data" },
    { p: "rescisao.defesa.apresentada", r: "Defesa apresentada?", t: "simnaoAuto", dica: "\"Deixar o kit deduzir\" = ainda não" },
    { p: "rescisao.defesa.data", r: "Data da defesa", t: "data" },
    { p: "rescisao.defesa.resumo", r: "Resumo da defesa", t: "longo", larg: 3 },
    { p: "rescisao.defesa.analise", r: "Análise da defesa", t: "longo", larg: 4 },
    { p: "rescisao.recurso_decisao", r: "Decisão do recurso", t: "texto", larg: 4 },
  ] },
  { id: "amigavel", titulo: "Rescisão amigável", se: mod("amigavel"), campos: [
    { p: "rescisao.iniciativa", r: "Quem pediu", t: "opcoes", op: [["contratada", "A contratada"], ["administracao", "A Administração"]] },
    { p: "rescisao.data_prevista", r: "Data prevista da extinção", t: "data" },
    { p: "rescisao.prazo_resposta_dias_uteis", r: "Prazo de resposta (dias úteis)", t: "inteiro" },
    { p: "rescisao.quitacao_mutua", r: "Quitação mútua", t: "simnao" },
    { p: "rescisao.indenizacao_devida", r: "Indenização devida", t: "simnao" },
    { p: "rescisao.interesse_administracao", r: "Interesse da Administração", t: "longo", larg: 3 },
  ] },
  { id: "sem_credito", titulo: "Art. 106, III – falta de crédito ou perda de vantajosidade", se: mod("sem_credito"), campos: [
    { p: "rescisao.motivo_106", r: "Motivo", t: "longo", larg: 4 },
    { p: "rescisao.elementos_objetivos", r: "Elementos objetivos (pesquisa, orçamento…)", t: "longo", larg: 4 },
    { p: "rescisao.data_aniversario_base", r: "Base do aniversário (padrão: início da vigência)", t: "data" },
    { p: "rescisao.data_ciencia", r: "Data de ciência da contratada", t: "data" },
    { p: "rescisao.com_onus", r: "Com ônus para a Administração", t: "simnao" },
  ] },
  { id: "eventos", titulo: "Execução, multas e prejuízos", campos: [
    { p: "rescisao.eventos", r: "Eventos (o previsto e o executado)", t: "lista", larg: 4, novo: "+ evento", campos: [
      { p: "evento", r: "Item/etapa", t: "texto", larg: 2 }, { p: "previsto", r: "Previsto", t: "texto" }, { p: "executado", r: "Executado", t: "texto" }, { p: "situacao", r: "Situação", t: "texto", larg: 2 },
    ] },
    { p: "rescisao.multas_prejuizos", r: "Multas, prejuízos e indenizações", t: "lista", larg: 4, novo: "+ lançamento", campos: [
      { p: "tipo", r: "Tipo", t: "opcoes", op: [["multa", "Multa"], ["prejuizo", "Prejuízo"], ["indenizacao", "Indenização"], ["desmobilizacao", "Desmobilização"]] },
      { p: "descricao", r: "Descrição", t: "texto", larg: 2 }, { p: "situacao", r: "Situação", t: "texto" }, { p: "valor", r: "Valor", t: "numero" },
    ] },
  ] },
  PENDENTES, VALORES, DEMO, GARANTIA(true),
  { id: "consequencias", titulo: "Consequências, continuidade e números", campos: [
    { p: "rescisao.consequencias.assuncao_objeto", r: "Assunção imediata do objeto", t: "simnao" },
    { p: "rescisao.consequencias.ocupacao", r: "Ocupação e utilização do local/equipamentos", t: "simnao" },
    { p: "rescisao.plurianual_emaer", r: "Projeto plurianual (EMAER)", t: "simnao" },
    { p: "rescisao.assinaturas_padrao_ta", r: "Assinaturas no padrão do termo aditivo", t: "simnao" },
    { p: "rescisao.continuidade", r: "Continuidade do serviço", t: "longo", larg: 4 },
    { p: "rescisao.autoridade_superior", r: "Autoridade superior", t: "texto", larg: 2, placeholder: "Diretor de Administração da Aeronáutica" },
    { p: "rescisao.data_extincao", r: "Data da extinção", t: "data" },
    { p: "rescisao.numero_termo", r: "Nº do termo", t: "texto" },
    { p: "rescisao.parecer_numero", r: "Nº do parecer técnico", t: "texto" },
    { p: "rescisao.despacho_numero", r: "Nº do despacho", t: "texto" },
    { p: "rescisao.decisorio_numero", r: "Nº do despacho decisório", t: "texto" },
    { p: "rescisao.manifestacao_cju", r: "Manifestação da CJU (nº e data)", t: "texto" },
    { p: "rescisao.minuta", r: "Termo sai como MINUTA (até aprovar na CJU)", t: "simnao", soScon: true, dica: "Só a SCON muda (botão \"Aprovado pela CJU\")" },
    { p: "rescisao.endereco_protocolo", r: "Endereço do protocolo (defesa)", t: "texto", larg: 2 },
    { p: "rescisao.email_protocolo", r: "E-mail do protocolo", t: "texto", larg: 2 },
  ] },
  OM, CONTRATADA, CONTATO, OFICIO, LISTA_OBS,
];

// ── Conta Vinculada ────────────────────────────────────────────────────────────────────────────────────────────
const rotaA = (d: Dados) => ((ler(d, "condicoes.pendencias") as string[] | undefined) ?? []).some((x) => ["13", "ferias", "rescisao"].includes(x));
const rotaB = (d: Dados) => ((ler(d, "condicoes.pendencias") as string[] | undefined) ?? []).some((x) => ["salario", "beneficios", "encargos_mensais"].includes(x));
const CONTA_VINCULADA: SecaoForm[] = [
  { ...CONTRATO, campos: CONTRATO.campos.filter((c) => !c.p.startsWith("vigencia")) },
  { id: "condicoes", titulo: "Perguntas (uma por condição)", campos: [
    { p: "condicoes.conta_vinculada", r: "1. O contrato tem Conta-Depósito Vinculada?", t: "simnao", larg: 4 },
    { p: "condicoes.pendencias", r: "2. O que a empresa não está conseguindo pagar?", t: "multi", larg: 4, op: [
      ["13", "13º salário"], ["ferias", "Férias + 1/3"], ["rescisao", "Verbas rescisórias (dispensado durante o contrato)"],
      ["salario", "Salário mensal (não sai da conta vinculada)"], ["beneficios", "Benefícios da convenção (não sai da conta)"], ["encargos_mensais", "INSS/FGTS mensais (não sai da conta)"]] },
    { p: "condicoes.empresa_ja_pagou", r: "3. A empresa já pagou essas verbas aos empregados? (Sim = reembolso; Não = movimentação direta)", t: "simnao", larg: 4, se: rotaA },
    { p: "condicoes.documentos_completos", r: "4. A empresa já entregou todos os documentos?", t: "simnao", larg: 4, se: rotaA },
  ] },
  { id: "conta", titulo: "Conta vinculada e pedido", se: (d) => ler(d, "condicoes.conta_vinculada") !== false, campos: [
    { p: "conta_vinculada.existe", r: "Conta aberta", t: "simnao" },
    { p: "conta_vinculada.banco", r: "Banco", t: "texto" },
    { p: "conta_vinculada.agencia", r: "Agência", t: "texto" },
    { p: "conta_vinculada.conta", r: "Conta", t: "texto" },
    { p: "conta_vinculada.gerente", r: "Gerente", t: "texto" },
    { p: "conta_vinculada.endereco_agencia", r: "Endereço da agência", t: "texto", larg: 2 },
    { p: "conta_vinculada.percentual_encargos", r: "Encargos (submódulo 2.2, %)", t: "numero", dica: "Opcional: só a estimativa" },
    { p: "conta_vinculada.conta_empresa.banco", r: "Conta da empresa (reembolso) – banco", t: "texto", se: SIM("condicoes.empresa_ja_pagou") },
    { p: "conta_vinculada.conta_empresa.agencia", r: "Agência", t: "texto", se: SIM("condicoes.empresa_ja_pagou") },
    { p: "conta_vinculada.conta_empresa.conta", r: "Conta", t: "texto", se: SIM("condicoes.empresa_ja_pagou") },
    { p: "pedido.documento", r: "Pedido da empresa (documento)", t: "texto", larg: 2 },
    { p: "pedido.data", r: "Data do pedido", t: "data" },
    { p: "pedido.data_documentos_completos", r: "Documentação completa em", t: "data", dica: "Conta os 5 dias úteis do banco" },
    { p: "pedido.mes_ano_liberacao", r: "Mês/ano da liberação", t: "texto", placeholder: "12/2026" },
  ] },
  { id: "empregados", titulo: "Empregados (planilha da empresa, conferida pelo gestor)", se: rotaA, dica: "Os dados dos empregados ficam só neste registro do site (não vão para o código nem para outras telas).", campos: [
    { p: "empregados", r: "Empregados", t: "lista", larg: 4, novo: "+ empregado", campos: [
      { p: "nome", r: "Nome", t: "texto", larg: 2 }, { p: "cpf", r: "CPF", t: "texto" }, { p: "funcao", r: "Função", t: "texto" },
      { p: "inicio_contrato", r: "No contrato desde", t: "data" }, { p: "remuneracao", r: "Remuneração", t: "numero" },
      { p: "saida", r: "Saída", t: "data" }, { p: "motivo_saida", r: "Motivo da saída", t: "opcoes", op: [["", "—"], ["sem_justa_causa", "Sem justa causa"], ["acordo", "Acordo"], ["justa_causa", "Justa causa"], ["pedido_demissao", "Pedido de demissão"]] },
      { p: "banco", r: "Banco", t: "texto" }, { p: "agencia", r: "Agência", t: "texto" }, { p: "conta", r: "Conta", t: "texto" },
      { p: "saldo_provisionado", r: "Saldo provisionado (Contratos.gov.br)", t: "numero" },
      { p: "cadastrado_contratosgov", r: "Cadastrado no Contratos.gov.br", t: "simnao" },
      { p: "rubricas", r: "Verbas pedidas", t: "lista", larg: 4, novo: "+ verba", campos: [
        { p: "tipo", r: "Verba", t: "opcoes", op: [["13", "13º salário"], ["ferias", "Férias + 1/3"], ["multa_fgts", "Multa do FGTS"]] },
        { p: "ano", r: "Ano (13º)", t: "inteiro", se: (r) => ler(r, "tipo") === "13" },
        { p: "periodo_aquisitivo", r: "Período aquisitivo", t: "duasDatas", larg: 2, se: (r) => ler(r, "tipo") === "ferias" },
        { p: "aviso", r: "Aviso de férias", t: "data", se: (r) => ler(r, "tipo") === "ferias" },
        { p: "inicio_gozo", r: "Início do gozo", t: "data", se: (r) => ler(r, "tipo") === "ferias" },
        { p: "data_pagamento", r: "Data do pagamento", t: "data", se: (r) => ler(r, "tipo") === "ferias" },
        { p: "motivo", r: "Motivo (multa)", t: "opcoes", se: (r) => ler(r, "tipo") === "multa_fgts", op: [["sem_justa_causa", "Sem justa causa (40%)"], ["acordo", "Acordo (20%)"], ["justa_causa", "Justa causa (0)"], ["pedido_demissao", "Pedido de demissão (0)"]] },
        { p: "fgts_depositado_periodo", r: "FGTS depositado no período", t: "numero", se: (r) => ler(r, "tipo") === "multa_fgts" },
        { p: "bruto", r: "Bruto pedido", t: "numero" },
        { p: "liquido", r: "Líquido", t: "numero", se: (r) => ler(r, "tipo") !== "multa_fgts" },
      ] },
    ] },
  ] },
  { id: "pagamento_direto", titulo: "Pagamento direto (Rota B: salário, benefícios, encargos)", se: rotaB, campos: [
    { p: "pagamento_direto.fatura.documento", r: "Fatura retida (documento)", t: "texto", larg: 2 },
    { p: "pagamento_direto.fatura.valor", r: "Valor da fatura", t: "numero" },
    { p: "pagamento_direto.itens", r: "Pagamentos aos empregados", t: "lista", larg: 4, novo: "+ pagamento", campos: [
      { p: "empregado", r: "Empregado", t: "texto", larg: 2 }, { p: "cpf", r: "CPF", t: "texto" }, { p: "competencia", r: "Competência", t: "texto" },
      { p: "verba", r: "Verba", t: "texto", larg: 2 }, { p: "valor", r: "Valor líquido", t: "numero" },
      { p: "banco", r: "Banco", t: "texto" }, { p: "agencia", r: "Agência", t: "texto" }, { p: "conta", r: "Conta", t: "texto" },
    ] },
    { p: "pagamento_direto.guias", r: "Guias (INSS/FGTS)", t: "lista", larg: 4, novo: "+ guia", campos: [
      { p: "tipo", r: "Guia", t: "texto", larg: 2 }, { p: "competencia", r: "Competência", t: "texto" }, { p: "valor", r: "Valor", t: "numero" },
    ] },
  ] },
  { id: "notificacao", titulo: "Notificação da fiscalização", se: (d) => rotaB(d) || ler(d, "condicoes.documentos_completos") === false, campos: [
    { p: "notificacao.numero", r: "Nº da notificação", t: "texto" },
    { p: "notificacao.prazo_dias_uteis", r: "Prazo para os documentos (dias úteis)", t: "inteiro" },
    { p: "notificacao.prazo_regularizacao_dias_uteis", r: "Prazo para regularizar salário (dias úteis)", t: "inteiro" },
    { p: "notificacao.prazo_vencido_em", r: "Prazo vencido em", t: "data" },
    { p: "notificacao.evidencias", r: "Evidências do atraso (texto do gestor)", t: "longo", larg: 4 },
    { p: "notificacao.pendentes", r: "Documentos pendentes (um por linha; vazio = lista automática)", t: "listaTexto", larg: 4 },
  ] },
  { id: "setor", titulo: "Setor Financeiro e numeração", campos: [
    { p: "setor_financeiro", r: "Nome do setor financeiro", t: "texto", placeholder: "Setor Financeiro" },
    { p: "oficio.numero", r: "Nº do ofício ao banco", t: "texto" },
    { p: "oficio.ordem", r: "Ordem", t: "texto" },
    { p: "oficio.data", r: "Data", t: "data" },
    { p: "despacho.numero", r: "Nº do despacho da SCON", t: "texto" },
    { p: "despacho.ordem", r: "Ordem", t: "texto" },
  ] },
  OM, CONTRATADA, CONTATO, LISTA_OBS,
];

export const ESQUEMAS: Record<Aba, SecaoForm[]> = { encerramento: ENCERRAMENTO, rescisao: RESCISAO, conta_vinculada: CONTA_VINCULADA };
export const NOME_ABA: Record<Aba, string> = { encerramento: "Encerramento", rescisao: "Rescisão", conta_vinculada: "Conta Vinculada" };

/** Caminhos de todos os campos do esquema (listas com "[]"), para conferir com os exemplos do kit */
export function caminhosDoEsquema(aba: Aba): Set<string> {
  const s = new Set<string>();
  const anda = (cs: Campo[], pre: string) => {
    for (const c of cs) {
      const k = pre ? `${pre}.${c.p}` : c.p;
      s.add(k);
      if (c.t === "lista") anda(c.campos ?? [], `${k}[]`);
    }
  };
  for (const sec of ESQUEMAS[aba]) anda(sec.campos, "");
  return s;
}
