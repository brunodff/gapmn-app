// Roda o kit do Gerar Contrato da SCON (Python) no navegador, num worker: Pyodide com python-docx, o mesmo Python dos
// Reajustes e dos Termos Aditivos (o navegador guarda em cache depois da primeira vez). Valida o contrato.json e gera o
// .docx com o validar_contrato.py e o gerar_contrato.py do kit, sem mudança.
import pontePy from "./ponte_contrato.py?raw";
import gerarPy from "./kit/gerar_contrato.py?raw";
import validarPy from "./kit/validar_contrato.py?raw";
import catalogoJson from "./kit/catalogo_natureza_despesa.json?raw";
import brasaoUrl from "./kit/brasao.png?url";

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/";

type Py = {
  loadPackage: (p: string[]) => Promise<void>;
  pyimport: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  runPython: (c: string) => unknown;
  FS: { mkdirTree: (p: string) => void; writeFile: (p: string, d: string | Uint8Array) => void; readFile: (p: string) => Uint8Array; unlink: (p: string) => void };
};

export type PedidoContrato =
  | { id: number; tipo: "iniciar" }
  | { id: number; tipo: "validar"; contrato: unknown }
  | { id: number; tipo: "gerar"; contrato: unknown };

export type RespostaContrato =
  | { id: number; tipo: "progresso"; etapa: string }
  | { id: number; tipo: "ok"; resultado: unknown; arquivo?: ArrayBuffer }
  | { id: number; tipo: "erro"; erro: string };

const ctx = self as unknown as {
  postMessage: (m: RespostaContrato, transferir?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<PedidoContrato>) => void) | null;
};
let carregando: Promise<Py> | null = null;

async function carregar(avisar: (etapa: string) => void): Promise<Py> {
  avisar("Baixando o Python do navegador (só na primeira vez)…");
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`);
  const py: Py = await loadPyodide({ indexURL: PYODIDE });
  avisar("Instalando o python-docx…");
  await py.loadPackage(["micropip", "lxml", "typing-extensions"]);
  await py.pyimport("micropip").install(["python-docx"]);
  avisar("Carregando o kit da SCON…");
  py.FS.mkdirTree("/contrato/kit");
  py.FS.writeFile("/contrato/ponte_contrato.py", pontePy);
  py.FS.writeFile("/contrato/kit/gerar_contrato.py", gerarPy);
  py.FS.writeFile("/contrato/kit/validar_contrato.py", validarPy);
  py.FS.writeFile("/contrato/kit/catalogo_natureza_despesa.json", catalogoJson);
  py.FS.writeFile("/contrato/kit/brasao.png", new Uint8Array(await (await fetch(brasaoUrl)).arrayBuffer()));
  py.runPython("import sys; sys.path.insert(0, '/contrato'); import ponte_contrato");
  return py;
}

function mensagem(e: unknown): string {
  const t = e instanceof Error ? e.message : String(e);
  const linhas = t.trim().split("\n").filter(Boolean);
  return (linhas[linhas.length - 1] ?? t).replace(/^(\w+Error|SystemExit):\s*/, "") || t;
}
const recortar = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

ctx.onmessage = async (ev: MessageEvent<PedidoContrato>) => {
  const p = ev.data;
  const avisar = (etapa: string) => ctx.postMessage({ id: p.id, tipo: "progresso", etapa } satisfies RespostaContrato);
  try {
    carregando ??= carregar(avisar);
    carregando.catch(() => { carregando = null; });
    const py = await carregando;
    const ponte = py.pyimport("ponte_contrato");
    const ok = (resultado: unknown, arquivo?: ArrayBuffer) =>
      ctx.postMessage({ id: p.id, tipo: "ok", resultado, arquivo } satisfies RespostaContrato, arquivo ? [arquivo] : []);
    switch (p.tipo) {
      case "iniciar": ok(true); return;
      case "validar": ok(JSON.parse(ponte.validar(JSON.stringify(p.contrato)))); return;
      case "gerar": {
        avisar("Gerando o .docx…");
        const destino = "/tmp/contrato.docx";
        const r = JSON.parse(ponte.gerar(JSON.stringify(p.contrato), destino)) as { ok: boolean };
        let docx: ArrayBuffer | undefined;
        if (r.ok) { docx = recortar(py.FS.readFile(destino)); py.FS.unlink(destino); }
        ok(r, docx);
        return;
      }
    }
  } catch (e) {
    ctx.postMessage({ id: p.id, tipo: "erro", erro: mensagem(e) } satisfies RespostaContrato);
  }
};
