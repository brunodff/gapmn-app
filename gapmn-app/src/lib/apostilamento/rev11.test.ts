// Revisão 11 da SCON (01/12/2026), aba Reajustes: período do INCC (mês seguinte ao orçamento até o aniversário) e
// seção 4 com os itens do contrato inicial (colunas mensal/anual). As respostas esperadas vêm do próprio kit da SCON
// (fixtures/rev11_kit.json, gerado no CPython com periodo_indice.py, itens_contrato_inicial.py e reajuste_vinculo.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { periodoDoReajuste, regraPeriodo } from "./indice.ts";
import { montarItens, classificarColunas, itensDasTabelas } from "./itensIniciais.ts";
import { lerColados, paraMotor } from "./cadastro.ts";
import { statusContrato } from "./painel.ts";
import { rotulo } from "./indiceFgv.ts";
import type { DadosReajuste } from "./tipos.ts";

const kit = JSON.parse(readFileSync(new URL("./fixtures/rev11_kit.json", import.meta.url), "utf8")) as {
  periodos: { indice: string; base: string; k: number; inicio: string; fim: string; efeitos: string; regra: string; linha_fgv: string | null }[];
  tabelas: { nome: string; cabecalho: string[]; linhas: string[][]; valor_inicial: number | null; meses: number; colunas: Record<string, number>;
    itens: unknown[]; info: Record<string, unknown>; avisos: string[] }[];
  devidos: { indice: string; base: string; k: number; periodo: string; efeitos: string; publicacao: string }[];
};

test("período de cada reajuste como o periodo_indice.py (INCC: mês seguinte ao orçamento até o aniversário)", () => {
  for (const p of kit.periodos) {
    const r = periodoDoReajuste(p.base, p.k, p.indice);
    const caso = `${p.indice} ${p.base} ${p.k}º`;
    assert.equal(r.inicio, p.inicio, caso);
    assert.equal(r.fim, p.fim, caso);
    assert.equal(r.efeitos, p.efeitos, caso);
    assert.equal(regraPeriodo(p.indice), p.regra, caso);
    if (p.linha_fgv) assert.equal(rotulo(r.fim), p.linha_fgv, caso);
  }
  // o caso relatado: orçamento 12/2023, linha dez/24 (6,34%), não nov/24 (6,08%)
  // efeitos (atualização de 02/12/2026): dia 1º do mês seguinte ao fim do período – INCC 01/01/2025 (antes 01/12/2024)
  assert.deepEqual(periodoDoReajuste("12/2023", 1, "INCC-M"), { inicio: "01/2024", fim: "12/2024", aniversario: "12/2024", efeitos: "01/01/2025" });
  assert.deepEqual(periodoDoReajuste("12/2023", 2, "INCC-M").efeitos, "01/01/2026");
  assert.deepEqual(periodoDoReajuste("07/2024", 1), { inicio: "07/2024", fim: "06/2025", aniversario: "07/2025", efeitos: "01/07/2025" }, "sem índice = Calculadora");
});

test("tabela de itens do contrato inicial como o itens_contrato_inicial.py", () => {
  for (const t of kit.tabelas) {
    assert.deepEqual(classificarColunas(t.cabecalho), t.colunas, t.nome);
    const r = montarItens(t.cabecalho, t.linhas, t.valor_inicial, t.meses);
    // única diferença proposital: "20.000" sem vírgula é 20 mil (o kit lê 20; na tabela, 20.000 × 0,0001 = 2,00)
    const esperado = (t.itens as { qtd: number; qtd_inicial: number }[]).map((i) => (i.qtd === 20 && t.nome.startsWith("B") ? { ...i, qtd: 20000, qtd_inicial: 20000 } : i));
    assert.deepEqual(r.itens, esperado, t.nome);
    assert.deepEqual(r.info, t.info, t.nome);
    // os avisos do kit formatam números à americana (1,234.00); o site, à brasileira: compara o começo de cada um
    assert.deepEqual(r.avisos.map((a) => a.slice(0, 18)), t.avisos.map((a) => a.slice(0, 18)), t.nome);
  }
});

test("PDF: acha a tabela de itens entre as tabelas do pdfplumber e junta a continuação da página seguinte", () => {
  const a = kit.tabelas[0];
  const r = itensDasTabelas([[["Cláusula", "Texto"], ["1", "x"]], [a.cabecalho, a.linhas[0]], [a.linhas[1], a.linhas[2]]], a.valor_inicial, 12)!;
  assert.deepEqual(r.itens, a.itens);
  assert.equal(itensDasTabelas([[["Cláusula", "Texto"], ["1", "x"]]], null), null);
});

