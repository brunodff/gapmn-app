// Revisão 13 da SCON (10/12/2026) – Termos Aditivos: ensinar o fiscal e avisar antes dos erros que mais derrubam um
// aditivo. Porte em TypeScript do código de referência do pacote (kit/cronograma_prorrogacao.py e
// kit/limites_alteracao.py), para a tela calcular na hora, sem carregar o Python:
// - 13.1 calendário reverso da prorrogação (termo assinado depois do fim da vigência é NULO – RADA-e Manual I, 4.2.14)
//   e o radar dos contratos que vencem nos próximos 150 dias;
// - 13.2 limites do art. 125 (acréscimos e supressões somados SEPARADAMENTE sobre o valor inicial atualizado);
// - 13.5 "Conferir antes de gerar" (só avisa: a geração continua possível, como em todos os robôs do app).
// Os prazos do calendário são SUGESTÃO da SCON (decisão 13.12 pendente), não prazos legais.

export type Situacao = "atrasada" | "hoje" | "próxima" | "em dia";
export interface EtapaCalendario {
  chave: string; etapa: string; responsavel: string; dias_antes: number; data_limite: string; faltam_dias: number; situacao: Situacao;
}
export interface Calendario { fim_vigencia: string; dias_restantes: number; etapas: EtapaCalendario[]; alerta: string | null }

/** (dias antes do fim da vigência, chave, etapa, responsável, condição) */
export const ETAPAS_PRORROGACAO: [number, string, string, string, "cju" | "sem_cju" | "ficha" | null][] = [
  [120, "interesse", "Avaliar a necessidade e consultar a contratada (anuência)", "Fiscal", null],
  [100, "pesquisa", "Pesquisa de preços, vantajosidade e demonstrativo de saldo", "Fiscal", null],
  [85, "consultas", "SICAF, CADIN, CEIS/CNEP/CNJ/TCU e disponibilidade orçamentária", "Fiscal / SCON", null],
  [75, "montagem", "SCON monta o termo e a Lista de Verificação", "SCON", null],
  [60, "cju", "Envio à CJU (sem parecer referencial que cubra o caso)", "SCON", "cju"],
  [60, "atestado", "Atestado de adequação ao parecer referencial", "Autoridade", "sem_cju"],
  [30, "ficha", "Ficha de Autorização (custeio acima de R$ 1 milhão)", "SCON / OD", "ficha"],
  [15, "assinatura", "Assinatura do termo pelas partes", "OD / contratada", null],
  [5, "pncp", "Publicação no PNCP e registro no Contratos.gov.br", "SCON", null],
];
export const DIAS_RADAR = 150;

const DIA = 86400000;
/** "dd/mm/aaaa" → dias desde 1970 (UTC), ou null */
export function diaDe(s: string | null | undefined): number | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const t = Date.UTC(+m[3], +m[2] - 1, +m[1]);
  const d = new Date(t);
  return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 ? Math.round(t / DIA) : null;
}
export function fmtDia(n: number): string {
  const d = new Date(n * DIA);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}
/** Hoje no fuso de Manaus (UTC−4), como o resto do app */
export const hojeDia = (agora = Date.now()) => Math.floor((agora - 4 * 3600e3) / DIA);
export const hojeBr = (agora = Date.now()) => fmtDia(hojeDia(agora));

