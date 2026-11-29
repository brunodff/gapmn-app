// Testes do Gerar Contrato (o que o site faz em volta do kit da SCON). Dados fictícios: o repositório é público.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  atualizarItem, camposAmarelosUnidade, cnpjValido, dotacaoDaNota, errosFormulario, extrairJson, formularioParaIA, formularioVazio,
  juntarContrato, lerItens, limparPaginas, mascaraCnpj, mascaraPag, nomeArquivo, numeroCompleto, ordenarUnidades, pendenciasAmarelas, unidadeParaKit,
  type FormularioContrato,
} from "./montar.ts";
import { normalizarUnidade, type UnidadeApoiada } from "../../apostilamento/unidades.ts";
import { PROMPT_MOTOR, CATALOGO_ND } from "../../../../supabase/functions/gerar-contrato/kit.ts";

const unidade = (sigla: string, extra: Partial<UnidadeApoiada> = {}): UnidadeApoiada => normalizarUnidade({ sigla, ...extra });
const OM = unidade("UNIDADE TESTE", {
  nome: "Unidade de Teste da Aeronáutica", ug: "999001", artigo: "da", sufixo_numero_contrato: "GAPMN-TESTE",
  ordenador: { nome: "FULANA DE TAL", posto: "Cel Int", feminino: true, portaria: "PORTARIA Nº 1/GC1, de 1º de janeiro de 2026", publicacao: "BCA nº 1, de 2 de janeiro de 2026", matricula: "0000000", om_sigla: "UNIDADE TESTE" },
  aci: { nome: "BELTRANO", posto: "Maj Int", funcao: "" },
  ug_apoio: { nome: "", sigla: "UNIDADE TESTE", endereco: "Rua Fictícia, 1, CEP 69000-000", cnpj: "11.222.333/0001-81" },
});
const FORM: FormularioContrato = { ...formularioVazio(2026), numero: "013", sufixo: "GAPMN-TESTE", unidade_sigla: "UNIDADE TESTE", empresa: "EMPRESA EXEMPLO LTDA", cnpj: "11222333000181", itens_ganhos: "1" };

test("CNPJ: dígito verificador e máscara", () => {
  assert.equal(cnpjValido("11.222.333/0001-81"), true);
  assert.equal(cnpjValido("11.222.333/0001-82"), false);
  assert.equal(cnpjValido("00000000000000"), false);
  assert.equal(mascaraCnpj("11222333000181"), "11.222.333/0001-81");
  assert.equal(mascaraCnpj("1122"), "11.22");
});

test("PAG desmembrado com máscara 00000.000000/0000-00", () => {
  assert.equal(mascaraPag("67615000000202600"), "67615.000000/2026-00");
  assert.equal(mascaraPag("67615.0000"), "67615.0000");
});

test("itens ganhos: 1, 3, 5-7 (e variações)", () => {
  assert.deepEqual(lerItens("1, 3, 5-7").itens, ["1", "3", "5", "6", "7"]);
  assert.deepEqual(lerItens("2 e 4; 10 a 12").itens, ["2", "4", "10", "11", "12"]);
  assert.deepEqual(lerItens("5 - 6").itens, ["5", "6"]);
  assert.match(lerItens("1, lote A").erro ?? "", /não entendi/);
  assert.match(lerItens("").erro ?? "", /informe/);
});

test("nº do contrato com sufixo e ano; XXX fica em amarelo; nome do arquivo", () => {
  assert.equal(numeroCompleto(FORM), "013/GAPMN-TESTE/2026");
  assert.equal(numeroCompleto({ ...FORM, numero: "xxx" }), "[[XXX]]/GAPMN-TESTE/2026");
  assert.equal(numeroCompleto({ ...FORM, numero: " " }), "");
  assert.equal(nomeArquivo("013/GAPMN-DACTAIV/2026", "TIM S A"), "CT_013-GAPMN-DACTAIV-2026_TIM S A.docx");
  assert.equal(nomeArquivo("[[XXX]]/GAPMN/2026", "A/B: C"), "CT_XXX-GAPMN-2026_A-B- C.docx");
  assert.equal(nomeArquivo("", "X"), "CT_XXX_X.docx");
});

