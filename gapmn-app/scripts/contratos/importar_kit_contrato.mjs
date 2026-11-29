// Traz para o app o kit do Gerar Contrato da SCON (pacote "Gerar-Contrato_gapmnapp", do Chefe da SCON).
//
//   node scripts/contratos/importar_kit_contrato.mjs <pasta do pacote (a que tem kit/ e LEIA-ME.md)>
//
// Copia o gerador e o validador (Python, rodam no navegador pelo Pyodide), o catálogo de naturezas de despesa, o
// esquema, o prompt e o brasão para src/lib/contratos/gerar/kit/ e grava VERSAO.txt com o hash de cada arquivo.
// O prompt (depois da linha "---") e o catálogo vão também para supabase/functions/gerar-contrato/kit.ts, que a
// função do servidor usa na chamada à API do Claude (o deploy da função não leva arquivos .md/.json soltos).
// NÃO copia kit/unidades_apoiadas_inicial.json nem exemplos/: têm nomes e matrículas (o repositório é público);
// a carga inicial das unidades vai direto para o banco.
// Recusa arquivo com CPF, e-mail ou CNPJ formatado. Rode de novo sempre que a SCON mandar versão nova do kit.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const origem = process.argv[2];
if (!origem) throw new Error("uso: node scripts/contratos/importar_kit_contrato.mjs <pasta do pacote Gerar-Contrato>");
const AQUI = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const RAIZ = path.join(decodeURIComponent(AQUI), "..", "..");
const DESTINO = path.join(RAIZ, "src", "lib", "contratos", "gerar", "kit");
const FUNCAO = path.join(RAIZ, "supabase", "functions", "gerar-contrato", "kit.ts");

const ARQUIVOS = ["gerar_contrato.py", "validar_contrato.py", "catalogo_natureza_despesa.json", "contrato_schema.json", "prompt_motor.md", "brasao.png"];
const PESSOAL = [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, /[\w.-]+@[\w-]+\.[\w.]+/, /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/];

fs.mkdirSync(DESTINO, { recursive: true });
const versao = [`Kit do Gerar Contrato da SCON importado em ${new Date().toISOString().slice(0, 10)} de ${path.basename(path.resolve(origem))}`];
for (const nome of ARQUIVOS) {
  const de = path.join(origem, "kit", nome);
  if (!fs.existsSync(de)) throw new Error(`falta ${nome} no kit`);
  const bytes = fs.readFileSync(de);
  if (!nome.endsWith(".png")) {
    const txt = bytes.toString("utf8");
    for (const rx of PESSOAL) {
      const m = rx.exec(txt);
      if (m) throw new Error(`${nome}: parece dado pessoal ("${m[0]}"); confira antes de importar`);
    }
  }
  fs.writeFileSync(path.join(DESTINO, nome), bytes);
  versao.push(`${nome}  sha256 ${crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`);
}
fs.writeFileSync(path.join(DESTINO, "VERSAO.txt"), versao.join("\n") + "\n");

// system prompt = o texto do prompt_motor.md a partir da linha "---" (o que vem antes é nota para o desenvolvedor)
const prompt = fs.readFileSync(path.join(DESTINO, "prompt_motor.md"), "utf8").replace(/\r\n/g, "\n");
const corte = prompt.search(/^---\s*$/m);
if (corte < 0) throw new Error("prompt_motor.md sem a linha '---'");
const system = prompt.slice(corte).replace(/^---\s*\n/, "").trim();
const catalogo = fs.readFileSync(path.join(DESTINO, "catalogo_natureza_despesa.json"), "utf8").replace(/\r\n/g, "\n").trim();
JSON.parse(catalogo);
fs.mkdirSync(path.dirname(FUNCAO), { recursive: true });
fs.writeFileSync(FUNCAO,
  "// Gerado por scripts/contratos/importar_kit_contrato.mjs a partir do kit da SCON (não editar à mão).\n" +
  `export const KIT_VERSAO = ${JSON.stringify(versao[0])};\n` +
  `export const PROMPT_MOTOR = ${JSON.stringify(system)};\n` +
  `export const CATALOGO_ND = ${JSON.stringify(catalogo)};\n`);
console.log(versao.join("\n"));
