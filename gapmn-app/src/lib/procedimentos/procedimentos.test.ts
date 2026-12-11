// Encerramento, Rescisão e Conta Vinculada (pacote da SCON de 10/12/2026): o formulário de cada aba cobre todos os
// campos dos exemplos do kit (o mesmo dados.json), e o preenchimento pelo cadastro do contrato.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { caminhosDoEsquema, gravar, ler } from "./esquemas.ts";
import { dadosIniciais } from "./prefill.ts";

const ex = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8")) as Record<string, unknown>;
const EXEMPLOS = {
  encerramento: ["exemplo_encerramento.json", "exemplo_encerramento_demo.json", "exemplo_encerramento_demo_comprovado.json"],
  rescisao: ["exemplo_unilateral.json", "exemplo_unilateral_demo.json", "exemplo_amigavel.json", "exemplo_sem_credito.json"],
  conta_vinculada: ["exemplo_cv_direta.json", "exemplo_cv_reembolso.json", "exemplo_cv_salario.json"],
} as const;
/** o que o formulário não edita de propósito: marcações da Lista (tela própria) e nomes das pessoas que assinam (só cargos) */
const FORA = [/^lista\./, /^nao_anexados\./, /^om_signataria\.ordenador\.nome$/, /^contratada\.representante\.cpf$/];

function folhas(v: unknown, pre = "", out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) {
    if (v.length && v.every((x) => x && typeof x === "object" && !Array.isArray(x))) for (const it of v) folhas(it, `${pre}[]`, out);
    else out.add(pre); // lista de textos ou par de datas
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) if (!k.startsWith("_")) folhas(x, pre ? `${pre}.${k}` : k, out);
  } else out.add(pre);
  return out;
}

for (const [aba, arqs] of Object.entries(EXEMPLOS)) {
  test(`${aba}: o formulário cobre todos os campos dos exemplos do kit`, () => {
    const esquema = caminhosDoEsquema(aba as keyof typeof EXEMPLOS);
    const faltam = new Set<string>();
    for (const a of arqs) for (const f of folhas(ex(a))) if (!esquema.has(f) && !FORA.some((r) => r.test(f))) faltam.add(f);
    assert.deepEqual([...faltam].sort(), []);
  });
}

test("ler e gravar no caminho, sem mexer no original", () => {
  const d = { a: { b: 1 }, l: [1] };
  const n = gravar(d, "a.c.d", "x");
  assert.equal(ler(n, "a.c.d"), "x");
  assert.equal(ler(n, "a.b"), 1);
  assert.equal(ler(d, "a.c"), undefined);
  assert.notEqual(n.a, d.a);
});

test("dados iniciais pelo cadastro: contrato, vigência, contratada, OM e valores", () => {
  const d = dadosIniciais("encerramento", {
    contrato: { numero_contrato: "SERVICO 015/EXEMPLO/2024", pag_nup: "67000.000001/2024-00", fornecedor: "EMPRESA FICTICIA LTDA", cnpj: "00000000000100",
      descricao: "Manutenção", data_inicio: "2024-12-01", data_final: "2026-11-30", vl_contratual: 120000, garantia_exigida: true, garantia_percentual: 5 },
    cadastro: { dados: { contrato: "015/EXEMPLO/2024", objeto_completo: "manutenção de ar-condicionado", empresa: { nome: "EMPRESA FICTICIA LTDA", cnpj: "00.000.000/0001-00", representante: "FULANO FICTICIO" },
      historico_valores: [{ documento: "Contrato inicial", valor: 120000 }] }, dedicacao_exclusiva: false },
    unidade: { sigla: "GAP-MN", nome: "Grupamento de Apoio de Manaus", ug: "120630", artigo: "do", cidade: "Manaus", ordenador: { posto: "Cel Int" } },
    usuario: { nome: "Ten Fictício", email: "ficticio@exemplo" },
  });
  assert.equal(ler(d, "contrato"), "015/EXEMPLO/2024");
  assert.equal(ler(d, "pag"), "67000.000001/2024-00");
  assert.equal(ler(d, "vigencia.inicio"), "01/12/2024");
  assert.equal(ler(d, "vigencia.fim"), "30/11/2026");
  assert.equal(ler(d, "contratada.razao_social"), "EMPRESA FICTICIA LTDA");
  assert.equal(ler(d, "contratada.cnpj"), "00.000.000/0001-00");
  assert.equal(ler(d, "om_signataria.sigla"), "GAP-MN");
  assert.equal(ler(d, "om_signataria.ug"), "120630");
  assert.equal(ler(d, "valores.inicial"), 120000);
  assert.equal(ler(d, "garantia.exige"), true);
  assert.equal(ler(d, "natureza"), "servico_continuo_sem_demo");
  assert.equal(ler(d, "encerramento.data"), "30/11/2026");
  assert.equal(ler(d, "contato_scon.email"), "ficticio@exemplo");
  assert.equal(ler(d, "relatorio_final.signatario"), "Ten Fictício");
  const r = dadosIniciais("rescisao", { contrato: { numero_contrato: "X", data_final: "2027-01-31" }, cadastro: { dados: null, dedicacao_exclusiva: true }, unidade: null, usuario: null });
  assert.equal(ler(r, "rescisao.modalidade"), "unilateral");
  assert.equal(ler(r, "natureza"), "servico_continuo_demo");
  assert.equal(ler(r, "rescisao.minuta"), true);
  const cv = dadosIniciais("conta_vinculada", { contrato: { numero_contrato: "Y" }, cadastro: { dados: null, dedicacao_exclusiva: true }, unidade: null, usuario: null });
  assert.equal(ler(cv, "condicoes.conta_vinculada"), true);
  assert.deepEqual(ler(cv, "empregados"), []);
});

test("rev4: fluxo fiscal → SCON (quem faz o quê) e checklist de sistemas", async () => {
  const { acoes, sistemasCompletos, SISTEMAS } = await import("./fluxo.ts");
  const fiscal = acoes("gerado", false);
  assert.equal(fiscal.enviar, true);
  assert.equal(fiscal.devolver || fiscal.conferir || fiscal.concluir, false);
  assert.equal(acoes("enviado_scon", false).enviar, false);
  assert.equal(acoes("devolvido", false).enviar, true, "devolvido: o fiscal corrige e envia de novo");
  const scon = acoes("enviado_scon", true);
  assert.equal(scon.conferir && scon.devolver, true);
  assert.equal(acoes("conferido", true).sistemas, true);
  assert.equal(SISTEMAS.encerramento.length, 4);
  assert.equal(SISTEMAS.rescisao.length, 5);
  assert.equal(SISTEMAS.conta_vinculada.length, 0);
  const tudo = Object.fromEntries(SISTEMAS.encerramento.map(([k]) => [k, { em: "x", por: null }]));
  assert.equal(sistemasCompletos("encerramento", { sistemas: tudo }), true);
  assert.equal(sistemasCompletos("encerramento", { sistemas: { saldo_siloms: { em: "x", por: null } } }), false);
  assert.equal(sistemasCompletos("conta_vinculada", {}), true);
});
