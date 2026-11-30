// Cliente do worker do kit do Gerar Contrato: uma instância por aba, pedidos numerados (como os Termos Aditivos).
import type { DocumentoKit, PedidoContrato, RespostaContrato } from "./contrato.worker";
import type { Campos, Extraidos, FormularioKit, UnidadeKit } from "./montar";

type Pendente = { ok: (r: { resultado: unknown; arquivo?: ArrayBuffer }) => void; erro: (e: Error) => void; progresso?: (etapa: string) => void };
let worker: Worker | null = null;
let seq = 0;
const pendentes = new Map<number, Pendente>();

function obterWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./contrato.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (ev: MessageEvent<RespostaContrato>) => {
    const r = ev.data;
    if (r.tipo === "progresso") { for (const q of pendentes.values()) q.progresso?.(r.etapa); return; }
    const p = pendentes.get(r.id);
    if (!p) return;
    pendentes.delete(r.id);
    if (r.tipo === "ok") p.ok({ resultado: r.resultado, arquivo: r.arquivo });
    else p.erro(new Error(r.erro));
  };
  worker.onerror = (ev) => {
    const e = new Error(ev.message || "o kit parou");
    for (const p of pendentes.values()) p.erro(e);
    pendentes.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

type SemId<T> = T extends { id: number } ? Omit<T, "id"> : never;
function pedir(pedido: SemId<PedidoContrato>, progresso?: (etapa: string) => void, transferir: Transferable[] = []) {
  const id = ++seq;
  return new Promise<{ resultado: unknown; arquivo?: ArrayBuffer }>((ok, erro) => {
    pendentes.set(id, { ok, erro, progresso });
    obterWorker().postMessage({ ...pedido, id } as PedidoContrato, transferir);
  });
}

export interface Pendencia { onde?: string; o_que?: string }
export interface Checagem { erros: string[]; alertas: string[]; pendencias?: Pendencia[]; ajustes?: Pendencia[] }
/** etapa_ler do kit: os campos da conferência e o que guardar no rascunho */
export interface Leitura extends Checagem { ok: boolean; extraidos?: Extraidos; campos?: Campos }
export interface Relatorio { pendencias?: Pendencia[]; ajustes?: Pendencia[]; inconsistencias?: string[] }
export interface Geracao extends Checagem { ok: boolean; nome_arquivo?: string; relatorio?: Relatorio; contrato?: Record<string, unknown>; docx: Blob | null }
type Contexto = { form: FormularioKit; unidade: UnidadeKit };

export const kitContrato = {
  iniciar: (progresso?: (etapa: string) => void) => pedir({ tipo: "iniciar" }, progresso).then(() => true),
  /** Lê os documentos (chaves do kit: tr, minuta, homologacao, proposta, empenho) */
  ler: async (documentos: { chave: string; arquivo: File }[], c: Contexto, progresso?: (etapa: string) => void): Promise<Leitura> => {
    const docs: DocumentoKit[] = await Promise.all(documentos.map(async (d) => ({ chave: d.chave, nome: d.arquivo.name, bytes: await d.arquivo.arrayBuffer() })));
    return (await pedir({ tipo: "ler", documentos: docs, ...c }, progresso, docs.map((d) => d.bytes))).resultado as Leitura;
  },
  /** Erros, alertas e pendências com as correções da conferência (sem gerar o arquivo) */
  conferir: async (extraidos: Extraidos, editados: Partial<Campos>, c: Contexto) =>
    (await pedir({ tipo: "conferir", extraidos, editados, ...c })).resultado as Checagem,
  /** etapa_gerar do kit: o .docx (só se o validador não tiver erros) e o relatório */
  gerar: async (extraidos: Extraidos, editados: Partial<Campos>, c: Contexto, progresso?: (etapa: string) => void): Promise<Geracao> => {
    const r = await pedir({ tipo: "gerar", extraidos, editados, ...c }, progresso);
    const res = r.resultado as Omit<Geracao, "docx">;
    return { ...res, docx: r.arquivo ? new Blob([r.arquivo], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }) : null };
  },
};
