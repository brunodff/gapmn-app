// Quadro "Novidades" do app (src/lib/novidades.ts): toda entrega publicada entra lá.
import { test } from "node:test";
import assert from "node:assert/strict";
import { diaMes, itensDoQuadro, NOVIDADES, ordenadas, porMes, rotuloMes } from "./novidades.ts";

test("cada novidade tem data válida e texto curto (cabe no quadro do menu)", () => {
  for (const n of NOVIDADES) {
    assert.match(n.data, /^20\d{2}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/, n.texto);
    assert.ok(n.texto.length >= 10 && n.texto.length <= 110, `${n.texto} (${n.texto.length} caracteres)`);
  }
});

test("mais nova primeiro; no mesmo dia, a ordem da lista", () => {
  const r = ordenadas([{ data: "2026-05", texto: "a" }, { data: "2026-12-07", texto: "b" }, { data: "2026-12-07", texto: "c" }, { data: "2026-11-30", texto: "d" }]);
  assert.deepEqual(r.map((n) => n.texto), ["b", "c", "d", "a"]);
});

test("rótulos e grupos por mês", () => {
  assert.equal(rotuloMes("2026-12-07"), "Dez 2026");
  assert.equal(rotuloMes("2026-05"), "Mai 2026");
  assert.equal(diaMes("2026-12-07"), "07/12");
  assert.equal(diaMes("2026-05"), "");
  const g = porMes([{ data: "2026-12-07", texto: "x" }, { data: "2026-11-30", texto: "y" }, { data: "2026-12-02", texto: "z" }]);
  assert.deepEqual(g.map((m) => [m.mes, m.itens.map((i) => i.texto)]), [["Dez 2026", ["x", "z"]], ["Nov 2026", ["y"]]]);
});

test("o quadro gira as 10 mais recentes e os 2 cartões fixos", () => {
  const q = itensDoQuadro();
  assert.equal(q.length, 12);
  assert.ok(q[0].text.startsWith(`${rotuloMes(ordenadas()[0].data)} — `));
  assert.ok(q.at(-1)!.text.startsWith("DOM"));
});
