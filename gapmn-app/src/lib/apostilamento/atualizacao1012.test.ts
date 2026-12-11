// Atualização da SCON de 10/12/2026 (versão 3): painel com meses de retroativo, item 2 da Lista e o nome do Agente
// de Controle Interno fora das pendências do cadastro. Mesmos casos do test_painel_meses_de_retroativo do pacote.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mesesAtraso, nivelAtraso, painel, statusContrato } from "./painel.ts";
import { ITENS_CHECKLIST } from "./checklist.ts";

const HOJE = { a: 2026, m: 12, d: 10 };

test("retroativo: CT 012 (INCC, orçamento 12/2023) = 24 meses desde 01/01/2025", () => {
  const l = statusContrato({ contrato: "012/GAPMN-DACTA/2026", data_base: "12/2023", indice: "INCC-M" }, HOJE);
  assert.equal(l.efeitos_desde, "01/01/2025");
  assert.equal(l.meses_atraso, 24);
  assert.equal(l.nivel_atraso, "ALTO");
  assert.equal(l.proximo_efeitos, "01/01/2027");
  assert.equal(l.proximo_aniversario, l.proximo_efeitos);
  // o 3º reajuste (01/2026 a 12/2026) ainda não é devido
  assert.deepEqual(l.reajustes_devidos.map((d) => d.efeitos), ["01/01/2025", "01/01/2026"]);
});

test("retroativo: IPCA 09/2025 = 4 meses (MEDIO); IPCA 06/2026 = nada devido", () => {
  const a = statusContrato({ contrato: "A", data_base: "09/2025", indice: "IPCA" }, HOJE);
  assert.equal(a.efeitos_desde, "01/09/2026");
  assert.equal(a.meses_atraso, 4);
  assert.equal(a.nivel_atraso, "MEDIO");
  const b = statusContrato({ contrato: "B", data_base: "06/2026", indice: "IPCA" }, HOJE);
  assert.equal(b.meses_atraso, 0);
  assert.equal(b.nivel_atraso, "");
  assert.equal(b.efeitos_desde, null);
});

test("níveis e conta de meses", () => {
  assert.deepEqual([0, 1, 2, 3, 5, 6, 30].map(nivelAtraso), ["", "BAIXO", "BAIXO", "MEDIO", "MEDIO", "ALTO", "ALTO"]);
  assert.equal(mesesAtraso("01/12/2026", HOJE), 1);
  assert.equal(mesesAtraso("01/01/2027", HOJE), 0);
  assert.equal(mesesAtraso(null, HOJE), 0);
});

test("painel: dentro dos devidos, o mais atrasado vem primeiro", () => {
  const ordem = painel([
    { contrato: "IPCA-09/2025", data_base: "09/2025", indice: "IPCA" },
    { contrato: "INCC-12/2023", data_base: "12/2023", indice: "INCC-M" },
    { contrato: "IPCA-06/2026", data_base: "06/2026", indice: "IPCA" },
  ], HOJE).map((l) => l.contrato);
  assert.deepEqual(ordem, ["INCC-12/2023", "IPCA-09/2025", "IPCA-06/2026"]);
});

test("item 2 da Lista: consulta do índice com R$ 1,00 ou tabela da FGV", () => {
  assert.equal(ITENS_CHECKLIST[1], "Comprovante da consulta do índice: Calculadora do Cidadão (Banco Central), com R$ 1,00, ou tabela da FGV, para o INCC (um por reajuste)");
});
