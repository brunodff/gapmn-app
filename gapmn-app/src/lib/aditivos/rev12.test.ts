// Atualização da SCON de 07/12/2026 (página da FGV que existe, minuta no lugar do contrato) e revisão 12 de 08/12/2026
// (CADIN obrigatório na Lista de Verificação, logo depois do SICAF).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alertasDoAditivo, itensDaLista, NOMES_ITEM, normalizarFormatoAntigo } from "./regras.ts";
import type { DadosAditivo, EstadoAditivo } from "./tipos.ts";
import { anoPaginaFgv, linksFgv } from "../apostilamento/indiceFgv.ts";
import { extrairDoTexto, pareceMinuta } from "../apostilamento/lerPdfs.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/exemplos.json", import.meta.url), "utf8")) as {
  hoje: string; exemplos: { nome: string; dados: Record<string, unknown> }[];
};
const HOJE = fixture.hoje;
const claro = () => normalizarFormatoAntigo(fixture.exemplos.find((e) => e.nome.startsWith("CLARO"))!.dados) as unknown as DadosAditivo;
const ANEXOS = { sicaf: true, regularidade: true };

test("CADIN sempre na Lista, logo depois do SICAF, e no .zip como CADIN", () => {
  for (const ex of fixture.exemplos) {
    const d = normalizarFormatoAntigo(ex.dados) as unknown as DadosAditivo;
    const chaves = itensDaLista(d, HOJE).map((i) => i.chave);
    assert.equal(chaves[chaves.indexOf("sicaf") + 1], "cadin", ex.nome);
  }
  assert.equal(NOMES_ITEM.cadin, "CADIN");
});

test("CADIN: avisa sem o anexo ou sem o resultado, e com a contratada inscrita (não bloqueia a geração)", () => {
  const d = claro();
  const cadin = (e: Partial<EstadoAditivo>, anexo: boolean) =>
    alertasDoAditivo(d, { ...e } as EstadoAditivo, HOJE, { ...ANEXOS, cadin: anexo }).filter((a) => /CADIN/.test(a.texto));
  const falta = cadin({}, false);
  assert.equal(falta.length, 1);
  assert.match(falta[0].texto, /falta anexar a consulta e marcar o resultado/);
  assert.equal(falta[0].bloqueia, undefined);
  assert.equal(cadin({ cadin: { situacao: "sem_registro", data_consulta: "08/12/2026" } }, false).length, 1, "sem o PDF ainda avisa");
  assert.equal(cadin({ cadin: { situacao: "sem_registro", data_consulta: "08/12/2026" } }, true).length, 0);
  const inscrita = cadin({ cadin: { situacao: "com_registro", data_consulta: "08/12/2026" } }, true);
  assert.equal(inscrita.length, 1);
  assert.match(inscrita[0].texto, /^Contratada inscrita no CADIN/);
  assert.equal(inscrita[0].bloqueia, undefined);
  // marcado como NÃO anexado (com justificativa): sem aviso do CADIN
  const naoAnexado = { ...d, nao_anexados: { ...d.nao_anexados, cadin: "consulta feita por outro setor" } };
  assert.equal(alertasDoAditivo(naoAnexado, {} as EstadoAditivo, HOJE, ANEXOS).filter((a) => /CADIN/.test(a.texto)).length, 0);
});

test("FGV: página do ano em que termina o período, a partir de 2025 (CT 012: dez/24 na página de 2025)", () => {
  const abre = (ini: string, fim: string) => linksFgv("INCC-M", ini, fim).url_print.split("#")[0];
  assert.equal(abre("01/2024", "12/2024"), "https://portal.fgv.br/noticias/incc-m-2025");
  assert.equal(linksFgv("INCC-M", "01/2024", "12/2024").aviso, "a linha dez/24 está na página de 2025 da FGV");
  assert.equal(abre("01/2025", "12/2025"), "https://portal.fgv.br/noticias/incc-m-2025");
  assert.equal(linksFgv("INCC-M", "01/2025", "12/2025").aviso, "");
  assert.equal(abre("01/2026", "12/2026"), "https://portal.fgv.br/noticias/incc-m-2026");
  // antes disso, ou no INCC-DI, não há página: busca no Google, com aviso
  assert.match(abre("11/2023", "10/2024"), /^https:\/\/www\.google\.com\/search/);
  assert.equal(anoPaginaFgv("INCC-DI", "12/2025"), null);
  assert.match(linksFgv("INCC-DI", "01/2025", "12/2025").aviso, /não tem página anual/);
});

test("Minuta como arquivo \"Contrato\": não lê contratante, contratada, representante nem OM", () => {
  const minuta = "CONTRATO ADMINISTRATIVO Nº 12/2026, QUE FAZEM ENTRE SI A UNIÃO, POR INTERMÉDIO DO GRUPAMENTO DE APOIO DE MANAUS, " +
    "E [CONTRATADO], inscrito(a) no CNPJ sob o nº [CNPJ], sediado(a) na [endereço], em [cidade]/[UF], doravante designado CONTRATADO, " +
    "neste ato representado(a) por [nome e função no CONTRATADO]. CLÁUSULA PRIMEIRA – OBJETO " + "texto ".repeat(40);
  const r = extrairDoTexto(minuta);
  assert.equal(pareceMinuta(minuta), true);
  assert.equal(r.minuta, true);
  assert.equal(r.contratada, undefined);
  assert.equal(r.representante, undefined);
  assert.equal(r.omContratante, undefined);
  assert.equal(pareceMinuta("CONTRATO Nº 12/2026 … AZ ENGENHARIA LTDA, inscrita no CNPJ sob o nº 12.345.678/0001-90"), false);
});
