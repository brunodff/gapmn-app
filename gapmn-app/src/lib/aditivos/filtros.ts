// Filtros prontos da tela inicial de Termos Aditivos (revisão 10 da SCON, seção 9.4): as mesmas regras do
// kit/filtros_contratos.py (o teste rev10.test.ts confere com os 12 contratos de exemplo do pacote). A informação
// confirmada (caixa Dedicação exclusiva no Reajustes, natureza do objeto no aditivo) vence a automática (palavras do objeto).

export type Filtro = "despesa" | "receita" | "credenciamento" | "continuado_sem" | "continuado_com" | "manutencao_predial";
export const FILTROS: [Filtro, string][] = [
  ["despesa", "Contratos de despesa"],
  ["receita", "Contratos de receita"],
  ["credenciamento", "Credenciamentos"],
  ["continuado_sem", "Serviço continuado sem dedicação exclusiva de mão de obra"],
  ["continuado_com", "Serviço continuado com dedicação exclusiva de mão de obra"],
  ["manutencao_predial", "Manutenção predial"],
];

export interface ContratoFiltro {
  numero: string; tipo?: string | null; objeto?: string | null; categoria?: string | null;
  dedicacao_exclusiva?: boolean | null; natureza_objeto?: string | null;
}

const norm = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");

const DEMO = [/dedicacao exclusiva/, /postos? de trabalho/, /terceirizacao de mao de obra/, /vigilancia (armada|desarmada|patrimonial|ostensiva)/,
  /(limpeza|asseio) e conservacao/, /conservacao e limpeza/, /copeiragem/, /recepcionista/, /brigad(a|ista)s? de (incendio|emergencia)/,
  /apoio administrativo/, /servicos? de portaria/];
const CONTINUO = [/continu(ad|o)/, /manutencao (preventiva|corretiva|predial)/, /prestacao de servicos? de/, /gerenciamento/, /locacao/,
  /fornecimento (mensal|continuo)/, /telefonia|telecomunicac|link de dados|internet/, /vigilancia|limpeza|conservacao|copeiragem|recepcao|portaria/];
const PREDIAL = [/manutencao predial/, /conservacao predial/,
  /manutencao (preventiva|corretiva|preventiva e corretiva)( e corretiva)? (predial|das? instalac\w* predia\w*|das? edificac\w*|de edificac\w*|dos? imove\w*|de imove\w*|de bens imove\w*|das? instalac\w* fisicas)/,
  /sistemas? predia\w*/, /servicos? comuns? de engenharia.{0,60}(predial|edificac)/];
const SERVICOS = ["servicos", "servicos de engenharia", "servico", "servicos comuns", "servicos comuns de engenharia"];

export function tipoDoContrato(c: Pick<ContratoFiltro, "tipo" | "numero">): "despesa" | "receita" | "credenciamento" | null {
  const t = norm(c.tipo), n = norm(c.numero);
  if (t.startsWith("cred") || n.startsWith("cred")) return "credenciamento";
  if (t.startsWith("receita") || n.startsWith("receita")) return "receita";
  if (t.startsWith("despesa") || n.startsWith("despesa")) return "despesa";
  return null;
}

/** Filtros do contrato → razão (as terminadas em "(automático)" vêm das palavras do objeto: conferir) */
export function classificar(c: ContratoFiltro): Partial<Record<Filtro, string>> {
  const out: Partial<Record<Filtro, string>> = {};
  const tp = tipoDoContrato(c);
  if (tp) out[tp] = "tipo do contrato";
  const obj = norm(c.objeto), nat = norm(c.natureza_objeto), cat = norm(c.categoria);
  let demo: boolean | null = null, demoRaz: string | null = null;
  if (c.dedicacao_exclusiva === true || nat.includes("com dedica")) { demo = true; demoRaz = "dedicação exclusiva confirmada no cadastro"; }
  else if (c.dedicacao_exclusiva === false || nat.includes("sem dedica")) { demo = false; demoRaz = "sem dedicação exclusiva confirmado no cadastro"; }
  else if (DEMO.some((p) => p.test(obj))) { demo = true; demoRaz = "palavras do objeto (automático)"; }
  let cont: boolean | null = null, contRaz: string | null = null;
  if (tp === "despesa") {
    if (nat.includes("escopo")) cont = false;
    else if (nat.includes("continu")) { cont = true; contRaz = "natureza do objeto confirmada"; }
    else if (demo) { cont = true; contRaz = demoRaz; }
    else if (SERVICOS.includes(cat) || CONTINUO.some((p) => p.test(obj))) { cont = true; contRaz = "categoria/objeto de serviço (automático)"; }
  }
  if (cont) {
    if (demo) out.continuado_com = demoRaz!;
    else out.continuado_sem = (demo == null ? contRaz : demoRaz)!;
  }
  if (tp === "despesa" && PREDIAL.some((p) => p.test(obj))) out.manutencao_predial = "palavras do objeto (automático)";
  return out;
}

export function contagem(cs: ContratoFiltro[]): Record<Filtro, number> {
  const tot = Object.fromEntries(FILTROS.map(([k]) => [k, 0])) as Record<Filtro, number>;
  for (const c of cs) for (const k of Object.keys(classificar(c)) as Filtro[]) tot[k]++;
  return tot;
}

/** "dd/mm/aaaa" ou "aaaa-mm-dd" → aaaa-mm-dd (para ordenar e comparar) */
export function dataIso(s: string | null | undefined): string | null {
  const t = String(s ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
/** Dias até o fim da vigência (negativo = vencido); sem data → null */
export function diasParaVencer(fim: string | null | undefined, hoje = new Date()): number | null {
  const iso = dataIso(fim);
  if (!iso) return null;
  const h = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const [a, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - h) / 86400000);
}
