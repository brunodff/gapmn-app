// Reajuste do aditivo ligado à aba Reajustes (revisões 8 e 10 da SCON, seções 8 e 9.3): o reajuste do termo aditivo é o
// MESMO cadastro do contrato nos Reajustes. Aqui o cadastro do app (contratos_apostilamento.dados) vira o formato que o
// reajuste_vinculo.py do kit lê; o kit (no navegador) devolve o quadro da seção 1 e o bloco aditivo.reajuste.
import type { DadosReajuste } from "../apostilamento/tipos.ts";
import type { DadosAditivo, ReajusteAditivo } from "./tipos.ts";

/** cadastro_reajuste.json do kit (reajuste_vinculo.py) */
export interface CadastroVinculo {
  id: string; contrato: string; indice: string | null; clausula: string | null; data_orcamento: string; base: string;
  valor_atual?: number | null; valor_inicial?: number | null;
  itens: { item: number; descricao: string; valor_anual: number | null; unitario_mensal: number | null }[];
  historico: { documento: string; valor: number | null }[];
  reajustes: { ordem: number; situacao: "pedido" | "ja_aplicado"; percentual: number | null; documento?: string | null; print?: string | null }[];
}

/** O cadastro dos Reajustes no formato do kit; sem data do orçamento não dá para saber os aniversários (null).
 *  Revisão 11: os itens são os do CONTRATO INICIAL (valor_base do cadastro, já com a quantidade vigente: sem
 *  qtd_inicial/qtd, para o kit não aplicar de novo o acréscimo/supressão); o kit aplica os já aplicados (valor atual)
 *  e os pedidos (valor que passará a ser), item a item, e confere com o valor inicial e o último documento. */
export function cadastroParaVinculo(numeroContrato: string, dados: DadosReajuste, valorAtual: number | null | undefined): CadastroVinculo | null {
  const data = String(dados.data_base ?? "").trim();
  if (!/^\d{2}\/\d{4}$/.test(data)) return null;
  return {
    id: numeroContrato, contrato: dados.contrato || numeroContrato,
    indice: dados.indice?.nome?.trim() || null, clausula: dados.indice?.clausula?.trim() || null,
    data_orcamento: data, base: String(dados.base || "ANUAL").toLowerCase(),
    ...(valorAtual != null ? { valor_atual: valorAtual } : {}),
    ...(dados.itens_total_inicial != null ? { valor_inicial: dados.itens_total_inicial } : {}),
    itens: (dados.itens ?? []).map((i) => ({ item: i.item, descricao: i.descricao, valor_anual: i.valor_base, unitario_mensal: i.valor_unit })),
    historico: (dados.historico_valores ?? []).map((h) => ({ documento: h.documento, valor: h.valor })),
    reajustes: (dados.reajustes ?? []).map((r) => ({
      ordem: r.n, situacao: r.novo ? "pedido" : "ja_aplicado", percentual: r.indice_pct, documento: r.documento ?? null, print: r.print?.nome ?? null,
    })),
  };
}

const hojeBr = (hoje: Date) => `${String(hoje.getDate()).padStart(2, "0")}/${String(hoje.getMonth() + 1).padStart(2, "0")}/${hoje.getFullYear()}`;
/** Data de referência dos reajustes que entram: início do novo período (com prorrogação) ou hoje (seção 9.3) */
export function dataReferencia(d: Pick<DadosAditivo, "aditivo">, hoje = new Date()): string {
  const ini = String(d.aditivo?.prorrogacao?.inicio ?? "").trim();
  return d.aditivo?.prorrogacao && /^\d{2}\/\d{2}\/\d{4}$/.test(ini) ? ini : hojeBr(hoje);
}

/** O bloco aditivo.reajuste a gravar: o que o kit montou + quando foi lido e quem salvou o cadastro */
export function reajusteDoBloco(bloco: ReajusteAditivo, avisos: string[], dataRef: string, cadastroSalvo: string | null, lidoEm = new Date().toISOString()): ReajusteAditivo {
  return { ...bloco, indice: bloco.indice ?? null, percentual: bloco.percentual ?? null, valor: bloco.valor ?? null,
    data_referencia: dataRef, avisos, lido_em: lidoEm, cadastro_salvo: cadastroSalvo };
}
/** Reajuste sem cálculo (sem cadastro nos Reajustes ou sem a data do orçamento): o quadro mostra só a pendência */
export function reajustePendente(aviso: string, dataRef: string, cadastroSalvo: string | null, lidoEm = new Date().toISOString()): ReajusteAditivo {
  return { indice: null, percentual: null, valor: null, origem: "reajustes", periodos: [], data_referencia: dataRef, avisos: [aviso], lido_em: lidoEm, cadastro_salvo: cadastroSalvo };
}

/** O que importa para os documentos mudou entre o reajuste gravado no aditivo e o cadastro dos Reajustes de agora? */
export function reajusteMudou(gravado: ReajusteAditivo | null | undefined, bloco: ReajusteAditivo | null | undefined): boolean {
  if (!gravado || !bloco) return false;
  const chave = (r: ReajusteAditivo) => JSON.stringify([r.indice ?? null, r.percentual ?? null, r.valor ?? null, r.data_partida ?? null,
    (r.periodos ?? []).map((p) => [p.ordem, p.situacao, p.percentual ?? null, p.print ?? null])]);
  return chave(gravado) !== chave(bloco);
}
