// Sugestões e melhorias dos usuários (pedido do Bruno, 07/12/2026): quem está logado escreve no campo do menu
// lateral; só ADMIN e DEV leem e marcam a situação (tela /app?vista=sugestoes). Tabela app_sugestoes (migração
// 20261207_app_sugestoes.sql): o banco preenche autor, setor e data pelo login, e o RLS só deixa ADMIN/DEV ler.
import { supabase } from "./supabase";

export const SITUACOES = [
  ["nova", "Nova"], ["lida", "Lida"], ["em_andamento", "Em andamento"], ["feita", "Feita"], ["descartada", "Descartada"],
] as const;
export type Situacao = (typeof SITUACOES)[number][0];

export type Sugestao = {
  id: string; criado_em: string; autor_nome: string | null; autor_setor: string | null; autor_email: string | null;
  tela: string | null; texto: string; situacao: Situacao; atualizado_em: string | null; atualizado_por: string | null;
};

export const MAX_TEXTO = 4000;
export const textoOk = (t: string) => t.trim().length >= 3 && t.length <= MAX_TEXTO;

const semTabela = (m: string) => /does not exist|schema cache|42P01/i.test(m);
const erro = (m: string) => new Error(semTabela(m) ? "O banco ainda não tem a tabela das sugestões (migração 20261207_app_sugestoes)." : m);

/** Grava a sugestão (sem ler de volta: quem não é ADMIN/DEV não lê a tabela) */
export async function enviarSugestao(texto: string, tela: string | null): Promise<void> {
  if (!textoOk(texto)) throw new Error("Escreva a sugestão (de 3 a 4.000 caracteres).");
  const { error } = await supabase.from("app_sugestoes").insert({ texto: texto.trim(), tela });
  if (error) throw erro(error.message);
}

export async function listarSugestoes(): Promise<Sugestao[]> {
  const { data, error } = await supabase.from("app_sugestoes")
    .select("id, criado_em, autor_nome, autor_setor, autor_email, tela, texto, situacao, atualizado_em, atualizado_por")
    .order("criado_em", { ascending: false }).limit(1000);
  if (error) throw erro(error.message);
  return (data ?? []) as Sugestao[];
}

export async function marcarSugestao(id: string, situacao: Situacao, quem: string): Promise<void> {
  const { error } = await supabase.from("app_sugestoes")
    .update({ situacao, atualizado_em: new Date().toISOString(), atualizado_por: quem || null }).eq("id", id);
  if (error) throw erro(error.message);
}

/** Quantas estão como "nova" (número no menu de ADMIN/DEV); sem tabela ou sem acesso, 0 */
export async function contarNovas(): Promise<number> {
  const { count, error } = await supabase.from("app_sugestoes").select("id", { count: "exact", head: true }).eq("situacao", "nova");
  return error ? 0 : count ?? 0;
}