export function calendarioProrrogacao(fimVigencia: string, op: { cju?: boolean; ficha?: boolean; hoje?: string; prazos?: Record<string, number> } = {}): Calendario | null {
  const fim = diaDe(fimVigencia);
  const hoje = op.hoje ? diaDe(op.hoje) : hojeDia();
  if (fim == null || hoje == null) return null;
  const etapas: EtapaCalendario[] = [];
  for (const [padrao, chave, etapa, responsavel, cond] of ETAPAS_PRORROGACAO) {
    if ((cond === "cju" && !op.cju) || (cond === "sem_cju" && op.cju) || (cond === "ficha" && !op.ficha)) continue;
    const dias = op.prazos?.[chave] ?? padrao;
    const limite = fim - dias;
    const falta = limite - hoje;
    const situacao: Situacao = falta < 0 ? "atrasada" : falta === 0 ? "hoje" : falta <= 7 ? "próxima" : "em dia";
    etapas.push({ chave, etapa, responsavel, dias_antes: dias, data_limite: fmtDia(limite), faltam_dias: falta, situacao });
  }
  const restante = fim - hoje;
  let alerta: string | null = null;
  if (restante < 0) alerta = "🔴 Vigência encerrada: o contrato não pode mais ser prorrogado (Manual I, 4.2.14).";
  else if (restante <= 30) alerta = `🔴 Faltam ${restante} dias para o fim da vigência: prioridade máxima.`;
  else if (etapas.some((e) => e.situacao === "atrasada")) alerta = "🟡 Há etapas atrasadas: acelerar para assinar dentro da vigência.";
  return { fim_vigencia: fmtDia(fim), dias_restantes: restante, etapas, alerta };
}

/** Cor do radar (13.1): vermelho com etapa atrasada ou menos de 30 dias; amarelo com etapa vencendo em até 7 dias */
export function corDoRadar(c: Calendario): "vermelho" | "amarelo" | "verde" {
  if (c.dias_restantes < 30 || c.etapas.some((e) => e.situacao === "atrasada")) return "vermelho";
  if (c.etapas.some((e) => e.situacao === "hoje" || e.situacao === "próxima")) return "amarelo";
  return "verde";
}
/** Próxima etapa ainda não vencida (ou a primeira atrasada) */
export const etapaDaVez = (c: Calendario) => c.etapas.find((e) => e.situacao !== "em dia") ?? c.etapas[0] ?? null;

// ── 13.2 Limites do art. 125 ─────────────────────────────────────────────────────────────────────────────────────
export interface AlteracaoHistorico { tipo: "acrescimo" | "supressao"; valor: number | null; data: string; documento?: string; replicado?: boolean }
export interface EntradaLimites {
  valor_inicial: number | null;
  /** reforma de edifício ou equipamento: acréscimo até 50% */
  reforma?: boolean;
  reajustes?: { efeitos: string; percentual: string | number | null }[];
  alteracoes?: AlteracaoHistorico[];
  proposta?: { tipo: "acrescimo" | "supressao"; valor: number | null; data?: string | null } | null;
}
export interface LinhaHistorico extends AlteracaoHistorico { base?: number; percentual: number | null; obs?: string }
export interface ResultadoLimites {
  base_atual: number; limite_acrescimo_pct: number; limite_supressao_pct: number;
  acrescimos_pct: number; supressoes_pct: number; margem_acrescimo: number; margem_supressao_unilateral: number;
  historico: LinhaHistorico[];
  proposta?: { tipo: "acrescimo" | "supressao"; valor: number; data?: string | null; percentual: number; acumulado_pct: number; dentro_do_limite: boolean; motivo: string };
}
const EPS = 1e-9;
const r2 = (x: number) => Math.round(x * 100 + Math.sign(x) * EPS) / 100;
const r4 = (x: number) => Math.round(x * 1e4 + Math.sign(x) * EPS) / 1e4;
/** "5,00%" | "1.234,5" | 5 → fração (0,05) */
export function pctFracao(p: string | number | null | undefined): number {
  if (p == null || p === "") return 0;
  if (typeof p === "number") return p / 100;
  const n = Number(p.replace("%", "").replace(/\./g, "").replace(",", ".").trim());
  return Number.isFinite(n) ? n / 100 : 0;
}
/** Valor inicial atualizado pelos reajustes com efeitos até a data */
export function baseNaData(e: EntradaLimites, dia: number): number {
  let v = Number(e.valor_inicial ?? 0);
  for (const r of [...(e.reajustes ?? [])].sort((a, b) => (diaDe(a.efeitos) ?? 0) - (diaDe(b.efeitos) ?? 0))) {
    const ef = diaDe(r.efeitos);
    if (ef != null && ef <= dia) v *= 1 + pctFracao(r.percentual);
  }
  return v;
}
const fmtPct = (x: number, casas: number) => x.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

