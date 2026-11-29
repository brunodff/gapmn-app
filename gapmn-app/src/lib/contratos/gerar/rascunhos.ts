// Rascunhos do Gerar Contrato (tabela contratos_gerados, migração 20261128): formulário, textos extraídos, nº do lote
// da leitura, contrato.json com as correções da conferência, alertas e o .docx (depósito contratos-gerados). Só SCON,
// ADMIN e DEV leem e gravam (RLS), então quem não é SCON não guarda nem gera.
import { supabase } from "../../supabase";
import type { Checagem } from "./kitContrato";
import type { Contrato, DocChave, FormularioContrato } from "./montar";

export type Situacao = "lendo" | "lido" | "gerado" | "erro";
export interface Rascunho {
  id: string;
  numero: string | null; empresa: string | null; cnpj: string | null; unidade_sigla: string | null;
  pag_tr: string | null; pag_desmembrado: string | null; data_orcamento: string | null; indice: string | null;
  situacao: Situacao; lote: string | null; tentativa: number;
  formulario: FormularioContrato; textos: Partial<Record<DocChave, string>>; contrato: Contrato | null;
  resultado: (Checagem & { erro_leitura?: string | null }) | null; resposta_bruta: string | null; docx_path: string | null;
  criado_nome: string | null; criado_em: string; atualizado_em: string; atualizado_nome: string | null;
}
export type LinhaRascunho = Pick<Rascunho, "id" | "numero" | "empresa" | "unidade_sigla" | "situacao" | "atualizado_em" | "atualizado_nome" | "docx_path">;

const BALDE = "contratos-gerados";
const erroBanco = (m: string) => new Error(/does not exist|schema cache/i.test(m)
  ? "A tabela dos rascunhos do Gerar Contrato ainda não existe no banco (migração 20261128_gerar_contrato)."
  : /row-level security|permission denied/i.test(m) ? "Somente a Seção de Contratos (SCON) guarda e gera contratos." : m);

export async function listarRascunhos(): Promise<LinhaRascunho[]> {
  const { data, error } = await supabase.from("contratos_gerados")
    .select("id, numero, empresa, unidade_sigla, situacao, atualizado_em, atualizado_nome, docx_path").order("atualizado_em", { ascending: false }).limit(60);
  if (error) throw erroBanco(error.message);
  return (data ?? []) as LinhaRascunho[];
}

export async function carregarRascunho(id: string): Promise<Rascunho> {
  const { data, error } = await supabase.from("contratos_gerados").select("*").eq("id", id).maybeSingle();
  if (error) throw erroBanco(error.message);
  if (!data) throw new Error("Rascunho não encontrado (apagado?).");
  return data as Rascunho;
}

/** Grava (novo ou existente) e devolve o id. Os campos de ligação com Reajustes/Aditivos (§7) saem do contrato. */
export async function salvarRascunho(r: Partial<Rascunho> & { formulario: FormularioContrato }, quem: string | null): Promise<string> {
  const c = r.contrato ?? null;
  const reaj = c?.blocos.find((b) => b.tipo === "reajuste");
  const linha = {
    ...r,
    numero: c?.numero ?? r.numero ?? null,
    empresa: r.formulario.empresa || null, cnpj: r.formulario.cnpj || null, unidade_sigla: r.formulario.unidade_sigla || null,
    pag_tr: c?.pag_tr || null, pag_desmembrado: c?.pag_desmembrado || null,
    data_orcamento: reaj?.data_orcamento?.replace(/\[\[|\]\]/g, "") || null, indice: reaj?.indice?.replace(/\[\[|\]\]/g, "") || null,
    atualizado_em: new Date().toISOString(), atualizado_nome: quem,
  };
  delete (linha as { criado_em?: string }).criado_em;
  delete (linha as { id?: string }).id;
  if (r.id) {
    const { error } = await supabase.from("contratos_gerados").update(linha).eq("id", r.id);
    if (error) throw erroBanco(error.message);
    return r.id;
  }
  const { data, error } = await supabase.from("contratos_gerados").insert({ ...linha, criado_nome: quem }).select("id").single();
  if (error) throw erroBanco(error.message);
  return (data as { id: string }).id;
}

export async function enviarDocx(id: string, nome: string, docx: Blob): Promise<string> {
  const caminho = `${id}/${nome.replace(/[\\/]+/g, "-")}`;
  const { error } = await supabase.storage.from(BALDE).upload(caminho, docx, {
    upsert: true, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  if (error) throw erroBanco(error.message);
  return caminho;
}

export async function baixarDocx(caminho: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BALDE).download(caminho);
  if (error || !data) throw erroBanco(error?.message ?? "arquivo não encontrado");
  return data;
}

export async function apagarRascunho(l: Pick<Rascunho, "id" | "docx_path">): Promise<void> {
  if (l.docx_path) await supabase.storage.from(BALDE).remove([l.docx_path]);
  const { error } = await supabase.from("contratos_gerados").delete().eq("id", l.id);
  if (error) throw erroBanco(error.message);
}
