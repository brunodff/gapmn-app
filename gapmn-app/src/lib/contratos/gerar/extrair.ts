// Texto dos documentos do Gerar Contrato, no navegador: PDF pelo pdf.js (o mesmo dos Reajustes) e DOCX abrindo o
// word/document.xml. Os rodapés repetidos ("Câmara Nacional de Modelos…", "Documento: … Hash MD5", nº de página) saem
// aqui, antes de o texto ir para a IA (§4.1 da especificação). O arquivo em si não sai do computador.
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import { strFromU8, unzipSync } from "fflate";
import { limparPaginas } from "./montar";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
const MAX_PAGINAS = 300;

export interface TextoLido { texto: string; paginas: number; tipo: "pdf" | "docx" }

async function paginasDoPdf(dados: Uint8Array): Promise<string[]> {
  const doc = await pdfjsLib.getDocument({ data: dados }).promise;
  const paginas: string[] = [];
  try {
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGINAS); p++) {
      const pag = await doc.getPage(p);
      const conteudo = await pag.getTextContent();
      const linhas = new Map<number, string[]>();
      for (const it of conteudo.items as TextItem[]) {
        if (!("str" in it) || !it.str.trim()) continue;
        const y = Math.round(it.transform[5]);
        linhas.set(y, [...(linhas.get(y) ?? []), it.str]);
      }
      paginas.push([...linhas.entries()].sort((a, b) => b[0] - a[0]).map(([, l]) => l.join(" ")).join("\n"));
    }
  } finally {
    await doc.destroy();
  }
  return paginas;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** Parágrafos do word/document.xml (células de tabela separadas por " | ") */
export function textoDoXmlWord(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, "\t").replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:tc>/g, " | ").replace(/<\/w:tr>/g, "\n").replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTIDADES[e] ?? m)
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").replace(/\s*\|\s*$/, "").trim()).filter(Boolean).join("\n");
}

export async function lerDocumento(arquivo: File): Promise<TextoLido> {
  const dados = new Uint8Array(await arquivo.arrayBuffer());
  const nome = arquivo.name.toLowerCase();
  if (nome.endsWith(".docx") || (dados[0] === 0x50 && dados[1] === 0x4b)) {
    let xml: string;
    try {
      const zip = unzipSync(dados, { filter: (f) => f.name === "word/document.xml" });
      if (!zip["word/document.xml"]) throw new Error("sem word/document.xml");
      xml = strFromU8(zip["word/document.xml"]);
    } catch {
      throw new Error(`${arquivo.name}: não é um .docx válido (use PDF ou DOCX).`);
    }
    const texto = textoDoXmlWord(xml);
    if (texto.length < 200) throw new Error(`${arquivo.name}: o .docx está quase vazio.`);
    return { texto, paginas: 0, tipo: "docx" };
  }
  if (nome.endsWith(".doc")) throw new Error(`${arquivo.name}: o formato .doc antigo não é lido; salve como .docx ou PDF.`);
  const paginas = await paginasDoPdf(dados);
  const texto = limparPaginas(paginas);
  if (texto.replace(/\s/g, "").length < 200) {
    throw new Error(`${arquivo.name}: o PDF não tem texto (parece digitalizado). Envie o PDF gerado pelo sistema (com texto) ou o .docx.`);
  }
  return { texto, paginas: paginas.length, tipo: "pdf" };
}