test("Colar da planilha: com cabeçalho (como o PDF), 6 colunas (com mensal) e 5 colunas (valor único)", () => {
  const b = kit.tabelas[1];
  const comCab = lerColados([b.cabecalho, ...b.linhas].map((l) => l.join("\t")).join("\n"));
  assert.equal(comCab.tem_mensal, false);
  assert.deepEqual(comCab.itens.map((i) => [i.item, i.valor_unit, i.valor_base]), [[1, null, 2023375], [2, null, 2]]);
  const seis = lerColados("1\tPosto\t5762\t2\t10.000,00\t240.000,00\n2\tMaterial\t\t1\t1.500,00\t18.000,00");
  assert.equal(seis.tem_mensal, true);
  assert.deepEqual(seis.itens.map((i) => [i.valor_unit, i.valor_base]), [[10000, 240000], [1500, 18000]]);
  const cinco = lerColados("1\tPassagem\t\t2.023.375\t2.023.375,00\n2\tTaxa\t\t20.000\t2,00");
  assert.equal(cinco.tem_mensal, false);
  assert.deepEqual(cinco.itens.map((i) => [i.qtd, i.valor_unit, i.valor_base]), [[2023375, null, 2023375], [20000, null, 2]]);
});

test("painel: devidos e divulgação do índice como o reajuste_vinculo.py (INCC-M no fim do mês, INCC-DI no dia 10 do seguinte)", () => {
  for (const ind of ["INCC-M", "INCC-DI", "IPCA"]) {
    const ds = kit.devidos.filter((d) => d.indice === ind);
    const base = ds[0].base;
    const st = statusContrato({ contrato: "X", data_base: base, indice: ind }, { a: 2026, m: 12, d: 1 });
    assert.deepEqual(st.reajustes_devidos.map((r) => [r.n, r.periodo, r.efeitos]), ds.map((d) => [d.k, d.periodo, d.efeitos]), ind);
    for (const d of ds) {
      const [a, m, dia] = d.publicacao.split("-").map(Number);
      const no = statusContrato({ contrato: "X", data_base: base, indice: ind }, { a, m, d: dia }).reajustes_devidos.find((r) => r.n === d.k);
      const antes = statusContrato({ contrato: "X", data_base: base, indice: ind }, { a, m, d: dia - 1 }).reajustes_devidos.find((r) => r.n === d.k);
      if (no) assert.equal(no.indice_divulgado, true, `${ind} ${d.k}º publicado em ${d.publicacao}`);
      if (antes) assert.equal(antes.indice_divulgado, false, `${ind} ${d.k}º antes de ${d.publicacao}`);
    }
  }
});

test("motor: INCC pedido agora vai com o período novo; já aplicado fica como foi assinado; valor único sem coluna de unitário", () => {
  const d = {
    contrato: "021/EXEMPLO/2024", data_base: "12/2023", indice: { nome: "INCC-M", clausula: "" }, base: "ANUAL", mostrar_unitario: true, tem_mensal: false,
    reajustes: [{ n: 1, indice_pct: 6.34, novo: false, documento: "1º Termo de Apostilamento", periodo_regra: "FGV_MESMO_MES" }, { n: 2, indice_pct: 6.1, novo: true, periodo_regra: "FGV_MESMO_MES" }],
    itens: [{ item: 1, descricao: "Preventiva", qtd: 12, valor_unit: 34850, valor_base: 418200 }, { item: 2, descricao: "Corretiva", qtd: 1, valor_unit: null, valor_base: 278800 }], historico_valores: [], alteracoes_quantitativas: [], observacoes_extras: [], empresa: { nome: "", cnpj: "", endereco: "", representante: "" },
    orcamento: { gestao_unidade: "", fonte: "", programa_trabalho: "", plano_interno: "", natureza_despesa: "", exercicio: 2026 }, itens_total_inicial: 697000,
    vigencia_inicio: "", vigencia_fim: "03/02/2030",
  } as unknown as DadosReajuste;
  const m = paraMotor(d) as DadosReajuste & Record<string, unknown>;
  assert.deepEqual(m.reajustes, [{ n: 1, indice_pct: 6.34, novo: false, documento: "1º Termo de Apostilamento" }, { n: 2, indice_pct: 6.1, novo: true, inicio: "01/2025", fim: "12/2025" }]);
  assert.equal(m.mostrar_unitario, false);
  assert.deepEqual(m.itens.map((i) => "valor_unit" in i), [true, false], "item de valor único vai sem valor_unit (o motor quebrava com null)");
  assert.equal("tem_mensal" in m, false);
  assert.equal("vigencia_inicio" in m, false, "vigência vazia não vai ao motor");
  assert.equal(m.vigencia_fim, "03/02/2030");
  const ipca = paraMotor({ ...d, indice: { nome: "IPCA", clausula: "" } } as DadosReajuste);
  assert.deepEqual(ipca.reajustes[1], { n: 2, indice_pct: 6.1, novo: true }, "IPCA: o motor calcula o período, como antes");
});
