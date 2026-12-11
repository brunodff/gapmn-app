// Revisão 13 da SCON (10/12/2026): os mesmos casos do kit/testes_rev13.py (limites do art. 125 e calendário da
// prorrogação), o conteúdo de ensino e a checagem "Conferir antes de gerar".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calendarioProrrogacao, conferirAntesDeGerar, corDoRadar, limitesAlteracao, type EntradaLimites } from "./rev13.ts";

const ler = (c: string) => JSON.parse(readFileSync(new URL(c, import.meta.url), "utf8"));
const cad = ler("./fixtures/exemplo_limites.json") as EntradaLimites & { hoje: string };
const HOJE = "10/12/2026";

test("1) limites: acréscimos e supressões somados separadamente, margem e proposta", () => {
  const r = limitesAlteracao(cad, HOJE)!;
  assert.equal(r.acrescimos_pct, 15);
  assert.equal(r.supressoes_pct, 8);
  assert.equal(r.base_atual, 105000);
  assert.equal(r.margem_acrescimo, 10500);
  assert.equal(r.proposta!.dentro_do_limite, false);
  assert.equal(r.proposta!.acumulado_pct, 26.4286);
  assert.equal(limitesAlteracao({ ...cad, proposta: { tipo: "acrescimo", valor: 10500, data: "15/12/2026" } }, HOJE)!.proposta!.dentro_do_limite, true, "25% cabe");
  assert.equal(limitesAlteracao({ ...cad, reforma: true }, HOJE)!.proposta!.dentro_do_limite, true, "reforma: 50%");
  const p4 = limitesAlteracao({ ...cad, proposta: { tipo: "supressao", valor: 20000, data: "15/12/2026" } }, HOJE)!.proposta!;
  assert.equal(p4.dentro_do_limite, false);
  assert.match(p4.motivo, /por acordo/);
});

test("limites: alteração não replicada não conta; sem valor inicial não calcula", () => {
  const r = limitesAlteracao({ ...cad, alteracoes: cad.alteracoes!.map((a, i) => (i === 0 ? { ...a, replicado: false } : a)) }, HOJE)!;
  assert.equal(r.acrescimos_pct, 5);
  assert.match(r.historico.find((h) => h.replicado === false)!.obs!, /não replicada/);
  assert.equal(limitesAlteracao({ ...cad, valor_inicial: null }, HOJE), null);
});

test("2) calendário: etapas, D-120 atrasada, CJU sem ficha, vigência encerrada", () => {
  const c = calendarioProrrogacao("31/03/2027", { ficha: true, hoje: HOJE })!;
  assert.deepEqual(c.etapas.map((e) => e.chave), ["interesse", "pesquisa", "consultas", "montagem", "atestado", "ficha", "assinatura", "pncp"]);
  assert.equal(c.etapas[0].situacao, "atrasada");
  assert.equal(c.etapas[0].data_limite, "01/12/2026");
  const c2 = calendarioProrrogacao("28/02/2027", { cju: true, hoje: HOJE })!;
  assert.ok(c2.etapas.some((e) => e.chave === "cju") && !c2.etapas.some((e) => e.chave === "ficha"));
  const c3 = calendarioProrrogacao("05/12/2026", { hoje: HOJE })!;
  assert.match(c3.alerta!, /^🔴 Vigência encerrada/);
  assert.equal(corDoRadar(c), "vermelho");
  assert.equal(corDoRadar(calendarioProrrogacao("30/06/2027", { hoje: HOJE })!), "verde");
  // D-120 de 13/04/2027 = 13/12/2026: em 3 dias → amarelo
  assert.equal(corDoRadar(calendarioProrrogacao("12/04/2027", { hoje: HOJE })!), "amarelo");
});

test("3) conteúdo de ensino", () => {
  const aj = ler("./ensino/ajuda_lista.json") as Record<string, { video?: [string, number] }>;
  const qz = ler("./ensino/quiz_aditivos.json") as { opcoes: string[]; correta: number }[];
  const gl = ler("./ensino/glossario.json") as unknown[];
  for (const k of ["sicaf", "cadin", "pesquisa_precos", "parecer_referencial"]) assert.ok(k in aj, k);
  assert.equal(qz.length, 10);
  assert.ok(qz.every((q) => q.correta >= 0 && q.correta < q.opcoes.length));
  assert.ok(gl.length >= 25);
  assert.ok(Object.values(aj).every((x) => !x.video || (x.video[0].startsWith("/tutoriais/") && x.video[1] >= 0)));
});

test("13.5 conferir antes de gerar: assinatura fora da vigência, SICAF, CADIN, parecer, anuência, limites e Ficha", () => {
  const agora = Date.UTC(2026, 11, 10, 15);
  const r = conferirAntesDeGerar({
    assinatura: "20/03/2027", fim_vigencia: "15/03/2027", prorrogacao: true,
    sicaf: { certidoes: { receita_federal_pgfn: { validade: "01/03/2027" }, fgts: { validade: "30/04/2027" } } },
    cadin: { anexo: true, situacao: "com_registro" },
    pareceres: [{ numero: "Parecer n. 00001/2026", validade: "10/03/2027" }],
    anuencia_resposta: "25/03/2027",
    limites: [{ tipo: "acrescimo", dentro: false, motivo: "acréscimos somados 26,4286% passam de 25%" }],
    passa_milhao: true, ficha_ok: false,
  }, agora);
  const t = r.pendencias.map((p) => `${p.cor}:${p.texto}`);
  assert.equal(r.assinatura, "20/03/2027");
  assert.ok(t.some((x) => /^vermelho:Assinatura prevista em 20\/03\/2027, depois do fim da vigência/.test(x)));
  assert.ok(t.some((x) => /^vermelho:SICAF: certidão da UNIÃO/.test(x)));
  assert.ok(!t.some((x) => /FGTS/.test(x)), "FGTS ainda válida");
  assert.ok(t.some((x) => /^vermelho:CADIN: a contratada está inscrita/.test(x)));
  assert.ok(t.some((x) => /^vermelho:Parecer referencial/.test(x)));
  assert.ok(t.some((x) => /^amarelo:A resposta da contratada/.test(x)));
  assert.ok(t.some((x) => /^vermelho:Acréscimo acima do limite/.test(x)));
  assert.ok(t.some((x) => /^vermelho:Termo aditivo acima de R\$ 1 milhão/.test(x)));
  // sem data: hoje + 15 dias; nada pendente
  const ok = conferirAntesDeGerar({ prorrogacao: false, pareceres: [], passa_milhao: false, ficha_ok: true, cadin: { anexo: true, situacao: "sem_registro" } }, agora);
  assert.equal(ok.assinatura, "25/12/2026");
  assert.deepEqual(ok.pendencias, []);
});
