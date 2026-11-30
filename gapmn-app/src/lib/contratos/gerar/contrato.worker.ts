// Roda o kit do Gerar Contrato da SCON (rev4, sem IA) no navegador, num worker: Pyodide com pdfplumber e
// python-docx, o mesmo Python dos Reajustes e dos Termos Aditivos (o navegador guarda em cache depois da primeira
// vez). O motor do kit lê o TR, a minuta, a homologação, a proposta e a NE por regras fixas e monta o contrato; os
// documentos não saem do computador.
import pontePy from "./ponte_contrato.py?raw";
import catalogoJson from "./kit/catalogo_natureza_despesa.json?raw";
import brasaoUrl from "./kit/brasao.png?url";

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/";
/** kit/*.py e kit/motor/*.py, como texto, com o caminho relativo à pasta kit/ */
const KIT_PY = import.meta.glob("./kit/**/*.py", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

type Py = {
  loadPackage: (p: string[]) => Promise<void>;
  pyimport: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  runPython: (c: string) => unknown;
  runPythonAsync: (c: string) => Promise<unknown>;
  FS: { mkdirTree: (p: string) => void; writeFile: (p: string, d: string | Uint8Array) => void; readFile: (p: string) => Uint8Array; unlink: (p: string) => void; readdir: (p: string) => string[] };
};

export type DocumentoKit = { chave: string; nome: string; bytes: ArrayBuffer };
export type PedidoContrato =
  | { id: number; tipo: "iniciar" }
  | { id: number; tipo: "ler"; documentos: DocumentoKit[]; form: unknown; unidade: unknown }
  | { id: number; tipo: "conferir"; extraidos: unknown; editados: unknown; form: unknown; unidade: unknown }
  | { id: number; tipo: "gerar"; extraidos: unknown; editados: unknown; form: unknown; unidade: unknown };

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
  avisar("Instalando o leitor de PDF e o python-docx…");
  await py.loadPackage(["micropip", "lxml", "typing-extensions", "cryptography"]);
  // pdfplumber sem as dependências de imagem (pypdfium2/Pillow): o motor só lê texto e tabelas
  await py.runPythonAsync(`
import micropip
await micropip.install(["python-docx", "charset-normalizer"])
await micropip.install(["pdfminer.six==20260107", "pdfplumber==0.11.11"], deps=False)
`);
  avisar("Carregando o kit da SCON…");
  py.FS.mkdirTree("/contrato/kit/motor");
  py.FS.writeFile("/contrato/ponte_contrato.py", pontePy);
  for (const [caminho, texto] of Object.entries(KIT_PY)) py.FS.writeFile(`/contrato/kit/${caminho.replace(/^\.\/kit\//, "")}`, texto);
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
const extensao = (nome: string, b: Uint8Array) => {
  const e = /\.(pdf|docx)$/i.exec(nome)?.[0]?.toLowerCase();
  return e ?? (b[0] === 0x50 && b[1] === 0x4b ? ".docx" : ".pdf");
};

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
      case "ler": {
        avisar("Lendo o TR, a minuta, a homologação e a proposta…");
        py.FS.mkdirTree("/tmp/docs");
        const caminhos: Record<string, string> = {};
        for (const d of p.documentos) {
          const bytes = new Uint8Array(d.bytes);
          const c = `/tmp/docs/${d.chave}${extensao(d.nome, bytes)}`;
          py.FS.writeFile(c, bytes);
          caminhos[d.chave] = c;
        }
        try {
          ok(JSON.parse(ponte.ler(JSON.stringify(caminhos), JSON.stringify(p.form), JSON.stringify(p.unidade))));
        } finally {
          for (const c of Object.values(caminhos)) py.FS.unlink(c);
        }
        return;
      }
      case "conferir":
        ok(JSON.parse(ponte.conferir(JSON.stringify(p.extraidos), JSON.stringify(p.editados), JSON.stringify(p.form), JSON.stringify(p.unidade))));
        return;
      case "gerar": {
        avisar("Gerando o .docx…");
        const destino = "/tmp/contrato.docx";
        const r = JSON.parse(ponte.gerar(JSON.stringify(p.extraidos), JSON.stringify(p.editados), JSON.stringify(p.form), JSON.stringify(p.unidade), destino)) as { ok: boolean };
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
