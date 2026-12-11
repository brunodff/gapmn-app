// Traz para o app o kit da SCON de Encerramento, Rescisão e Conta Vinculada (pacote "SCON-gapmnapp_Encerramento-
// Rescisao-ContaVinculada", rev3 de 10/12/2026) e o deixa pronto para rodar no navegador (Pyodide):
//
//   node scripts/procedimentos/importar_kit.mjs <pasta do pacote>
//
// Copia kit/scon_comum.py, docs_comuns.py, gerar_encerramento.py, gerar_rescisao.py, gerar_conta_vinculada.py e
// site/ponte_contratos_scon.py para src/lib/procedimentos/ (o worker os importa como texto) e os exemplos fictícios
// para src/lib/procedimentos/fixtures/. O repositório é público: o nome, o telefone e o e-mail do contato da SCON que o
// kit traz como valor padrão saem do código (viram campos "[ ]" a preencher; o site manda o contato da tela).
// Rode de novo sempre que a SCON mandar versão nova do pacote.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const origem = process.argv[2];
if (!origem) throw new Error("uso: node scripts/procedimentos/importar_kit.mjs <pasta do pacote>");
const AQUI = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
const DESTINO = path.join(AQUI, "..", "..", "src", "lib", "procedimentos");
const KIT = ["scon_comum.py", "docs_comuns.py", "gerar_encerramento.py", "gerar_rescisao.py", "gerar_conta_vinculada.py"];
const EXEMPLOS = ["exemplo_encerramento.json", "exemplo_encerramento_demo.json", "exemplo_encerramento_demo_comprovado.json", "exemplo_unilateral.json",
  "exemplo_unilateral_demo.json", "exemplo_amigavel.json", "exemplo_sem_credito.json", "exemplo_cv_direta.json", "exemplo_cv_reembolso.json", "exemplo_cv_salario.json"];

/** [arquivo, trecho, troca]: dados pessoais do contato da SCON que o kit usa como padrão */
const TROCAS = [
  ["scon_comum.py", /ct\.get\("nome", "[^"]*"\)/, 'ct.get("nome") or marcador("nome do contato da SCON")'],
  ["scon_comum.py", /ct\.get\("posto", "[^"]*"\)/, 'ct.get("posto") or marcador("posto")'],
  ["scon_comum.py", /ct\.get\("telefone", "[^"]*"\)/, 'ct.get("telefone") or marcador("telefone")'],
  ["scon_comum.py", /ct\.get\("email", "[^"]*"\)/, 'ct.get("email") or marcador("e-mail")'],
  ["gerar_encerramento.py", /rf\.get\("signatario", "[^"]*"\)/, 'rf.get("signatario") or "[nome do signatário]"'],
];
// e-mail de pessoa (nome com ponto ou número; o institucional da OM, como gapmn@, fica) ou celular
const PESSOAIS = /[a-z]+[.0-9][a-z0-9._%+-]*@fab\.mil\.br|\(\d{2}\) 9\d{4}-\d{4}/i;

fs.mkdirSync(path.join(DESTINO, "kit"), { recursive: true });
fs.mkdirSync(path.join(DESTINO, "fixtures"), { recursive: true });
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex").slice(0, 12);
const versao = [];
let retirados = 0;
for (const nome of KIT) {
  let t = fs.readFileSync(path.join(origem, "kit", nome), "utf8");
  versao.push(`${nome}: sha256 ${hash(t)} (original)`);
  for (const [arq, de, para] of TROCAS) {
    if (arq !== nome) continue;
    if (!de.test(t)) throw new Error(`${nome}: não achei ${de} (o pacote mudou: confira os dados pessoais à mão)`);
    t = t.replace(de, para);
    retirados++;
  }
  if (PESSOAIS.test(t)) throw new Error(`${nome}: ainda tem e-mail ou celular (${t.match(PESSOAIS)[0]}): acrescente em TROCAS`);
  fs.writeFileSync(path.join(DESTINO, "kit", nome), t);
}
fs.copyFileSync(path.join(origem, "site", "ponte_contratos_scon.py"), path.join(DESTINO, "ponte_contratos_scon.py"));
for (const e of EXEMPLOS) {
  const j = JSON.parse(fs.readFileSync(path.join(origem, "kit", e), "utf8"));
  if (j.relatorio_final?.signatario) j.relatorio_final.signatario = "SIGNATÁRIO FICTÍCIO";
  const t = JSON.stringify(j, null, 1);
  if (PESSOAIS.test(t)) throw new Error(`${e}: tem e-mail ou celular de pessoa`);
  fs.writeFileSync(path.join(DESTINO, "fixtures", e), t + "\n");
}
fs.writeFileSync(path.join(DESTINO, "kit", "VERSAO.txt"),
  `Kit de Encerramento, Rescisão e Conta Vinculada da SCON (rev3, 10/12/2026)\n${versao.join("\n")}\nimportado em ${new Date().toISOString().slice(0, 10)}\n`);
console.log(`✓ ${KIT.length} arquivos do kit + ponte + ${EXEMPLOS.length} exemplos em src/lib/procedimentos (${retirados} dados pessoais retirados)`);
