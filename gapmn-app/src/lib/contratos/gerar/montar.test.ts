// Testes do Gerar Contrato (rev4, sem IA): o que o site faz em volta do kit da SCON. Dados fictícios: o repositório é público.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  aplicarEditados, camposAmarelosUnidade, camposEditados, cnpjValido, errosFormulario, formularioParaKit, formularioVazio, lerItens, mascaraCnpj, mascaraPag,
  numeroCompleto, ordenarUnidades, recalcularItem, totaisDosItens, unidadeParaKit, valorGarantia,
  type Campos, type FormularioContrato,
} from "./montar.ts";
import { normalizarUnidade, type UnidadeApoiada } from "../../apostilamento/unidades.ts";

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

test("nº do contrato como o kit: sufixo e ano; vazio ou XXX em amarelo", () => {
  assert.equal(numeroCompleto(FORM), "013/GAPMN-TESTE/2026");
  assert.equal(numeroCompleto({ ...FORM, numero: "xxx" }), "[[XXX]]/GAPMN-TESTE/2026");
  assert.equal(numeroCompleto({ ...FORM, numero: " " }), "[[XXX]]/GAPMN-TESTE/2026");
  assert.equal(numeroCompleto({ ...FORM, sufixo: "" }, "GAPMN-OUTRA"), "013/GAPMN-OUTRA/2026");
  assert.equal(numeroCompleto({ ...FORM, numero: "013/GAPMN/2025" }), "013/GAPMN/2025");
});

test("formulário: o que impede ler e o formato do kit", () => {
  const docs = { tr: 1, minuta: 1, homologacao: 1, proposta: 1 };
  assert.deepEqual(errosFormulario(FORM, docs), []);
  const e = errosFormulario({ ...FORM, cnpj: "123", pag_tipo: "PAG desmembrado", pag_desmembrado: "1" }, { tr: 1 });
  assert.ok(e.some((x) => /CNPJ/.test(x)));
  assert.ok(e.some((x) => /desmembrado/.test(x)));
  assert.ok(e.some((x) => /Minuta/.test(x)) && e.some((x) => /Proposta/.test(x)));
  assert.deepEqual(formularioParaKit({ ...FORM, pag_tipo: "PAG desmembrado", pag_desmembrado: "67615.000000/2026-00" }), {
    numero: "013", sufixo: "GAPMN-TESTE", ano: "2026", pag_tipo: "PAG desmembrado", pag_desmembrado: "67615.000000/2026-00",
    unidade_sigla: "UNIDADE TESTE", empresa: "EMPRESA EXEMPLO LTDA", cnpj: "11.222.333/0001-81", itens_ganhos: "1",
  });
  assert.equal(formularioParaKit(FORM).pag_desmembrado, null);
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

const LIDOS: Campos = {
  licitacao: "Pregão Eletrônico nº 184/2026", pag_tr: "67615.000001/2026-11", natureza: "continuo",
  itens: [{ item: "1", quantidade: 10, meses: 12, valor_unitario: 1000, valor_mensal: 10000, valor_total: 120000 }],
  valor_total: 120000, valor_mensal: 10000, meses: 12, garantia_exigida: true, garantia_percentual: 5,
  dotacao: { origem: "tr", gestao_unidade: "00001/999001", fonte: "1000", programa_trabalho: null, natureza_despesa: "339039", plano_interno: "PI0001", nota_empenho: null },
  representante_tratamento: null, representante_instrumento: null, valor_homologado: 120000, adjudicatario_confere: true,
};

test("conferência: só as chaves mudadas vão para o etapa_gerar (as de só leitura nunca)", () => {
  assert.deepEqual(camposEditados(LIDOS, { ...LIDOS }), {});
  const atuais: Campos = { ...LIDOS, representante_tratamento: "Sra.", representante_cpf: "000", dotacao: { ...LIDOS.dotacao, programa_trabalho: "123456" }, valor_homologado: 1 };
  assert.deepEqual(camposEditados(LIDOS, atuais), { representante_tratamento: "Sra.", dotacao: { programa_trabalho: "123456" } });
});

test("dotação campo a campo: só o digitado e o confirmado saem sem amarelo; confirmar vazio não conta", () => {
  const atuais: Campos = { ...LIDOS, dotacao: { ...LIDOS.dotacao, nota_empenho: "2026NE000001" } };
  assert.deepEqual(camposEditados(LIDOS, atuais, ["fonte", "programa_trabalho"]), { dotacao: { nota_empenho: "2026NE000001", fonte: "1000" } });
  assert.deepEqual(camposEditados(LIDOS, LIDOS, ["plano_interno"]), { dotacao: { plano_interno: "PI0001" } });
  // rascunho reaberto: a dotação parcial completa a lida, sem perder os outros campos
  const reaberto = aplicarEditados(LIDOS, { representante_tratamento: "Sra.", dotacao: { programa_trabalho: "123456" } });
  assert.equal(reaberto.representante_tratamento, "Sra.");
  assert.deepEqual(reaberto.dotacao, { ...LIDOS.dotacao, programa_trabalho: "123456" });
  assert.deepEqual(aplicarEditados(LIDOS, null), LIDOS);
});

test("item mudado refaz mensal e total; totais como o kit", () => {
  const it = recalcularItem({ ...LIDOS.itens![0], quantidade: 20 });
  assert.equal(it.valor_mensal, 20000);
  assert.equal(it.valor_total, 240000);
  assert.deepEqual(totaisDosItens([it]), { valor_total: 240000, meses: 12, valor_mensal: 20000 });
  assert.deepEqual(totaisDosItens([it, { item: "2", quantidade: 1, meses: 6, valor_unitario: 10, valor_mensal: 10, valor_total: 60 }]), { valor_total: 240060, meses: null, valor_mensal: null });
  assert.equal(recalcularItem({ item: "3", quantidade: 5, valor_unitario: 2.5 }).valor_total, 12.5);
});

test("garantia: percentual × valor total", () => {
  assert.equal(valorGarantia(LIDOS), 6000);
  assert.equal(valorGarantia({ ...LIDOS, garantia_exigida: false }), null);
  assert.equal(valorGarantia({ valor_total: 299970, garantia_exigida: true, garantia_percentual: 5 }), 14998.5);
});

test("kit sem IA: servico.py e motor/ presentes, nada de prompt nem de chave de API", () => {
  const kit = new URL("./kit/", import.meta.url);
  for (const f of ["servico.py", "gerar_contrato.py", "validar_contrato.py", "motor/montar.py", "motor/tr.py", "motor/representante.py", "catalogo_natureza_despesa.json"]) assert.ok(fs.existsSync(new URL(f, kit)), f);
  assert.ok(!fs.existsSync(new URL("testes_motor.py", kit)), "os testes do kit têm nomes e CPF: ficam fora do repositório");
  assert.ok(!fs.existsSync(new URL("prompt_motor.md", kit)));
  assert.ok(!fs.existsSync(new URL("unidades_apoiadas_inicial.json", kit)), "a carga com nomes não entra no repositório");
  const worker = fs.readFileSync(new URL("./contrato.worker.ts", import.meta.url), "utf8");
  assert.doesNotMatch(worker, /anthropic|gerar-contrato/i);
});