export function limitesAlteracao(e: EntradaLimites, hoje?: string): ResultadoLimites | null {
  const h = hoje ? diaDe(hoje) : hojeDia();
  if (h == null || !(Number(e.valor_inicial) > 0)) return null;
  const limAcr = e.reforma ? 0.5 : 0.25;
  const limSup = 0.25;
  let acr = 0, sup = 0;
  const historico: LinhaHistorico[] = [];
  for (const a of [...(e.alteracoes ?? [])].sort((x, y) => (diaDe(x.data) ?? 0) - (diaDe(y.data) ?? 0))) {
    if (a.replicado === false) { historico.push({ ...a, percentual: null, obs: "não conta: não replicada na prorrogação" }); continue; }
    const dia = diaDe(a.data);
    if (dia == null || !(Number(a.valor) > 0)) { historico.push({ ...a, percentual: null, obs: "sem data ou valor: não conta" }); continue; }
    const base = baseNaData(e, dia);
    const p = Number(a.valor) / base;
    if (a.tipo === "acrescimo") acr += p; else sup += p;
    historico.push({ ...a, base: r2(base), percentual: r4(p * 100) });
  }
  const baseAtual = baseNaData(e, h);
  const out: ResultadoLimites = {
    base_atual: r2(baseAtual), limite_acrescimo_pct: limAcr * 100, limite_supressao_pct: limSup * 100,
    acrescimos_pct: r4(acr * 100), supressoes_pct: r4(sup * 100),
    margem_acrescimo: r2(Math.max(0, (limAcr - acr) * baseAtual)), margem_supressao_unilateral: r2(Math.max(0, (limSup - sup) * baseAtual)),
    historico,
  };
  const prop = e.proposta;
  if (prop && Number(prop.valor) > 0) {
    const dia = (prop.data ? diaDe(prop.data) : null) ?? h;
    const p = Number(prop.valor) / baseNaData(e, dia);
    let tot: number, ok: boolean, motivo: string;
    if (prop.tipo === "acrescimo") {
      tot = acr + p; ok = tot <= limAcr + EPS;
      motivo = ok ? `acréscimos somados ${fmtPct(tot * 100, 4)}% ≤ ${fmtPct(limAcr * 100, 0)}%`
        : `acréscimos somados ${fmtPct(tot * 100, 4)}% passam de ${fmtPct(limAcr * 100, 0)}%: em regra vedado (art. 125); exceção só por acordo, `
          + "necessária para concluir o objeto original e com viabilidade demonstrada (TCU, Acórdão 1.753/2026-Plenário) – sempre CJU";
    } else {
      tot = sup + p; ok = tot <= limSup + EPS;
      motivo = ok ? `supressões somadas ${fmtPct(tot * 100, 4)}% ≤ 25%`
        : `supressões somadas ${fmtPct(tot * 100, 4)}% passam de 25%: só por acordo com a contratada, fundamentado (RADA-e Manual I, 4.2.17) – vai à CJU`;
    }
    out.proposta = { tipo: prop.tipo, valor: Number(prop.valor), data: prop.data ?? null, percentual: r4(p * 100), acumulado_pct: r4(tot * 100), dentro_do_limite: ok, motivo };
  }
  return out;
}

