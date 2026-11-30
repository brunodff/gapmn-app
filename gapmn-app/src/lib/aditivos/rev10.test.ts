// Revisão 10 da SCON (30/11/2026): reajuste/repactuação pela cláusula do contrato (sem parecer, sem CJU), repactuação,
// reajuste do aditivo puxado do cadastro dos Reajustes e filtros da tela inicial. As respostas esperadas vêm do próprio
// kit da SCON (fixtures/rev10_kit.json, gerado no CPython com os scripts do pacote rev10).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analisarPareceres, itensDaLista, objetoDaFicha, valorNovo, alertasDoAditivo, temDemo } from "./regras.ts";
import { classificar, contagem, diasParaVencer, type ContratoFiltro } from "./filtros.ts";
import { cadastroParaVinculo, dataReferencia, reajusteMudou } from "./vinculo.ts";
import type { DadosAditivo, EstadoAditivo } from "./tipos.ts";
import type { DadosReajuste } from "../apostilamento/tipos.ts";

const kit = JSON.parse(readFileSync(new URL("./fixtures/rev10_kit.json", import.meta.url), "utf8")) as {
  cenarios: { nome: string; dados: DadosAditivo; por_clausula: string[]; cobertas: string[]; descobertas: string[]; vai_para_cju: boolean; pareceres: string[] }[];
  exemplos: { nome: string; dados: DadosAditivo; itens: string[]; valor_novo: number; objeto: string; por_clausula: string[]; cobertas: string[]; vai_para_cju: boolean }[];
  filtros: { contrato: ContratoFiltro; filtros: string[] }[];
};
const HOJE = "2026-11-30";

for (const c of kit.cenarios) {
  test(`pareceres e CJU como o kit: cenário ${c.nome}`, () => {
    const an = analisarPareceres(c.dados, HOJE);
    assert.deepEqual(an.por_clausula, c.por_clausula);
    assert.deepEqual(an.cobertas, c.cobertas);
    assert.deepEqual(an.descobertas, c.descobertas);
    assert.equal(an.vai_para_cju, c.vai_para_cju);
    assert.deepEqual(an.pareceres.map((p) => p.numero), c.pareceres);
  });
}

for (const ex of kit.exemplos) {
  test(`Lista, valor novo e Ficha como o kit: ${ex.nome}`, () => {
    const d = { pareceres_referenciais: [], nao_anexados: {}, riscos: [], ...ex.dados } as DadosAditivo;
    assert.deepEqual(itensDaLista(d, HOJE).map((i) => i.chave), ex.itens);
    assert.equal(valorNovo(d), ex.valor_novo);
    assert.equal(objetoDaFicha(d), ex.objeto);
    const an = analisarPareceres(d, HOJE);
    assert.deepEqual(an.por_clausula, ex.por_clausula);
    assert.deepEqual(an.cobertas, ex.cobertas);
    assert.equal(an.vai_para_cju, ex.vai_para_cju);
  });
}

test("repactuação: 3 itens novos na Lista logo depois da pesquisa/memória e o artigo da lei", () => {
  const ex = kit.exemplos.find((e) => e.nome === "repactuacao/lei14133")!;
  const itens = itensDaLista({ pareceres_referenciais: [], nao_anexados: {}, riscos: [], ...ex.dados } as DadosAditivo, HOJE);
  const i = itens.findIndex((x) => x.chave === "repac_pedido");
  assert.equal(itens[i - 1].chave, "pesquisa_precos");
  assert.deepEqual(itens.slice(i, i + 3).map((x) => x.chave), ["repac_pedido", "repac_instrumento", "repac_analise"]);
  assert.match(itens[i].texto, /art\. 135, § 6º, da Lei nº 14\.133\/2021/);
  const ex8666 = kit.exemplos.find((e) => e.nome === "repactuacao/lei8666")!;
  const it8666 = itensDaLista({ pareceres_referenciais: [], nao_anexados: {}, riscos: [], ...ex8666.dados } as DadosAditivo, HOJE);
  assert.match(it8666.find((x) => x.chave === "repac_pedido")!.texto, /art\. 57 da IN SEGES\/MPDG nº 5\/2017/);
});

test("alertas da repactuação (seção 9.2) e do aditivo só de reajuste", () => {
  const ex = kit.exemplos.find((e) => e.nome === "repactuacao/lei14133")!;
  const base = { pareceres_referenciais: [], nao_anexados: {}, riscos: [], ...ex.dados } as DadosAditivo;
  const e = { natureza: "servico_com_demo", lei: "14133", cnpj: "", objeto_contrato: "", tipo_risco: "demo" } as EstadoAditivo;
  const textos = (d: DadosAditivo) => alertasDoAditivo(d, e, HOJE, { sicaf: false, regularidade: false }).map((a) => a.texto);
  assert.ok(temDemo(base));
  assert.ok(textos(base).some((t) => /preclusa/.test(t)), "repactuação + prorrogação: pedido anterior à assinatura");
  const semDemo = { ...base, dedicacao_exclusiva: false, natureza_objeto: "serviço contínuo sem dedicação exclusiva de mão de obra" };
  assert.ok(textos(semDemo).some((t) => /não está como serviço contínuo COM dedicação exclusiva/.test(t)));
  const incompleta = { ...base, aditivo: { ...base.aditivo, repactuacao: { ...base.aditivo.repactuacao!, instrumento: null, pedido: "" } } };
  assert.ok(textos(incompleta).some((t) => /Repactuação sem acordo\/convenção coletiva e data do pedido/.test(t)));
  const soReajuste = { ...base, aditivo: { prorrogacao: null, reajuste: { indice: "IPCA", percentual: "4,5%", valor: 100 }, repactuacao: null, acrescimo: null, supressao: null }, dedicacao_exclusiva: false, natureza_objeto: null };
  assert.ok(textos(soReajuste).some((t) => /pode ser formalizado por apostila/.test(t)));
  assert.ok(!textos(soReajuste).some((t) => /CJU/.test(t)), "só reajuste não vai para a CJU");
});

