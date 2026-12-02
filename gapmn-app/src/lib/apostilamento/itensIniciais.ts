// Seção 4 dos Reajustes = itens do CONTRATO INICIAL (revisão 11 da SCON, 01/12/2026): as mesmas regras do
// kit/itens_contrato_inicial.py (o teste rev11.test.ts confere com as respostas do kit). Lê a tabela de itens do
// termo de contrato original (PDF do contrato, pelo pdfplumber, ou colada da planilha): reconhece as colunas, tira
// as linhas de total/subtotal/grupo, separa contrato com valor mensal (Unitário mensal + Valor anual) de contrato
// com valor único por item (só Valor anual) e confere a soma com o valor inicial (anualizado se a vigência não é
// de 12 meses).
import type { ItemContrato } from "./tipos.ts";

export type Papel = "item" | "descricao" | "catser" | "unidade" | "qtd" | "unit_mensal" | "valor_mensal" | "unit" | "valor_anual" | "valor_total";

const norm = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** "1.234,56" | "1234.56" | "R$ 10,00" → número (null se não houver dígito) */
export function numero(x: unknown): number | null {
  let t = String(x ?? "").replace(/R\$/g, "").replace(/ /g, "").trim();
  if (!/\d/.test(t)) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  // sem vírgula, ponto de milhar à brasileira ("20.000" = 20 mil; "2.023.375"): o kit lê "20.000" como 20, mas na
  // tabela da SCON 20.000 × R$ 0,0001 = R$ 2,00
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Cabeçalho da tabela de itens → {papel: índice da coluna} (classificar_colunas do kit) */
export function classificarColunas(cabecalho: unknown[]): Partial<Record<Papel, number>> {
  const col: Partial<Record<Papel, number>> = {};
  cabecalho.forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    if (/^(?:(?:n[ºo°.]*\s*)?(?:do\s*)?item|it\.?|#)$/.test(n) && !("item" in col)) col.item = i;
    else if (/descri|especifica|objeto|servico|material/.test(n) && !("descricao" in col)) col.descricao = i;
    else if (/catser|catmat|codigo|cod\./.test(n)) col.catser = i;
    else if (/unid|u\.?\s*m\.?$|medida/.test(n) && !/valor|preco|r\$/.test(n)) col.unidade = i;
    else if (/qu?a?n?t|qtde|qtd/.test(n) && !/valor|preco/.test(n)) col.qtd = i;
    else if (/(valor|preco).*unit.*mens|unit.*mens|mensal.*unit/.test(n)) col.unit_mensal = i;
    else if (/(valor|preco).*mens|mensal/.test(n)) col.valor_mensal = i;
    else if (/anual|12 meses|doze meses/.test(n)) col.valor_anual = i;
    else if (/unit/.test(n)) col.unit = i;
    else if (/total|global|valor/.test(n)) col.valor_total = i;
  });
  return col;
}

/** Python round (meio para o par) não importa aqui: o kit usa round(x, 2) em valores de moeda já com 2 casas */
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export interface ItemInicial {
  item: number | string; descricao: string; catser: string | null; qtd_inicial: number; qtd: number;
  unitario_mensal: number | null; valor_anual: number | null;
}
export interface InfoItens {
  colunas: Partial<Record<Papel, number>>; tem_mensal: boolean; fator_unitario: number | null; mostrar_unitario_na_memoria: boolean;
  soma_itens: number; valor_inicial_anual: number | null; colunas_site: string[];
}

/** Linhas da tabela do contrato inicial → itens, info e avisos (montar_itens do kit) */
export function montarItens(cabecalho: unknown[], linhas: unknown[][], valorInicial: number | null = null, mesesVigencia = 12):
  { itens: ItemInicial[]; info: InfoItens; avisos: string[] } {
  const c = classificarColunas(cabecalho);
  const avisos: string[] = [], itens: ItemInicial[] = [];
  let unidadeMes = false;
  for (const ln of linhas) {
    const g = (k: Papel) => (c[k] != null && c[k]! < ln.length ? ln[c[k]!] : null);
    const it = String(g("item") ?? "").trim();
    if (!/^\d/.test(it)) continue; // total, subtotal e grupo ficam de fora
    const qtd = numero(g("qtd")) || 1;
    const un = norm(g("unidade"));
    let mensal = numero(g("unit_mensal"));
    if (mensal == null && numero(g("valor_mensal")) != null) {
      const vm = numero(g("valor_mensal"))!;
      mensal = qtd ? r2(vm / qtd) : vm;
      if (qtd && Math.abs(mensal * qtd - vm) >= 0.01) avisos.push(`Item ${it}: valor mensal ${vm.toFixed(2)} ÷ qtd ${qtd} não dá valor exato – conferir o unitário.`);
    }
    if (mensal == null && /^(mes|meses|mensal|mes\(es\)|m[eê]s)$/.test(un) && numero(g("unit")) != null) { mensal = numero(g("unit")); unidadeMes = true; }
    let anual = numero(g("valor_anual"));
    if (anual == null) {
      const tot = numero(g("valor_total"));
      if (tot != null) anual = mesesVigencia && mesesVigencia !== 12 ? r2(tot * 12 / mesesVigencia) : tot;
    }
    if (anual == null && mensal != null) anual = r2(mensal * qtd * (unidadeMes ? 1 : 12));
    if (anual == null && numero(g("unit")) != null) anual = r2(numero(g("unit"))! * qtd);
    itens.push({ item: /^\d+$/.test(it) ? Number(it) : it, descricao: String(g("descricao") ?? "").trim(), catser: String(g("catser") ?? "").trim() || null,
      qtd_inicial: qtd, qtd, unitario_mensal: mensal, valor_anual: anual });
  }
  const temMensal = itens.some((i) => i.unitario_mensal != null);
  // unidade "mês": a quantidade já são os meses (ex.: 12 meses × R$ 34.850,00); o fator do unitário é 1
  const fator = unidadeMes ? 1 : temMensal ? 12 : null;
  if (temMensal && fator) {
    for (const i of itens) {
      if (i.unitario_mensal != null && i.valor_anual != null && Math.abs(r2(i.unitario_mensal * i.qtd * fator) - i.valor_anual) >= 0.05) {
        avisos.push(`Item ${i.item}: unitário mensal × qtd × ${fator} ≠ valor anual – conferir a tabela do contrato.`);
      }
    }
  }
  const soma = r2(itens.reduce((t, i) => t + (i.valor_anual ?? 0), 0));
  let alvo: number | null = null;
  if (valorInicial != null) {
    alvo = mesesVigencia && mesesVigencia !== 12 ? r2(valorInicial * 12 / mesesVigencia) : valorInicial;
    if (mesesVigencia && mesesVigencia !== 12) avisos.push(`Vigência inicial de ${mesesVigencia} meses: valor anual = valor inicial × 12 ÷ ${mesesVigencia}.`);
    if (Math.abs(soma - alvo) >= 0.05) avisos.push(`🔴 Soma dos itens (${brl(soma)}) ≠ valor inicial anual do contrato (${brl(alvo)}): a tabela lida não é a do contrato inicial ou está incompleta – conferir antes de calcular.`);
  }
  return {
    itens, avisos,
    info: { colunas: c, tem_mensal: temMensal, fator_unitario: fator, mostrar_unitario_na_memoria: temMensal, soma_itens: soma, valor_inicial_anual: alvo,
      colunas_site: ["Item", "Descrição", "CATSER", "Qtd atual", "Qtd inicial", ...(temMensal ? ["Unitário mensal"] : []), "Valor anual"] },
  };
}
const brl = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** É a tabela de itens? (o __main__ do kit: tem a coluna item e alguma coluna de valor) */
export function ehTabelaDeItens(cabecalho: unknown[]): boolean {
  const c = classificarColunas(cabecalho);
  return c.item != null && (c.valor_anual != null || c.valor_total != null || c.unit != null || c.unit_mensal != null);
}

/** Itens no formato do cadastro dos Reajustes: unitário mensal → valor_unit; valor anual → valor_base */
export function paraCadastro(itens: ItemInicial[]): ItemContrato[] {
  return itens.filter((i) => typeof i.item === "number").map((i) => ({
    item: i.item as number, descricao: i.descricao, catser: i.catser ?? "", qtd: i.qtd, valor_unit: i.unitario_mensal, valor_base: i.valor_anual,
  }));
}

/** Tabelas do PDF (pdfplumber) → a tabela de itens do contrato inicial (a primeira que tiver item e valor; as linhas
 *  da mesma tabela que continuam na página seguinte, sem cabeçalho, entram junto) */
export function itensDasTabelas(tabelas: unknown[][][], valorInicial: number | null, mesesVigencia = 12) {
  for (let i = 0; i < tabelas.length; i++) {
    const t = tabelas[i];
    if (!t || t.length < 2 || !ehTabelaDeItens(t[0])) continue;
    const linhas = [...t.slice(1)];
    // continuação: tabelas seguintes com o mesmo nº de colunas e sem cabeçalho reconhecível
    for (let j = i + 1; j < tabelas.length && tabelas[j]?.length && !ehTabelaDeItens(tabelas[j][0]) && tabelas[j][0].length === t[0].length; j++) linhas.push(...tabelas[j]);
    const r = montarItens(t[0], linhas, valorInicial, mesesVigencia);
    if (r.itens.length) return r;
  }
  return null;
}