// ── 13.5 Conferir antes de gerar ─────────────────────────────────────────────────────────────────────────────────
export interface Pendencia { cor: "vermelho" | "amarelo"; texto: string; secao: string }
export interface EntradaConferencia {
  /** data prevista de assinatura (vazio = hoje + 15 dias) */
  assinatura?: string | null;
  fim_vigencia?: string | null;
  prorrogacao: boolean;
  sicaf?: { certidoes: Record<string, { validade: string | null; obrigatoria?: boolean }> } | null;
  cadin?: { anexo: boolean; situacao: "sem_registro" | "com_registro" | null } | null;
  pareceres: { numero: string; validade?: string | null }[];
  anuencia_resposta?: string | null;
  limites?: { tipo: "acrescimo" | "supressao"; dentro: boolean; motivo: string }[];
  passa_milhao: boolean; ficha_ok: boolean;
}
export function assinaturaPrevista(s: string | null | undefined, agora = Date.now()): string {
  return diaDe(s) != null ? String(s).trim() : fmtDia(hojeDia(agora) + 15);
}
const NOME_CERTIDAO = (k: string) => k.replace(/_/g, " ").replace(/\b(fgts|cndt)\b/gi, (x) => x.toUpperCase());

export function conferirAntesDeGerar(c: EntradaConferencia, agora = Date.now()): { assinatura: string; pendencias: Pendencia[] } {
  const assinatura = assinaturaPrevista(c.assinatura, agora);
  const dAss = diaDe(assinatura)!;
  const p: Pendencia[] = [];
  const fim = diaDe(c.fim_vigencia);
  if (fim != null && dAss > fim) {
    p.push({ cor: "vermelho", secao: "alteracoes", texto: `Assinatura prevista em ${assinatura}, depois do fim da vigência (${fmtDia(fim)}): termo assinado fora da vigência é nulo${c.prorrogacao ? " e o contrato não pode mais ser prorrogado" : ""} (Manual I, 4.2.14).` });
  }
  for (const [k, cert] of Object.entries(c.sicaf?.certidoes ?? {})) {
    const v = diaDe(cert.validade);
    if (v != null && v < dAss) {
      const uniao = /receita|pgfn|uniao|federal/i.test(k);
      p.push({ cor: "vermelho", secao: "sicaf", texto: `SICAF: ${uniao ? "certidão da UNIÃO (Receita/PGFN)" : `certidão ${NOME_CERTIDAO(k)}`} vence em ${cert.validade}, antes da assinatura prevista (${assinatura}).` });
    }
  }
  if (c.cadin) {
    if (!c.cadin.anexo || !c.cadin.situacao) p.push({ cor: "vermelho", secao: "sicaf", texto: "CADIN: falta anexar a consulta e marcar o resultado." });
    else if (c.cadin.situacao === "com_registro") p.push({ cor: "vermelho", secao: "sicaf", texto: "CADIN: a contratada está inscrita (Lei 10.522/2002, art. 6º): registre a análise antes de assinar." });
  }
  for (const par of c.pareceres) {
    const v = diaDe(par.validade);
    if (v != null && v < dAss) p.push({ cor: "vermelho", secao: "pareceres", texto: `Parecer referencial ${par.numero || "?"} vence em ${par.validade}, antes da assinatura prevista (${assinatura}): sem parecer vigente, o aditivo vai à CJU.` });
  }
  const anu = diaDe(c.anuencia_resposta);
  if (anu != null && anu > dAss) p.push({ cor: "amarelo", secao: "lista", texto: `A resposta da contratada (anuência) é de ${c.anuencia_resposta}, depois da assinatura prevista (${assinatura}).` });
  for (const l of c.limites ?? []) if (!l.dentro) p.push({ cor: "vermelho", secao: "alteracoes", texto: `${l.tipo === "acrescimo" ? "Acréscimo" : "Supressão"} acima do limite do art. 125: ${l.motivo}.` });
  if (c.passa_milhao && !c.ficha_ok) p.push({ cor: "vermelho", secao: "ficha", texto: "Termo aditivo acima de R$ 1 milhão sem a Ficha de Autorização completa (seção 12)." });
  return { assinatura, pendencias: p };
}
