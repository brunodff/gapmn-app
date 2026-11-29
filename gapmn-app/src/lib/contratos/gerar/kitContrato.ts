// Cliente do worker do kit do Gerar Contrato: uma instância por aba, pedidos numerados (como os Termos Aditivos).
import type { PedidoContrato, RespostaContrato } from "./contrato.worker";
import type { Contrato } from "./montar";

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
function pedir(pedido: SemId<PedidoContrato>, progresso?: (etapa: string) => void) {
  const id = ++seq;
  return new Promise<{ resultado: unknown; arquivo?: ArrayBuffer }>((ok, erro) => {
    pendentes.set(id, { ok, erro, progresso });
    obterWorker().postMessage({ ...pedido, id } as PedidoContrato);
  });
}

export interface Checagem { erros: string[]; alertas: string[] }

export const kitContrato = {
  iniciar: (progresso?: (etapa: string) => void) => pedir({ tipo: "iniciar" }, progresso).then(() => true),
  /** validar_contrato.py: erros bloqueiam a geração; alertas vão para a conferência */
  validar: async (contrato: Contrato, progresso?: (etapa: string) => void) => (await pedir({ tipo: "validar", contrato }, progresso)).resultado as Checagem,
  /** gerar_contrato.py (só se o validador não tiver erros) */
  gerar: async (contrato: Contrato, progresso?: (etapa: string) => void): Promise<Checagem & { ok: boolean; docx: Blob | null }> => {
    const r = await pedir({ tipo: "gerar", contrato }, progresso);
    const res = r.resultado as Checagem & { ok: boolean };
    return { ...res, docx: r.arquivo ? new Blob([r.arquivo], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }) : null };
  },
};
