// Rascunhos das abas Encerramento, Rescisão e Conta Vinculada (tabela contratos_procedimentos, coluna aba) e a lista de
// contratos de cada aba (Contratos SCON + cadastro dos Reajustes). Mesmo modelo dos Termos Aditivos: o formulário
// inteiro vai em "dados" (o dados.json do kit) e o andamento em "estado"; quem salva confere a versão.
import { supabase } from "../supabase";
import { classificar, dataIso, diasParaVencer } from "../aditivos/filtros";
import { carregarUnidades } from "../apostilamento/unidadesBanco";
import { acharUnidade, unidadePadrao } from "../apostilamento/unidades";
import type { Aba } from "./procedimentos.worker";
import type { Dados } from "./esquemas";
import { dadosIniciais, type ContratoCadastro } from "./prefill";
import type { EstadoProcedimento, Situacao } from "./fluxo";

export type { Situacao } from "./fluxo";
export interface RegistroProcedimento {
  id: string; aba: Aba; numero_contrato: string; ugr: string | null; situacao: Situacao; versao: number;
  dados: Dados; estado: EstadoProcedimento;
  criado_em: string; criado_nome: string | null; atualizado_em: string; atualizado_nome: string | null;
}
export type LinhaProcedimento = Pick<RegistroProcedimento, "id" | "aba" | "numero_contrato" | "ugr" | "situacao" | "atualizado_em" | "atualizado_nome">;
export interface ContratoDaAba {
  numero_contrato: string; contrato: string; empresa: string; objeto: string; ug: string; vigencia_fim: string | null; dias: number | null;
  demo: boolean; procedimento: LinhaProcedimento | null;
}

const TABELA = "contratos_procedimentos";

export async function procedimentos(aba: Aba): Promise<LinhaProcedimento[]> {
  const { data, error } = await supabase.from(TABELA).select("id, aba, numero_contrato, ugr, situacao, atualizado_em, atualizado_nome").eq("aba", aba).order("atualizado_em", { ascending: false });
  if (error) throw new Error(/does not exist|relation|schema cache/i.test(error.message) ? "A tabela contratos_procedimentos ainda não foi criada no banco." : error.message);
  return (data ?? []) as LinhaProcedimento[];
}

/** Contratos da aba: todos os do Contratos SCON, com o fim da vigência (carga do SILOMS ou cadastro) e o rascunho aberto */
export async function contratosDaAba(aba: Aba): Promise<ContratoDaAba[]> {
  const [s, c, p] = await Promise.all([
    supabase.from("contratos_scon").select("numero_contrato, ugr, fornecedor, descricao, data_final, categoria").limit(5000),
    supabase.from("contratos_apostilamento").select("numero_contrato, dados, carga, dedicacao_exclusiva").limit(5000),
    procedimentos(aba).catch(() => [] as LinhaProcedimento[]),
  ]);
  if (s.error) throw new Error(s.error.message);
  type Cad = { numero_contrato: string; dados: Record<string, any> | null; carga: Record<string, any> | null; dedicacao_exclusiva: boolean | null }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const cad = new Map(((c.data ?? []) as Cad[]).map((x) => [x.numero_contrato, x]));
  const aberto = new Map<string, LinhaProcedimento>();
  for (const x of p) if (!aberto.has(x.numero_contrato)) aberto.set(x.numero_contrato, x);
  return ((s.data ?? []) as { numero_contrato: string; ugr: string | null; fornecedor: string | null; descricao: string | null; data_final: string | null; categoria: string | null }[]).map((x) => {
    const r = cad.get(x.numero_contrato);
    const fim = r?.carga?.siloms?.vigencia_fim ?? x.data_final ?? null;
    const objeto = r?.dados?.objeto_resumido || r?.carga?.siloms?.descricao_resumida || x.descricao || "";
    const demo = !!r?.dedicacao_exclusiva || "continuado_com" in classificar({ numero: x.numero_contrato, objeto: `${r?.dados?.objeto_completo ?? ""} ${objeto}`, dedicacao_exclusiva: r?.dedicacao_exclusiva ? true : null, natureza_objeto: null, categoria: x.categoria });
    return {
      numero_contrato: x.numero_contrato, contrato: r?.dados?.contrato || x.numero_contrato, empresa: r?.dados?.empresa?.nome || x.fornecedor || "", objeto,
      ug: x.ugr || r?.carga?.siloms?.ug_responsavel || r?.dados?.om_contratante_sigla || "", vigencia_fim: dataIso(fim), dias: diasParaVencer(fim), demo,
      procedimento: aberto.get(x.numero_contrato) ?? null,
    };
  });
}

