// dados.json inicial de cada aba (Encerramento, Rescisão, Conta Vinculada) a partir do cadastro do contrato: Contratos
// SCON (contratos_scon), Reajustes (contratos_apostilamento.dados) e a OM que assina (Reajustes › Configurações). O que
// o cadastro não tem fica vazio e sai como "[ ]" nos documentos até alguém preencher.
import type { Aba } from "./procedimentos.worker";
import type { Dados } from "./esquemas";

export interface ContratoCadastro {
  numero_contrato: string; pag_nup?: string | null; fornecedor?: string | null; cnpj?: string | null; descricao?: string | null;
  data_inicio?: string | null; data_final?: string | null; vl_contratual?: number | null;
  garantia_exigida?: boolean | null; garantia_percentual?: number | null;
}
export interface FonteDados {
  contrato: ContratoCadastro;
  cadastro: { dados: Record<string, unknown> | null; dedicacao_exclusiva?: boolean | null } | null;
  unidade: { sigla?: string | null; nome?: string | null; ug?: string | null; artigo?: string | null; cidade?: string | null; ordenador?: { posto?: string | null } | null;
    ug_apoio?: { endereco?: string | null } | null } | null;
  usuario: { nome?: string | null; email?: string | null } | null;
}

export const brData = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
};
export const fmtCnpj = (c: string | null | undefined) => {
  const n = String(c ?? "").replace(/\D/g, "");
  return n.length === 14 ? `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}` : (c ?? "");
};
const hojeBr = () => brData(new Date(Date.now() - 4 * 3600e3).toISOString())!;

export function dadosIniciais(aba: Aba, f: FonteDados): Dados {
  const c = f.contrato;
  const cad = (f.cadastro?.dados ?? {}) as {
    contrato?: string; nup?: string; objeto_completo?: string; objeto_resumido?: string; licitacao?: string;
    empresa?: { nome?: string; cnpj?: string; endereco?: string; representante?: string };
    historico_valores?: { documento?: string; valor?: number | null; data?: string | null }[];
  };
  const demo = !!f.cadastro?.dedicacao_exclusiva;
  const hv = cad.historico_valores ?? [];
  const inicial = hv.find((h) => /inicial/i.test(h.documento ?? ""))?.valor ?? hv[0]?.valor ?? c.vl_contratual ?? null;
  const global = hv.length ? hv[hv.length - 1]?.valor ?? c.vl_contratual ?? null : c.vl_contratual ?? null;
  const u = f.unidade;
  const end = u?.ug_apoio?.endereco?.trim();
  const sigla = u?.sigla ?? "";
  const fimVig = brData(c.data_final);
  const pctGar = Number(c.garantia_percentual) > 0 ? Number(c.garantia_percentual) : null;

  const base: Dados = {
    lei: "14133",
    tipo_contrato: /^RECEITA/i.test(c.numero_contrato) ? "receita" : "despesa",
    natureza: demo ? "servico_continuo_demo" : "servico_continuo_sem_demo",
    contrato: cad.contrato || c.numero_contrato.replace(/^[A-ZÇÃÉ]+\s+/i, ""),
    pag: c.pag_nup || cad.nup || "",
    objeto: cad.objeto_completo || cad.objeto_resumido || c.descricao || "",
    licitacao: cad.licitacao ?? "",
    vigencia: { inicio: brData(c.data_inicio), fim: fimVig },
    om_signataria: {
      nome: u?.nome ?? "", sigla, ug: u?.ug ?? "", artigo: u?.artigo ?? "do",
      cargo_dirigente: /^GAP-MN$/i.test(sigla) ? "Chefe do Grupamento de Apoio de Manaus" : "",
      endereco: end ? (/^n[ao]\s/i.test(end) ? end : `na ${end}`) : "", cidade: u?.cidade ?? "", uf: /^GAP-MN$/i.test(sigla) ? "AM" : "",
      ordenador: { posto: u?.ordenador?.posto ?? "" },
    },
    contratada: {
      razao_social: cad.empresa?.nome || c.fornecedor || "", cnpj: fmtCnpj(cad.empresa?.cnpj || c.cnpj),
      endereco: cad.empresa?.endereco ?? "", representante: { nome: cad.empresa?.representante ?? "", tratamento: "Senhor" },
    },
    contato_scon: { nome: f.usuario?.nome ?? "", email: f.usuario?.email ?? "", posto: "", funcao: "", telefone: "" },
    lista: {}, nao_anexados: {}, observacao: "",
    oficio: { numero: null, setor: "SCON", ordem: null, data: null },
  };
  const valores = { inicial, global_atualizado: global, total_contratado: null, executado: null, pago: null };
  const historico = hv.map((h) => ({ documento: h.documento ?? "", data: h.data ?? "", descricao: "", valor: h.valor ?? null }));
  const garantia = { exige: !!c.garantia_exigida, modalidade: "", valor: pctGar && global ? Math.round(global * pctGar) / 100 : null, apolice: "", emitente: "", situacao: "auto" };
  const demoBloco = { dedicacao_exclusiva: demo, verbas_rescisorias_comprovadas: false, prazo_comprovacao_dias_uteis: 10, conta_vinculada: { existe: false } };

  if (aba === "encerramento") {
    return {
      ...base, valores, historico, empenhos: [], garantia, demo: demoBloco, condicoes: {},
      encerramento: { motivo: "termino_vigencia", data: fimVig, numero_termo: null, quitacao_mutua: false },
      execucao: { objeto_integral: true, recebimento_definitivo: null, pendentes: [] },
      pendencias: { paai: null, multas: [], pedidos_reequilibrio: [], penalidades_aplicadas: null },
      relatorio_final: { satisfacao: "Alto", necessidade_atendida: true, consecucao: "As demandas foram devidamente atendidas.", licoes: "Não há.", signatario: f.usuario?.nome ?? "" },
    };
  }
  if (aba === "rescisao") {
    return {
      ...base, valores, historico, empenhos: [], garantia, demo: demoBloco, condicoes: {},
      execucao: { pendentes: [] },
      rescisao: {
        modalidade: "unilateral", data_referencia: hojeBr(), hipoteses: [], fatos: [], clausulas_descumpridas: [], notificacoes_previas: [],
        prazo_defesa_dias_uteis: 15, notificacao: { data_recebimento: null }, defesa: { apresentada: null },
        eventos: [], multas_prejuizos: [], consequencias: { assuncao_objeto: false, ocupacao: false },
        prazo_resposta_dias_uteis: 5, quitacao_mutua: true, com_onus: false, plurianual_emaer: false, minuta: true,
      },
    };
  }
  return {
    ...base, natureza: "servico_continuo_demo", setor_financeiro: "Setor Financeiro",
    condicoes: { conta_vinculada: true, pendencias: [], empresa_ja_pagou: false, documentos_completos: true },
    conta_vinculada: { existe: true, banco: "", agencia: "", conta: "", gerente: null, endereco_agencia: null, percentual_encargos: null, conta_empresa: { banco: "", agencia: "", conta: "" } },
    pedido: { documento: "", data: null, data_documentos_completos: null, mes_ano_liberacao: "" },
    empregados: [],
    pagamento_direto: { fatura: { documento: "", valor: null }, itens: [], guias: [] },
    notificacao: { numero: "", prazo_dias_uteis: 5, prazo_regularizacao_dias_uteis: 2, evidencias: "", prazo_vencido_em: null },
    despacho: { numero: null, ordem: null },
  };
}
