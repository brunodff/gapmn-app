// Roda o kit da SCON de Encerramento, Rescisão e Conta Vinculada (Python) no navegador, num worker: Pyodide com
// python-docx, o mesmo Python dos Termos Aditivos (o navegador guarda em cache depois da primeira vez). A ponte
// (ponte_contratos_scon.py) recebe o dados.json do formulário e devolve a Lista, as condições e os alertas, ou gera os
// .docx numerados pela Lista e o .zip. Um worker só para as três abas.
import pontePy from "./ponte_contratos_scon.py?raw";
import comumPy from "./kit/scon_comum.py?raw";
import docsPy from "./kit/docs_comuns.py?raw";
import encPy from "./kit/gerar_encerramento.py?raw";
import rescPy from "./kit/gerar_rescisao.py?raw";
import cvPy from "./kit/gerar_conta_vinculada.py?raw";
import brasaoUrl from "../aditivos/kit/brasao.png?url";

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/"; // a mesma do worker dos aditivos
const KIT: [string, string][] = [
  ["scon_comum.py", comumPy], ["docs_comuns.py", docsPy], ["gerar_encerramento.py", encPy], ["gerar_rescisao.py", rescPy], ["gerar_conta_vinculada.py", cvPy],
];

export type Aba = "encerramento" | "rescisao" | "conta_vinculada";
export type PedidoProcedimento =
  | { id: number; tipo: "iniciar" }
  | { id: number; tipo: "conferir"; aba: Aba; dados: unknown }
  | { id: number; tipo: "gerar"; aba: Aba; dados: unknown };
export type RespostaProcedimento =
  | { id: number; tipo: "progresso"; etapa: string }
  | { id: number; tipo: "ok"; resultado: unknown; arquivo?: ArrayBuffer }
  | { id: number; tipo: "erro"; erro: string };

type Py = {
  loadPackage: (p: string[]) => Promise<void>;
  pyimport: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  runPython: (c: string) => unknown;
  FS: { mkdirTree: (p: string) => void; writeFile: (p: string, d: string | Uint8Array) => void; readFile: (p: string) => Uint8Array };
};
const ctx = self as unknown as {
  postMessage: (m: RespostaProcedimento, transferir?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<PedidoProcedimento>) => void) | null;
};
let carregando: Promise<Py> | null = null;

async function carregar(avisar: (etapa: string) => void): Promise<Py> {
  avisar("Baixando o Python do navegador (só na primeira vez)…");
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`);
  const py: Py = await loadPyodide({ indexURL: PYODIDE });
  avisar("Instalando python-docx…");
  await py.loadPackage(["micropip", "lxml", "typing-extensions"]);
  await py.pyimport("micropip").install(["python-docx"]);
  avisar("Carregando o kit da SCON…");
  py.FS.mkdirTree("/scon/kit");
  py.FS.writeFile("/scon/ponte_contratos_scon.py", pontePy);
  for (const [nome, conteudo] of KIT) py.FS.writeFile(`/scon/kit/${nome}`, conteudo);
  py.FS.writeFile("/scon/kit/brasao.png", new Uint8Array(await (await fetch(brasaoUrl)).arrayBuffer()));
  py.runPython("import sys; sys.path.insert(0, '/scon'); import ponte_contratos_scon");
  return py;
}

const recortar = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

ctx.onmessage = async (ev: MessageEvent<PedidoProcedimento>) => {
  const p = ev.data;
  const avisar = (etapa: string) => ctx.postMessage({ id: p.id, tipo: "progresso", etapa });
  try {
    carregando ??= carregar(avisar);
    carregando.catch(() => { carregando = null; });
    const py = await carregando;
    const ponte = py.pyimport("ponte_contratos_scon");
    if (p.tipo === "iniciar") { ctx.postMessage({ id: p.id, tipo: "ok", resultado: true }); return; }
    if (p.tipo === "conferir") {
      ctx.postMessage({ id: p.id, tipo: "ok", resultado: JSON.parse(ponte.conferir(p.aba, JSON.stringify(p.dados))) });
      return;
    }
    avisar("Gerando os documentos…");
    const r = JSON.parse(ponte.gerar(p.aba, JSON.stringify(p.dados), `/tmp/${p.aba}`)) as { ok: boolean; zip: string | null };
    if (!r.ok || !r.zip) { ctx.postMessage({ id: p.id, tipo: "ok", resultado: r }); return; }
    const zip = recortar(py.FS.readFile(r.zip));
    ctx.postMessage({ id: p.id, tipo: "ok", resultado: r, arquivo: zip }, [zip]);
  } catch (e) {
    const t = e instanceof Error ? e.message : String(e);
    const linhas = t.trim().split("\n").filter(Boolean);
    ctx.postMessage({ id: p.id, tipo: "erro", erro: (linhas[linhas.length - 1] ?? t).replace(/^(\w+Error|SystemExit):\s*/, "") || t });
  }
};
