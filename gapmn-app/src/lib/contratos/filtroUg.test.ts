// Filtro por UG dos Reajustes e Termos Aditivos (07/12/2026): UG responsável do SILOMS (contratos_scon.ugr).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chaveUg, daUg, opcoesUg } from "./filtroUg.ts";

test("mesma UG escrita de jeitos diferentes", () => {
  assert.equal(chaveUg("DACTA IV"), chaveUg("dacta-iv"));
  assert.equal(chaveUg("DACO MN"), "DACOMN");
  assert.equal(chaveUg("GAP-MN"), chaveUg("GAPMN"));
  assert.equal(chaveUg(null), "");
});

test("opções com a contagem, em ordem alfabética, sem vazias", () => {
  const r = opcoesUg(["HAMN", "DACTA IV", "hamn", null, "", "GAP-MN", "DACTA IV", "VII COMAR"]);
  assert.deepEqual(r, [{ ug: "DACTA IV", n: 2 }, { ug: "GAP-MN", n: 1 }, { ug: "HAMN", n: 2 }, { ug: "VII COMAR", n: 1 }]);
});

test("sem UG escolhida passa tudo; com UG, só os dela", () => {
  assert.equal(daUg("HAMN", ""), true);
  assert.equal(daUg(null, ""), true);
  assert.equal(daUg("DACTA IV", "DACTAIV"), true);
  assert.equal(daUg("BAMN", "HAMN"), false);
  assert.equal(daUg(null, "HAMN"), false);
});
