// Cadastro do reajuste de um contrato: o que vem pronto do contratos_scon e o que a SCON completa.
import { ehFgv } from "./indiceFgv.ts";
import { periodoDoReajuste, regraPeriodo } from "./indice.ts";
import { ehTabelaDeItens, montarItens, numero, paraCadastro } from "./itensIniciais.ts";
import { dataBaseDe, hojeLocal, statusContrato } from "./painel.ts";
import type { DadosReajuste, ItemContrato, Reajuste } from "./tipos.ts";

export type ContratoScon = {
  id: string;
  numero_contrato: string;
  pag_nup: string | null;
  fornecedor: string | null;
  cnpj: string | null;
  descricao: string | null;
  data_orcamento: string | null;
  data_final: string | null;
  vl_contratual: number | null;
};

export const fmtCnpj = (c: string | null | undefined) => {
  const d = String(c ?? "").replace(/\D/g, "");
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : String(c ?? "");
};

/** Sigla da OM apoiada pelo número do contrato ("999/GAPMN-BAMN/2025" → "BAMN"); só sugestão. */
export function omDoNumero(numero: string): string {
  const m = /\/GAPMN-([A-Z0-9º°]+)\//i.exec(numero ?? "");
  return m ? m[1].toUpperCase() : "GAP-MN";
}

/** Primeiro cadastro: o que o app já sabe do contrato; o resto a SCON preenche (o motor aponta o que falta). */
export function dadosIniciais(c: ContratoScon, ano = new Date().getFullYear()): DadosReajuste {
  const dataBase = dataBaseDe(c.data_orcamento) ?? "";
  const devidos = dataBase ? statusContrato({ contrato: c.numero_contrato, data_base: dataBase }).reajustes_devidos : [];
  return {
    contrato: c.numero_contrato,
    nup: c.pag_nup ?? "",
    om_contratante_sigla: omDoNumero(c.numero_contrato),
    om_contratante_nome: "",
    empresa: { nome: c.fornecedor ?? "", cnpj: fmtCnpj(c.cnpj), endereco: "", representante: "", representante_feminino: false },
    objeto_completo: c.descricao ?? "",
    objeto_resumido: "",
    indice: { nome: "", clausula: "", fonte_curta: "pesquisa abaixo" },
    data_base: dataBase,
    base: "ANUAL",
    mostrar_unitario: true,
    reajustes: devidos.map((d) => ({ n: d.n, indice_pct: null, novo: true })),
    numero_instrumento: null,
    instrumento: "Termo de Apostilamento",
    parecer_numero: "",
    itens: [],
    itens_total_inicial: null,
    historico_valores: c.vl_contratual != null ? [{ documento: "Contrato inicial", valor: c.vl_contratual }] : [],
    alteracoes_quantitativas: [],
    complemento_supressao: true,
    orcamento: { gestao_unidade: "", fonte: "", programa_trabalho: "", acao: "", plano_interno: "", natureza_despesa: "", exercicio: ano },
    fiscal: { funcao: "Gestor do Contrato" },
    data_declaracao: "",
    observacoes_extras: [],
  };
}

/** Itens colados de uma planilha (Excel/Calc): uma linha por item, colunas separadas por tabulação (revisão 11:
 *  os dois formatos do contrato inicial). Com a linha de cabeçalho, as colunas são reconhecidas pelo nome, como na
 *  leitura do PDF (itensIniciais.ts). Sem cabeçalho, pela posição: item, descrição, CATSER, quantidade, unitário
 *  mensal e valor anual (6 colunas) ou item, descrição, CATSER, quantidade e valor anual (5 colunas, valor único). */
export function itensColados(texto: string): ItemContrato[] {
  return lerColados(texto).itens;
}
export function lerColados(texto: string): { itens: ItemContrato[]; tem_mensal: boolean } {
  const linhas = texto.split(/\r?\n/).map((l) => l.split("\t")).filter((c) => c.some((x) => x.trim()));
  const cab = linhas.findIndex((c) => !/^\d/.test(c[0]?.trim() ?? "") && ehTabelaDeItens(c));
  if (cab >= 0) {
    const its = paraCadastro(montarItens(linhas[cab], linhas.slice(cab + 1)).itens);
    return { itens: its, tem_mensal: its.some((i) => i.valor_unit != null) };
  }
  const dados = linhas.filter((c) => c.length >= 4 && /^\d+$/.test(c[0].trim()));
  const comMensal = dados.some((c) => c.length >= 6 && !!c[5]?.trim());
  const itens = dados.map((c) => ({ item: Number(c[0]), descricao: (c[1] ?? "").trim(), catser: (c[2] ?? "").trim(), qtd: numero(c[3]),
    valor_unit: comMensal ? numero(c[4]) : null, valor_base: numero(comMensal ? c[5] : c[4]) }));
  return { itens, tem_mensal: comMensal };
}

/** Para o banco e o painel: quantos reajustes já foram aplicados (marcados como não novos). */
export const reajustesAplicados = (d: DadosReajuste) => d.reajustes.filter((r) => !r.novo).length;