test("formulário: o que impede ler os documentos", () => {
  const docs = { tr: 1, minuta: 1, homologacao: 1, proposta: 1 };
  assert.deepEqual(errosFormulario(FORM, docs), []);
  const e = errosFormulario({ ...FORM, cnpj: "123", pag_tipo: "PAG desmembrado", pag_desmembrado: "1" }, { tr: 1 });
  assert.ok(e.some((x) => /CNPJ/.test(x)));
  assert.ok(e.some((x) => /desmembrado/.test(x)));
  assert.ok(e.some((x) => /Minuta/.test(x)) && e.some((x) => /Proposta/.test(x)));
  assert.equal(formularioParaIA({ ...FORM, pag_tipo: "PAG desmembrado", pag_desmembrado: "67615.000000/2026-00" }).pag_desmembrado, "67615.000000/2026-00");
  assert.equal(formularioParaIA(FORM).pag_desmembrado, null);
});

test("unidade do cadastro no formato do kit; campos que sairiam em amarelo", () => {
  const k = unidadeParaKit(OM);
  assert.equal(k.nome, "UNIDADE DE TESTE DA AERONÁUTICA");
  assert.equal(k.endereco, "Rua Fictícia, 1, CEP 69000-000");
  assert.equal(k.cnpj, "11.222.333/0001-81");
  assert.equal(k.ordenador.ato_nomeacao, "PORTARIA Nº 1/GC1, de 1º de janeiro de 2026");
  assert.equal(k.aci.funcao_assinatura, "Agente de Controle Interno da UNIDADE TESTE");
  assert.equal(k.sufixo_numero_contrato, "GAPMN-TESTE");
  assert.deepEqual(camposAmarelosUnidade(OM), []);
  const nova = unidade("BAMN", { nome: "BASE AÉREA DE MANAUS", artigo: "da", rascunho: true });
  assert.equal(camposAmarelosUnidade(nova).length, 7);
  assert.equal(unidadeParaKit(nova).conferir, true);
});

test("botões das unidades na ordem da SCON, as novas no fim", () => {
  const us = ["ZETA", "COMAR", "BAMN", "CINDACTAIV", "GAP-MN", "HAMN", "PAMN", "ALFA"].map((s) => unidade(s));
  assert.deepEqual(ordenarUnidades(us).map((u) => u.sigla), ["GAP-MN", "CINDACTAIV", "PAMN", "HAMN", "BAMN", "COMAR", "ALFA", "ZETA"]);
});

test("limpeza dos PDFs: rodapés da AGU e do Compras.gov.br saem; o título da homologação fica", () => {
  const p = (n: number) => [
    "Câmara Nacional de Modelos de Licitações e Contratos da Consultoria-Geral da União",
    `UASG 120630 PREGÃO ELETRÔNICO 184/2026`, `Texto da página ${n}`, "OU", `Documento: Termo de Homologação - Página ${n}/4 - Hash MD5: abc${n}`, `${n} de 4`,
    `${n} de 4 20/11/2026, 10:30 Termo de Homologação`,
  ].join("\n");
  const t = limparPaginas([p(1), p(2), p(3), p(4)]);
  assert.equal((t.match(/PREGÃO ELETRÔNICO 184\/2026/g) ?? []).length, 1);
  assert.equal((t.match(/^OU$/gm) ?? []).length, 4);
  assert.match(t, /Texto da página 1[\s\S]*Texto da página 4/);
  assert.doesNotMatch(t, /Câmara Nacional|Hash MD5|\b2 de 4\b|10:30/);
});

test("resposta da IA: JSON com cercas e texto em volta; erros que pedem a 2ª tentativa", () => {
  assert.deepEqual(Object.keys(extrairJson('Segue:\n```json\n{"contratada":{},"itens":[],"blocos":[{"tipo":"item","texto":"1.1."}]}\n```')), ["contratada", "itens", "blocos"]);
  assert.throws(() => extrairJson("sem json"), /não tem um objeto JSON/);
  assert.throws(() => extrairJson('{"contratada":{},"itens":[],"blocos":[{"tipo":'), /não tem um objeto JSON|JSON inválido/);
  assert.throws(() => extrairJson('{"itens":[],"blocos":[]}'), /faltam os campos: contratada/);
});

