// Rascunhos do Gerar Contrato (tabela contratos_gerados, migrações 20261128 e 20261130): formulário, o que o kit leu
// dos documentos (extraidos, para gerar de novo sem reler), as correções da conferência, o contrato.json, os alertas e
// o .docx (depósito contratos-gerados). Só SCON, ADMIN e DEV leem e gravam (RLS): quem não é SCON não guarda nem gera.
import { supabase } from "../../supabase";
import type { Checagem, Relatorio } from "./kitContrato";
import { numeroCompleto, type Campos, type Extraidos, type FormularioContrato } from "./montar";

export type Situacao = "lendo" | "lido" | "gerado" | "erro";
export interface Rascunho {
  id: string;
  numero: string | null; empresa: string | null; cnpj: string | null; unidade_sigla: string | null;
  pag_tr: string | null; pag_desmembrado: string | null; data_orcamento: string | null; indice: string | null;
  situacao: Situacao;
  formulario: FormularioContrato; extraidos: Extraidos | null; campos_editados: Partial<Campos> | null; contrato: Record<string, unknown> | null;
  resultado: (Checagem & { erro_leitura?: string | null; relatorio?: Relatorio }) | null; docx_path: string | null;
  criado_nome: string | null; criado_em: string; atualizado_em: string; atualizado_nome: string | null;
}
export type LinhaRascunho = Pick<Rascunho, "id" | "numero" | "empresa" | "unidade_sigla" | "situacao" | "atualizado_em" | "atualizado_nome" | "docx_path">;

const BALDE = "contratos-gerados";
const erroBanco = (m: string) => new Error(/does not exist|schema cache/i.test(m)
  ? "A tabela dos rascunhos do Gerar Contrato ainda não existe no banco (migrações 20261128 e 20261130 do Gerar Contrato)."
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

/** Grava (novo ou existente) e devolve o id. Os campos de ligação com Reajustes/Aditivos (§7) saem dos campos. */
export async function salvarRascunho(r: Partial<Rascunho> & { formulario: FormularioContrato }, quem: string | null, sufixoUnidade?: string | null): Promise<string> {
  const lidos = r.extraidos?.campos ?? {};
  const c: Campos = { ...lidos, ...(r.campos_editados ?? {}) };
  const sem = (v: unknown) => (v == null ? null : String(v).replace(/\[\[|\]\]/g, "").trim() || null);
  const linha = {
    ...r,
    numero: numeroCompleto(r.formulario, sufixoUnidade),
    empresa: r.formulario.empresa || null, cnpj: r.formulario.cnpj || null, unidade_sigla: r.formulario.unidade_sigla || null,
    pag_tr: sem(c.pag_tr), pag_desmembrado: r.formulario.pag_tipo === "PAG desmembrado" ? r.formulario.pag_desmembrado || null : null,
    data_orcamento: sem(c.data_orcamento), indice: sem(c.indice),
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