/** Dados para o motor: tira campos vazios opcionais que o motor trataria como preenchidos. */
export function paraMotor(d: DadosReajuste): DadosReajuste {
  const x = structuredClone(d) as DadosReajuste & Record<string, unknown>;
  for (const k of ["contratante_paragrafo", "contratada_paragrafo", "om_ordenador", "data_declaracao"] as const) if (!x[k]) delete x[k];
  delete x.checklist; // vai à parte para o motor (motor.gerar / motor.checklist)
  delete x.data_base_fonte; // só para conferência na tela (carga do SILOMS)
  delete x.clausula_vigencia; // só para o Parecer Técnico do termo aditivo
  delete x.licitacao; // só para o Termo Aditivo da SCON
  x.reajustes = (x.reajustes ?? []).map((r) => { const y = { ...r }; delete y.print; return y; }); // o print vai à parte
  // INCC: o parecer diz "conforme consulta abaixo:" (print da tabela da FGV); sem o "pesquisa abaixo" padrão
  // do cadastro, o motor aplica a regra dele
  if (ehFgv(x.indice?.nome) && (!x.indice.fonte_curta || x.indice.fonte_curta === "pesquisa abaixo")) delete x.indice.fonte_curta;
  // por contrato (carga do SILOMS): vazio = o da configuração
  for (const k of ["termo_om_nome", "fator_anual"] as const) if (x[k] == null || x[k] === "") delete x[k];
  for (const k of ["ordenador", "aci"] as const) {
    const o = x[k] as Record<string, unknown> | undefined;
    if (!o || !Object.values(o).some((v) => v !== "" && v != null && v !== false)) delete x[k];
  }
  if (x.empresa.representantes) {
    x.empresa.representantes = x.empresa.representantes.filter((r) => r.nome.trim());
    if (!x.empresa.representantes.length) delete x.empresa.representantes;
  }
  if (!x.orcamento.acao) delete x.orcamento.acao;
  if (!x.orcamento.ug_texto) delete x.orcamento.ug_texto;
  if (x.itens_total_inicial == null) delete (x as Record<string, unknown>).itens_total_inicial;
  x.itens = x.itens.map((it) => {
    const i = { ...it } as Record<string, unknown>;
    if (i.qtd_inicial == null) delete i.qtd_inicial;
    if (i.valor_atual_documentado == null) delete i.valor_atual_documentado;
    // item de valor único (revisão 11: sem unitário mensal): sem a chave, o motor usa o valor do item
    if (i.valor_unit == null) delete i.valor_unit;
    if (!i.catser) delete i.catser;
    return i as unknown as ItemContrato;
  });
  // INCC (revisão 11): a janela de 12 meses vai do mês seguinte ao orçamento até o aniversário. O motor aceita o
  // período pronto (inicio/fim); só nos pedidos agora: os já aplicados ficam como foram assinados.
  const incc = regraPeriodo(x.indice?.nome) === "FGV_MESMO_MES" && /^\d{2}\/\d{4}$/.test(x.data_base ?? "");
  x.reajustes = x.reajustes.map((r) => {
    if (!r.novo) { const y = { ...r }; delete y.periodo_regra; return y; }
    const p = incc ? periodoDoReajuste(x.data_base, r.n, x.indice.nome) : null;
    return { n: r.n, indice_pct: r.indice_pct, novo: true, ...(p ? { inicio: p.inicio, fim: p.fim } : {}) } as Reajuste;
  });
  // contrato com valor único por item (revisão 11): sem a coluna de unitário na memória
  if (x.tem_mensal === false) x.mostrar_unitario = false;
  delete (x as Record<string, unknown>).tem_mensal;
  for (const k of ["vigencia_inicio", "vigencia_fim"] as const) if (!x[k]) delete x[k];
  x.observacoes_extras = x.observacoes_extras.filter((s) => s.trim());
  return x;
}

/** Reajustes devidos hoje (com o índice do último mês já divulgado) que ainda não estão no cadastro entram
 *  como pedidos agora — é o que falta num contrato que chegou pela carga do SILOMS, que só traz os já
 *  aplicados. Devolve a lista nova, ou null se não há o que acrescentar (ou sem data do orçamento). */
export function completarReajustesDevidos(d: Pick<DadosReajuste, "data_base"> & { reajustes?: Reajuste[]; indice?: { nome?: string } | null },
  hoje = hojeLocal()): Reajuste[] | null {
  if (!/^\d{2}\/\d{4}$/.test(d.data_base || "")) return null;
  const atuais = d.reajustes ?? [];
  const st = statusContrato({ contrato: "", data_base: d.data_base, reajustes_aplicados: atuais.filter((r) => !r.novo).length, indice: d.indice?.nome ?? null }, hoje);
  const ja = new Set(atuais.map((r) => r.n));
  const novos: Reajuste[] = st.reajustes_devidos.filter((x) => x.indice_divulgado && !ja.has(x.n)).map((x) => ({ n: x.n, indice_pct: null, novo: true }));
  return novos.length ? [...atuais, ...novos].sort((a, b) => a.n - b.n) : null;
}
