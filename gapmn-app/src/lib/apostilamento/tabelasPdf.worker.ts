// Tabelas de um PDF pelo pdfplumber, no navegador (Pyodide), como o itens_contrato_inicial.py da SCON lê o contrato
// inicial (revisão 11): o mesmo Python do Gerar Contrato e dos Termos Aditivos, que o navegador guarda em cache.
// Devolve as tabelas como estão (listas de linhas); quem escolhe a tabela de itens e monta os itens é o
// itensIniciais.ts. O PDF não sai do computador.
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/";

type Py = {
  loadPackage: (p: string[]) => Promise<void>;
  runPython: (c: string) => unknown;
  runPythonAsync: (c: string) => Promise<unknown>;
  globals: { get: (n: string) => (...a: unknown[]) => string };
  FS: { writeFile: (p: string, d: Uint8Array) => void; unlink: (p: string) => void };
};
export type PedidoTabelas = { id: number; pdf: ArrayBuffer };
export type RespostaTabelas =
  | { id: number; tipo: "progresso"; etapa: string }
  | { id: number; tipo: "ok"; tabelas: string[][][] }
  | { id: number; tipo: "erro"; erro: string };

const ctx = self as unknown as { postMessage: (m: RespostaTabelas) => void; onmessage: ((ev: MessageEvent<PedidoTabelas>) => void) | null };
let carregando: Promise<Py> | null = null;

async function carregar(avisar: (etapa: string) => void): Promise<Py> {
  avisar("Baixando o Python do navegador (só na primeira vez)…");
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`);
  const py: Py = await loadPyodide({ indexURL: PYODIDE });
  avisar("Instalando o leitor de tabelas do PDF…");
  await py.loadPackage(["micropip", "typing-extensions", "cryptography"]);
  // pdfplumber sem as dependências de imagem (pypdfium2/Pillow): só texto e tabelas
  await py.runPythonAsync(`
import micropip
await micropip.install(["charset-normalizer"])
await micropip.install(["pdfminer.six==20260107", "pdfplumber==0.11.11"], deps=False)
`);
  py.runPython(`
import json, pdfplumber
def tabelas_do_pdf(caminho):
    out = []
    with pdfplumber.open(caminho) as pdf:
        for pg in pdf.pages:
            for t in pg.extract_tables():
                if t:
                    out.append([[("" if c is None else str(c)).replace("\\n", " ").strip() for c in linha] for linha in t])
    return json.dumps(out, ensure_ascii=False)
`);
  return py;
}

ctx.onmessage = async (ev: MessageEvent<PedidoTabelas>) => {
  const p = ev.data;
  const avisar = (etapa: string) => ctx.postMessage({ id: p.id, tipo: "progresso", etapa });
  try {
    carregando ??= carregar(avisar);
    carregando.catch(() => { carregando = null; });
    const py = await carregando;
    avisar("Lendo as tabelas do PDF do contrato…");
    const caminho = `/tmp/contrato_${p.id}.pdf`;
    py.FS.writeFile(caminho, new Uint8Array(p.pdf));
    try {
      ctx.postMessage({ id: p.id, tipo: "ok", tabelas: JSON.parse(py.globals.get("tabelas_do_pdf")(caminho)) });
    } finally { py.FS.unlink(caminho); }
  } catch (e) {
    const t = e instanceof Error ? e.message : String(e);
    ctx.postMessage({ id: p.id, tipo: "erro", erro: t.trim().split("\n").filter(Boolean).pop() ?? t });
  }
};
