// Cliente do worker do kit de Encerramento, Rescisão e Conta Vinculada: pedidos numerados (como o kit dos aditivos).
import type { Aba, PedidoProcedimento, RespostaProcedimento } from "./procedimentos.worker";

export interface ItemLista { n: number; chave: string; texto: string; responsavel: string; fundamento: string; gerado: boolean; arquivo: string | null }
export interface Conferencia {
  ok: boolean; erro?: string; detalhe?: string;
  itens: ItemLista[]; condicoes: Record<string, unknown>; alertas: { cor: string; texto: string }[]; resumo: Record<string, unknown>;
}
export interface Geracao { ok: boolean; erro?: string; arquivos: string[]; zip: Blob | null; saida: string }

type Pendente = { ok: (r: { resultado: unknown; arquivo?: ArrayBuffer }) => void; erro: (e: Error) => void; progresso?: (etapa: string) => void };
let worker: Worker | null = null;
let seq = 0;
const pendentes = new Map<number, Pendente>();

function obterWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./procedimentos.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (ev: MessageEvent<RespostaProcedimento>) => {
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
function pedir(pedido: SemId<PedidoProcedimento>, progresso?: (etapa: string) => void) {
  const id = ++seq;
  return new Promise<{ resultado: unknown; arquivo?: ArrayBuffer }>((ok, erro) => {
    pendentes.set(id, { ok, erro, progresso });
    obterWorker().postMessage({ ...pedido, id } as PedidoProcedimento);
  });
}

export const kitProcedimentos = {
  conferir: async (aba: Aba, dados: unknown, progresso?: (etapa: string) => void) =>
    (await pedir({ tipo: "conferir", aba, dados }, progresso)).resultado as Conferencia,
  gerar: async (aba: Aba, dados: unknown, progresso?: (etapa: string) => void): Promise<Geracao> => {
    const r = await pedir({ tipo: "gerar", aba, dados }, progresso);
    const res = r.resultado as Omit<Geracao, "zip">;
    return { ...res, arquivos: res.arquivos ?? [], zip: r.arquivo ? new Blob([r.arquivo], { type: "application/zip" }) : null };
  },
};