test("filtros da tela inicial: a mesma classificação do kit nos 12 contratos de exemplo", () => {
  for (const f of kit.filtros) assert.deepEqual(Object.keys(classificar(f.contrato)).sort(), f.filtros, f.contrato.numero);
  assert.deepEqual(contagem(kit.filtros.map((f) => f.contrato)), { despesa: 9, receita: 1, credenciamento: 2, continuado_sem: 5, continuado_com: 2, manutencao_predial: 2 });
  const c043 = kit.filtros.find((f) => f.contrato.numero.startsWith("DESPESA 043"))!.contrato;
  assert.ok("continuado_sem" in classificar(c043) && !("continuado_com" in classificar(c043)), "sem DEMO confirmado vence a palavra do objeto");
  assert.match(classificar({ numero: "DESPESA 1/X/2026", objeto: "Serviços de limpeza e conservação predial" }).continuado_com ?? "", /automático/);
  assert.equal(diasParaVencer("2026-12-10", new Date(2026, 10, 30)), 10);
  assert.equal(diasParaVencer("29/11/2026", new Date(2026, 10, 30)), -1);
});

test("reajuste do aditivo: cadastro dos Reajustes no formato do kit e data de referência", () => {
  // o exemplo do pacote (cadastro_exemplo_2o_reajuste.json), no formato do cadastro do app; valores fictícios
  const dados = {
    contrato: "001/SIGLA/2024", data_base: "07/2024", base: "ANUAL", indice: { nome: "IPCA", clausula: "a CLÁUSULA SÉTIMA, item 7.2, do Contrato" },
    itens: [{ item: 1, descricao: "Serviço A", qtd: 1, valor_unit: 6000, valor_base: 72000 }, { item: 2, descricao: "Serviço B", qtd: 1, valor_unit: 4000, valor_base: 48000 }],
    historico_valores: [{ documento: "Contrato inicial", valor: 115000 }, { documento: "1º Termo de Apostilamento", valor: 120000 }],
    reajustes: [{ n: 1, indice_pct: null, novo: false, documento: "1º Termo de Apostilamento" }, { n: 2, indice_pct: 5.35117, novo: true, print: { caminho: "x/ipca.png", nome: "ipca_07-2025_06-2026.png", em: "2026-11-30" } }],
  } as unknown as DadosReajuste;
  const c = cadastroParaVinculo("DESPESA 001/SIGLA/2024", dados, 120000)!;
  assert.equal(c.data_orcamento, "07/2024");
  assert.equal(c.base, "anual");
  assert.equal(c.indice, "IPCA");
  assert.deepEqual(c.itens, [], "1º já aplicado sem percentual: sem valor atual por item, o kit calcula sobre o total");
  // valor_base = data do orçamento; o 1º reajuste (já aplicado) entra item a item com 2 casas, como no motor
  const comPct = { ...dados, itens: [{ item: 1, descricao: "Serviço A", qtd: 1, valor_unit: 5750, valor_base: 69000 }, { item: 2, descricao: "Serviço B", qtd: 1, valor_unit: 3833.33, valor_base: 46000 }],
    reajustes: [{ ...dados.reajustes[0], indice_pct: 4.347826 }, dados.reajustes[1]] } as DadosReajuste;
  assert.deepEqual(cadastroParaVinculo("X", comPct, 120000)!.itens.map((i) => i.valor_atual), [72000, 48000]);
  assert.deepEqual(c.reajustes, [
    { ordem: 1, situacao: "ja_aplicado", percentual: null, documento: "1º Termo de Apostilamento", print: null },
    { ordem: 2, situacao: "pedido", percentual: 5.35117, documento: null, print: "ipca_07-2025_06-2026.png" },
  ]);
  assert.equal(cadastroParaVinculo("X", { ...dados, data_base: "" }, null), null, "sem data do orçamento não há aniversários");
  const ad = (inicio: string | null) => ({ aditivo: { prorrogacao: inicio == null ? null : { modalidade: "com_valor", meses: 12, inicio }, reajuste: null, acrescimo: null, supressao: null } }) as unknown as DadosAditivo;
  assert.equal(dataReferencia(ad("29/10/2027"), new Date(2026, 10, 30)), "29/10/2027");
  assert.equal(dataReferencia(ad(null), new Date(2026, 10, 30)), "30/11/2026");
  assert.equal(reajusteMudou({ indice: "IPCA", percentual: "5,351170%", valor: 6421.4 }, { indice: "IPCA", percentual: "5,351170%", valor: 6421.4 }), false);
  assert.equal(reajusteMudou({ indice: "IPCA", percentual: "5,351170%", valor: 6421.4 }, { indice: "IPCA", percentual: "5,400000%", valor: 6480 }), true);
});