export async function carregarProcedimento(id: string): Promise<RegistroProcedimento> {
  const { data, error } = await supabase.from(TABELA).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Não achei este procedimento (apagado?).");
  return data as RegistroProcedimento;
}

/** Começa o procedimento com o que o cadastro do contrato já tem (contrato, contratada, OM, valores, vigência) */
export async function iniciarProcedimento(aba: Aba, numero_contrato: string, usuario: string | null): Promise<RegistroProcedimento> {
  const [s, c, u, sess] = await Promise.all([
    supabase.from("contratos_scon").select("numero_contrato, pag_nup, fornecedor, cnpj, descricao, data_inicio, data_final, vl_contratual, ugr").eq("numero_contrato", numero_contrato).maybeSingle(),
    supabase.from("contratos_apostilamento").select("dados, carga, dedicacao_exclusiva").eq("numero_contrato", numero_contrato).maybeSingle(),
    carregarUnidades().catch(() => ({ unidades: [] })),
    supabase.auth.getSession(),
  ]);
  const contrato = (s.data ?? { numero_contrato }) as ContratoCadastro & { ugr?: string | null };
  const carga = (c.data?.carga ?? null) as { siloms?: { ug_responsavel?: string } } | null;
  const dadosCad = (c.data?.dados ?? null) as Record<string, unknown> | null;
  const sigla = String(dadosCad?.om_contratante_sigla ?? "") || contrato.ugr || carga?.siloms?.ug_responsavel || "";
  const unidade = (sigla && acharUnidade(u.unidades, sigla)) || unidadePadrao(u.unidades) || null;
  const dados = dadosIniciais(aba, {
    contrato, cadastro: { dados: dadosCad, dedicacao_exclusiva: c.data?.dedicacao_exclusiva ?? false }, unidade,
    usuario: { nome: usuario, email: sess.data.session?.user.email ?? null },
  });
  const { data, error } = await supabase.from(TABELA).insert({
    aba, numero_contrato, ugr: contrato.ugr ?? null, dados, estado: {}, situacao: "rascunho", criado_nome: usuario, atualizado_nome: usuario,
  }).select("*").single();
  if (error) throw new Error(error.message);
  return data as RegistroProcedimento;
}

export async function salvarProcedimento(reg: RegistroProcedimento, dados: Dados, estado: RegistroProcedimento["estado"], quem: string | null, situacao?: Situacao): Promise<RegistroProcedimento> {
  const { data, error } = await supabase.from(TABELA).update({
    dados, estado, situacao: situacao ?? reg.situacao, versao: reg.versao + 1, atualizado_em: new Date().toISOString(), atualizado_nome: quem,
  }).eq("id", reg.id).eq("versao", reg.versao).select("*").maybeSingle();
  if (error) throw new Error(/42501|Somente a Seção/i.test(`${error.code} ${error.message}`) ? error.message.replace(/^.*?(Somente)/, "$1") : error.message);
  if (!data) throw new Error("Outra pessoa salvou depois que você abriu. Recarregue (os dados dela ficam) e refaça a alteração.");
  return data as RegistroProcedimento;
}

export async function apagarProcedimento(id: string): Promise<void> {
  const { error } = await supabase.from(TABELA).delete().eq("id", id);
  if (error) throw new Error(/row-level|permission/i.test(error.message) ? "Só quem criou, a SCON, ADMIN e DEV podem apagar." : error.message);
}
