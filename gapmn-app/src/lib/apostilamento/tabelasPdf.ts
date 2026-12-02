// Tabelas do PDF do contrato (pdfplumber no navegador) → itens do contrato inicial (revisão 11 da SCON).
import type { PedidoTabelas, RespostaTabelas } from "./tabelasPdf.worker";
import { itensDasTabelas } from "./itensIniciais";

let worker: Worker | null = null;
let seq = 0;
const pendentes = new Map<number, { ok: (t: string[][][]) => void; erro: (e: Error) => void; progresso?: (etapa: string) => void }>();

function obterWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./tabelasPdf.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (ev: MessageEvent<RespostaTabelas>) => {
    const r = ev.data, p = pendentes.get(r.id);
    if (!p) return;
    if (r.tipo === "progresso") { p.progresso?.(r.etapa); return; }
    pendentes.delete(r.id);
    if (r.tipo === "ok") p.ok(r.tabelas); else p.erro(new Error(r.erro));
  };
  worker.onerror = (e) => { for (const p of pendentes.values()) p.erro(new Error(e.message || "falha no leitor de PDF")); pendentes.clear(); worker = null; };
  return worker;
}

export function tabelasDoPdf(pdf: Uint8Array, progresso?: (etapa: string) => void): Promise<string[][][]> {
  const id = ++seq;
  const copia = pdf.slice().buffer as ArrayBuffer;
  return new Promise((ok, erro) => {
    pendentes.set(id, { ok, erro, progresso });
    obterWorker().postMessage({ id, pdf: copia } satisfies PedidoTabelas, [copia]);
  });
}

/** Itens da tabela do contrato inicial no PDF (null se o PDF não tem tabela de itens reconhecível) */
export async function itensDoPdf(pdf: Uint8Array, valorInicial: number | null, mesesVigencia = 12, progresso?: (etapa: string) => void) {
  return itensDasTabelas(await tabelasDoPdf(pdf, progresso), valorInicial, mesesVigencia);
}
