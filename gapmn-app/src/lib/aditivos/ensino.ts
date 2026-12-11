// Conteúdo de ensino da revisão 13 da SCON (10/12/2026), em src/lib/aditivos/ensino/*.json: editar o texto ali não
// exige mexer no código. ajuda_lista.json = ajuda "?" de cada item da Lista (mesma chave da Lista); glossario.json e
// quiz_aditivos.json = página "Aprender".
import ajuda from "./ensino/ajuda_lista.json";
import glossario from "./ensino/glossario.json";
import quiz from "./ensino/quiz_aditivos.json";

export interface Ajuda { titulo: string; o_que?: string; por_que?: string; onde?: string; base?: string; video?: [string, number] }
export interface Termo { termo: string; definicao: string }
export interface Pergunta { pergunta: string; opcoes: string[]; correta: number; explicacao: string }

export const AJUDA_LISTA = ajuda as unknown as Record<string, Ajuda>;
export const GLOSSARIO = glossario as Termo[];
export const QUIZ = quiz as Pergunta[];

/** Chave da ajuda para o item da Lista (os pareceres referenciais saem numerados: parecer_referencial_1…) */
export function chaveDaAjuda(chave: string): string | null {
  if (chave in AJUDA_LISTA) return chave;
  const base = chave.replace(/_\d+$/, "");
  return base in AJUDA_LISTA ? base : null;
}
