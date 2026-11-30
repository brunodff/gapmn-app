// Traz para o app o kit do Gerar Contrato da SCON (pacote "Gerar-Contrato_gapmnapp", do Chefe da SCON).
//
//   node scripts/contratos/importar_kit_contrato.mjs <pasta do pacote (a que tem kit/ e LEIA-ME.md)>
//
// Desde a rev4 (30/11/2026) o kit não usa IA: o motor (kit/motor/, regex + tabelas, pdfplumber) lê os documentos e
// monta o contrato, e o servico.py liga as duas telas. Tudo roda no navegador pelo Pyodide, como os Reajustes e os
// Termos Aditivos. Copia kit/*.py, kit/motor/*.py, o catálogo de naturezas de despesa, o esquema, as regras e o
// brasão para src/lib/contratos/gerar/kit/ (apaga antes o que havia, para não sobrar arquivo de versão antiga) e
// grava VERSAO.txt com o hash de cada arquivo.
// NÃO copia kit/unidades_apoiadas_inicial.json, kit/testes_motor.py nem exemplos/: têm nomes, CPF e matrículas (o
// repositório é público); rode o testes_motor.py na pasta do pacote antes de importar (tem que passar);
// a carga inicial das unidades vai direto para o banco.
// Recusa arquivo com CPF ou e-mail. Rode de novo sempre que a SCON mandar versão nova do kit.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const origem = process.argv[2];
if (!origem) throw new Error("uso: node scripts/contratos/importar_kit_contrato.mjs <pasta do pacote Gerar-Contrato>");
const AQUI = decodeURIComponent(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1"));
const DESTINO = path.join(AQUI, "..", "..", "src", "lib", "contratos", "gerar", "kit");
const KIT = path.join(origem, "kit");

// testes_motor.py: testes do kit com nomes e CPF de representantes (rodam só na máquina de quem importa)
const FORA = new Set(["unidades_apoiadas_inicial.json", "testes_motor.py"]);
const ACEITOS = /\.(py|json|md|png|txt)$/;
const PESSOAL = [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, /[\w.-]+@[\w-]+\.[a-z]{2,}/i];

const arquivos = [];
const andar = (dir, rel = "") => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (e.name !== "__pycache__") andar(path.join(dir, e.name), r); }
    else if (ACEITOS.test(e.name) && !FORA.has(r)) arquivos.push(r);
  }
};
andar(KIT);
for (const obrig of ["servico.py", "gerar_contrato.py", "validar_contrato.py", "motor/__init__.py", "motor/montar.py", "catalogo_natureza_despesa.json", "brasao.png"]) {
  if (!arquivos.includes(obrig)) throw new Error(`falta ${obrig} no kit`);
}

fs.rmSync(DESTINO, { recursive: true, force: true });
fs.mkdirSync(DESTINO, { recursive: true });
const versao = [`Kit do Gerar Contrato da SCON importado em ${new Date().toISOString().slice(0, 10)} de ${path.basename(path.resolve(origem))}`];
for (const rel of arquivos.sort()) {
  const bytes = fs.readFileSync(path.join(KIT, rel));
  if (!rel.endsWith(".png")) {
    const txt = bytes.toString("utf8");
    for (const rx of PESSOAL) {
      const m = rx.exec(txt);
      if (m) throw new Error(`${rel}: parece dado pessoal ("${m[0]}"); confira antes de importar`);
    }
  }
  const dest = path.join(DESTINO, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, bytes);
  versao.push(`${rel}  sha256 ${crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12)}`);
}
fs.writeFileSync(path.join(DESTINO, "VERSAO.txt"), versao.join("\n") + "\n");
console.log(versao.join("\n"));