const IA = {
  pag_tr: "67615.000001/2026-11", licitacao: "Pregão Eletrônico nº 184/2026",
  contratada: { razao_social: "Outro nome lido", cnpj: "00.000.000/0000-00", endereco: "Rua da Empresa, 10", representante: { tratamento: "Sr.", nome: "[[FULANO]]" } },
  itens: [{ item: "1", quantidade: 10, meses: 12, valor_unitario: "R$ 1.000,00", valor_mensal: 10000, valor_total: 120000 }],
  valor_total: 120000,
  blocos: [
    { tipo: "clausula", texto: "1. CLÁUSULA PRIMEIRA – OBJETO" },
    { tipo: "tabela", colunas: ["ITEM", "ESPECIFICAÇÃO", "CATSER", "UNIDADE DE MEDIDA", "QTD", "MESES", "VALOR UNITÁRIO", "VALOR MENSAL", "VALOR TOTAL"],
      linhas: [["1", "Serviço", "1", "Mês", "10", "12", "R$ 1.000,00", "R$ 10.000,00", "**R$ 120.000,00**"]] },
    { tipo: "reajuste", num: 7, remissao: "item 8", data_orcamento: "01/04/2026", indice: "IPCA" },
    { tipo: "dotacao", introducao: "15.1. …", natureza_despesa: "339039", origem: "tr" },
  ],
  relatorio: { valor_homologado: "120000", extraidos: { garantia_percentual: 5 }, pendencias: [{ onde: "Cláusula 2", o_que: "data de início" }] },
  nota_empenho: { numero: null, valor: "" },
};

test("junção: nº, PAG desmembrado, unidade, razão social e CNPJ vêm do formulário", () => {
  const c = juntarContrato(IA, { ...FORM, pag_tipo: "PAG desmembrado", pag_desmembrado: "67615.000000/2026-00" }, OM);
  assert.equal(c.numero, "013/GAPMN-TESTE/2026");
  assert.equal(c.pag_tr, "67615.000001/2026-11");
  assert.equal(c.pag_desmembrado, "67615.000000/2026-00");
  assert.equal(c.contratada.razao_social, "EMPRESA EXEMPLO LTDA");
  assert.equal(c.contratada.cnpj, "11.222.333/0001-81");
  assert.equal(c.contratada.endereco, "Rua da Empresa, 10");
  assert.equal(c.unidade.ordenador.nome, "FULANA DE TAL");
  assert.equal(c.itens[0].valor_unitario, 1000);
  assert.equal(c.relatorio?.valor_homologado, 120000);
  assert.equal(c.nota_empenho, null);
  assert.equal(c.local_data, "MANAUS, DATA CONFORME ASSINATURA DIGITAL.");
});

test("conferência: item mudado refaz mensal, total, soma e a tabela do objeto", () => {
  const c = atualizarItem(juntarContrato(IA, FORM, OM), 0, { quantidade: 20 });
  assert.equal(c.itens[0].valor_mensal, 20000);
  assert.equal(c.itens[0].valor_total, 240000);
  assert.equal(c.valor_total, 240000);
  const linha = c.blocos[1].linhas![0];
  assert.equal(linha[4], "20");
  assert.equal(linha[7], "R$ 20.000,00");
  assert.equal(linha[8], "**R$ 240.000,00**");
});

test("dotação pela nota de empenho e pendências em amarelo", () => {
  assert.deepEqual(dotacaoDaNota({ numero: "2026NE000001", ug_emitente: "999001", gestao: "00001", natureza_despesa: "33.90.40", subelemento: "14", fonte: "1000", ptres: "123456", plano_interno: "PI0001" }),
    { gestao_unidade: "00001/999001", fonte: "1000", programa_trabalho: "123456", natureza_despesa: "339040", subelemento: "14", plano_interno: "PI0001", nota_empenho: "2026NE000001", origem: "nota_empenho" });
  const c = juntarContrato(IA, { ...FORM, numero: "XXX" }, unidade("BAMN", { nome: "BASE AÉREA DE MANAUS", artigo: "da" }));
  const p = pendenciasAmarelas(c).map((x) => x.o_que);
  assert.ok(p.includes("data de início"));
  assert.ok(p.includes("nº do contrato"));
  assert.ok(p.includes("endereço da unidade") && p.includes("matrícula do Ordenador"));
  assert.ok(p.some((x) => /dotação em amarelo/.test(x)));
});

test("o prompt da função do servidor é o do kit (a partir do ---) com o catálogo", () => {
  const md = fs.readFileSync(new URL("./kit/prompt_motor.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.equal(PROMPT_MOTOR, md.slice(md.search(/^---\s*$/m)).replace(/^---\s*\n/, "").trim());
  assert.equal(CATALOGO_ND, fs.readFileSync(new URL("./kit/catalogo_natureza_despesa.json", import.meta.url), "utf8").replace(/\r\n/g, "\n").trim());
  assert.doesNotMatch(PROMPT_MOTOR, /Para o desenvolvedor/);
});
