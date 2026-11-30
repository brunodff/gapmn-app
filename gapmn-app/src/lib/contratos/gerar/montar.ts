// Gerar Contrato (Contratos › Gerar Contrato; pedido do Chefe da SCON, rev4 de 30/11/2026, SEM IA): o que o site faz
// em volta do kit da SCON. O formulário, a unidade que assina no formato do kit, os campos da tela de conferência e as
// correções que vão para o etapa_gerar do kit (só as chaves que a SCON mudou). A leitura dos documentos, a montagem e
// o .docx são do kit (Python, no navegador).
import { siglaChave, type UnidadeApoiada } from "../../apostilamento/unidades.ts";

export type DocChave = "tr" | "minuta" | "homologacao" | "proposta" | "nota_empenho";
export const DOCUMENTOS: { chave: DocChave; rotulo: string; obrigatorio: boolean; kit: string }[] = [
  { chave: "tr", rotulo: "TR", obrigatorio: true, kit: "tr" },
  { chave: "minuta", rotulo: "Minuta", obrigatorio: true, kit: "minuta" },
  { chave: "homologacao", rotulo: "Homologação", obrigatorio: true, kit: "homologacao" },
  { chave: "proposta", rotulo: "Proposta", obrigatorio: true, kit: "proposta" },
  { chave: "nota_empenho", rotulo: "Solicitação de empenho (ou NE)", obrigatorio: false, kit: "empenho" },
];

export interface FormularioContrato {
  numero: string;            // só o número ("013"); vazio ou "XXX" sai em amarelo
  sufixo: string;            // GAPMN-DACTAIV (vem da unidade; editável)
  ano: string;
  pag_tipo: "PAG do TR" | "PAG desmembrado";
  pag_desmembrado: string;
  unidade_sigla: string;
  empresa: string;
  cnpj: string;
  itens_ganhos: string;      // "1, 3, 5-7"
}
export const formularioVazio = (ano = new Date().getFullYear()): FormularioContrato => ({
  numero: "", sufixo: "", ano: String(ano), pag_tipo: "PAG do TR", pag_desmembrado: "", unidade_sigla: "", empresa: "", cnpj: "", itens_ganhos: "",
});

// ── máscaras e conferências do formulário ─────────────────────────────────────────────────────────────────────────
const digitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

export function cnpjValido(c: string): boolean {
  const n = digitos(c);
  if (n.length !== 14 || /^(\d)\1{13}$/.test(n)) return false;
  const dv = (base: string, pesos: number[]) => { const s = [...base].reduce((t, d, i) => t + Number(d) * pesos[i], 0) % 11; return s < 2 ? 0 : 11 - s; };
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = dv(n.slice(0, 12), p1);
  const d2 = dv(n.slice(0, 12) + d1, [6, ...p1]);
  return n.slice(12) === `${d1}${d2}`;
}
/** 02421421000111 → 02.421.421/0001-11 (enquanto digita, até onde houver dígitos) */
export function mascaraCnpj(c: string): string {
  const n = digitos(c).slice(0, 14);
  return [n.slice(0, 2), n.slice(2, 5), n.slice(5, 8)].filter(Boolean).join(".") + (n.length > 8 ? `/${n.slice(8, 12)}` : "") + (n.length > 12 ? `-${n.slice(12)}` : "");
}
/** 67615000000202600 → 67615.000000/2026-00 */
export function mascaraPag(p: string): string {
  const n = digitos(p).slice(0, 17);
  return n.slice(0, 5) + (n.length > 5 ? `.${n.slice(5, 11)}` : "") + (n.length > 11 ? `/${n.slice(11, 15)}` : "") + (n.length > 15 ? `-${n.slice(15)}` : "");
}
export const pagValido = (p: string) => /^\d{5}\.\d{6}\/\d{4}-\d{2}$/.test(p.trim());

/** "1, 3, 5-7" → ["1","3","5","6","7"]; texto inválido → erro com o pedaço que não deu para ler */
export function lerItens(t: string): { itens: string[]; erro: string | null } {
  const itens: string[] = [];
  const normal = t.replace(/\s*[-–]\s*/g, "-").replace(/(\d)\s+a\s+(\d)/gi, "$1-$2").replace(/\s+e\s+/gi, ",");
  for (const parte of normal.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(\d+)-(\d+)$/.exec(parte);
    if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      if (b < a || b - a > 500) return { itens, erro: `intervalo inválido: ${parte}` };
      for (let i = a; i <= b; i++) itens.push(String(i));
    } else if (/^\d+$/.test(parte)) itens.push(String(Number(parte)));
    else return { itens, erro: `não entendi "${parte}" (use 1, 3, 5-7)` };
  }
  return { itens: [...new Set(itens)], erro: itens.length ? null : "informe os itens ganhos" };
}

/** Como o kit (servico.numero_completo): 013/GAPMN-DACTAIV/2026; vazio ou "XXX" → [[XXX]]/…, que sai em amarelo */
export function numeroCompleto(f: Pick<FormularioContrato, "numero" | "sufixo" | "ano">, sufixoUnidade?: string | null): string {
  let n = f.numero.trim();
  if (!n || /^x+$/i.test(n)) n = "[[XXX]]";
  if (n.includes("/")) return n;
  return `${n}/${f.sufixo.trim() || sufixoUnidade || "[[sufixo]]"}/${f.ano.trim() || "[[ano]]"}`;
}

/** O formulário com as chaves do kit (exemplos/tim/formulario.json) */
export interface FormularioKit {
  numero: string; sufixo: string; ano: string; pag_tipo: string; pag_desmembrado: string | null;
  unidade_sigla: string; empresa: string; cnpj: string; itens_ganhos: string;
}
export function formularioParaKit(f: FormularioContrato): FormularioKit {
  return {
    numero: f.numero.trim(), sufixo: f.sufixo.trim(), ano: f.ano.trim(), pag_tipo: f.pag_tipo,
    pag_desmembrado: f.pag_tipo === "PAG desmembrado" ? f.pag_desmembrado.trim() || null : null,
    unidade_sigla: f.unidade_sigla, empresa: f.empresa.trim(), cnpj: mascaraCnpj(f.cnpj), itens_ganhos: f.itens_ganhos.trim(),
  };
}

/** Erros que impedem ler os documentos */
export function errosFormulario(f: FormularioContrato, arquivos: Partial<Record<DocChave, unknown>>): string[] {
  const e: string[] = [];
  if (!f.unidade_sigla) e.push("Escolha a unidade que assina.");
  if (f.pag_tipo === "PAG desmembrado" && !pagValido(f.pag_desmembrado)) e.push("PAG desmembrado no formato 00000.000000/0000-00.");
  if (!f.empresa.trim()) e.push("Informe a razão social da empresa vencedora.");
  if (!cnpjValido(f.cnpj)) e.push("CNPJ da empresa inválido (confira os dígitos).");
  const it = lerItens(f.itens_ganhos);
  if (it.erro) e.push(`Itens ganhos: ${it.erro}.`);
  for (const d of DOCUMENTOS) if (d.obrigatorio && !arquivos[d.chave]) e.push(`Anexe o documento: ${d.rotulo}.`);
  return e;
}

// ── unidade que assina (cadastro único de unidades apoiadas) ──────────────────────────────────────────────────────
export interface UnidadeKit {
  sigla: string; outras_siglas: string[]; nome: string; artigo: "do" | "da"; endereco: string; cidade_uf: string; cnpj: string; ug: string;
  sufixo_numero_contrato: string;
  ordenador: { posto: string; nome: string; feminino: boolean; ato_nomeacao: string; publicacao: string; matricula: string };
  aci: { posto: string; nome: string; funcao_assinatura: string };
  padrao: boolean; conferir: boolean;
}
/** Registro do cadastro no formato do kit (unidades_apoiadas_inicial.json) */
export function unidadeParaKit(u: UnidadeApoiada): UnidadeKit {
  const t = (s: unknown) => String(s ?? "").trim();
  return {
    sigla: u.sigla, outras_siglas: u.grafias, nome: (t(u.nome) || t(u.ug_apoio?.nome)).toUpperCase(), artigo: u.artigo,
    endereco: t(u.ug_apoio?.endereco), cidade_uf: t(u.cidade) || "Manaus", cnpj: t(u.ug_apoio?.cnpj), ug: t(u.ug),
    sufixo_numero_contrato: t(u.sufixo_numero_contrato),
    ordenador: { posto: t(u.ordenador?.posto), nome: t(u.ordenador?.nome), feminino: !!u.ordenador?.feminino, ato_nomeacao: t(u.ordenador?.portaria), publicacao: t(u.ordenador?.publicacao), matricula: t(u.ordenador?.matricula) },
    aci: { posto: t(u.aci?.posto), nome: t(u.aci?.nome), funcao_assinatura: t(u.aci?.funcao) || `Agente de Controle Interno ${u.artigo} ${u.sigla}` },
    padrao: u.padrao, conferir: u.rascunho,
  };
}

/** Campos do cadastro que sairiam em amarelo no contrato (preâmbulo, título e assinaturas) */
export function camposAmarelosUnidade(u: UnidadeApoiada): string[] {
  const k = unidadeParaKit(u);
  const faltam: string[] = [];
  if (!k.nome) faltam.push("nome por extenso");
  if (!k.endereco) faltam.push("endereço");
  if (!k.cnpj) faltam.push("CNPJ");
  if (!k.ordenador.posto) faltam.push("posto do Ordenador");
  if (!k.ordenador.nome) faltam.push("nome do Ordenador");
  if (!k.ordenador.ato_nomeacao) faltam.push("ato de nomeação");
  if (!k.ordenador.publicacao) faltam.push("publicação da nomeação");
  if (!k.ordenador.matricula) faltam.push("matrícula do Ordenador");
  return faltam;
}

/** Botões na ordem da SCON: GAP-MN, CINDACTA IV, PAMN, HAMN, BAMN, COMAR e depois as outras, em ordem alfabética */
const ORDEM = ["GAPMN", "CINDACTAIV", "PAMN", "HAMN", "BAMN", "COMAR"];
export function ordenarUnidades(us: UnidadeApoiada[]): UnidadeApoiada[] {
  const pos = (u: UnidadeApoiada) => { const i = ORDEM.indexOf(siglaChave(u.sigla)); return i < 0 ? ORDEM.length : i; };
  return [...us].sort((a, b) => pos(a) - pos(b) || a.sigla.localeCompare(b.sigla));
}

// ── campos da conferência (r["campos"] do etapa_ler; §2.3 da especificação) ───────────────────────────────────────
export interface ItemCampos {
  item: string; especificacao?: string | null; catser?: string | null; unidade?: string | null; quantidade?: number | null; meses?: number | null;
  valor_unitario?: number | null; valor_mensal?: number | null; valor_total?: number | null; fonte_valores?: string | null;
}
export interface Dotacao {
  origem?: string | null; documento?: string | null; campos_doc?: string[] | null; gestao_unidade?: string | null; fonte?: string | null; programa_trabalho?: string | null;
  natureza_despesa?: string | null; plano_interno?: string | null; nota_empenho?: string | null;
}
export interface Campos {
  licitacao?: string | null; pag_tr?: string | null; objeto?: string | null; natureza?: string | null;
  vigencia_prazo?: string | null; vigencia_termo_inicial?: string | null;
  itens?: ItemCampos[]; valor_total?: number | null; valor_mensal?: number | null; meses?: number | null;
  garantia_exigida?: boolean | null; garantia_percentual?: number | null;
  ref_execucao?: string | null; ref_subcontratacao?: string | null; ref_garantia?: string | null; ref_pagamento?: string | null; ref_reajuste?: string | null; ref_sancoes?: string | null;
  subcontratacao_admitida?: boolean | null; data_orcamento?: string | null; indice?: string | null;
  dotacao?: Dotacao | null; contratada_endereco?: string | null;
  representante_nome?: string | null; representante_tratamento?: string | null; representante_instrumento?: string | null;
  representante_cpf?: string | null; representante_pista?: string | null; // informativos (onde o nome foi achado na proposta)
  preposto_item_tr?: string | null;
  // só leitura (checagens)
  valor_homologado?: number | null; adjudicatario_confere?: boolean | null; dotacao_tr?: Dotacao | null; nota_empenho?: Record<string, unknown> | null;
}
/** O que o kit devolve no etapa_ler e o site guarda no rascunho para o etapa_gerar */
export type Extraidos = { campos: Campos } & Record<string, unknown>;

export const SO_LEITURA: (keyof Campos)[] = ["valor_homologado", "adjudicatario_confere", "dotacao_tr", "nota_empenho", "representante_cpf", "representante_pista"];
/** Os 6 campos da cláusula de dotação; cada um sai sem amarelo se veio do documento ou se a SCON digitou/confirmou */
export const CAMPOS_DOTACAO = ["gestao_unidade", "fonte", "programa_trabalho", "natureza_despesa", "plano_interno", "nota_empenho"] as const;
export type CampoDotacao = (typeof CAMPOS_DOTACAO)[number];

/** Só as chaves que a SCON mudou na conferência (o resto fica como foi lido). Na dotação, só os campos que ela
 *  digitou ou confirmou: o kit (rev5+) tira o amarelo campo a campo de quem vier na correção. */
export function camposEditados(lidos: Campos, atuais: Campos, dotacaoConfirmada: readonly string[] = []): Partial<Campos> {
  const out: Partial<Campos> = {};
  for (const k of Object.keys(atuais) as (keyof Campos)[]) {
    if (SO_LEITURA.includes(k)) continue;
    if (k === "dotacao") {
      const a = atuais.dotacao ?? {}, l = lidos.dotacao ?? {};
      const d: Dotacao = {};
      for (const c of CAMPOS_DOTACAO) {
        if ((a[c] ?? null) !== (l[c] ?? null) || (dotacaoConfirmada.includes(c) && a[c])) d[c] = a[c] ?? null;
      }
      if (Object.keys(d).length) out.dotacao = d;
      continue;
    }
    if (JSON.stringify(atuais[k] ?? null) !== JSON.stringify(lidos[k] ?? null)) (out as Record<string, unknown>)[k] = atuais[k];
  }
  return out;
}

/** Campos lidos + correções guardadas no rascunho (a dotação vem só com os campos corrigidos) */
export function aplicarEditados(lidos: Campos, editados: Partial<Campos> | null | undefined): Campos {
  const e = editados ?? {};
  return { ...lidos, ...e, ...(e.dotacao ? { dotacao: { ...(lidos.dotacao ?? {}), ...e.dotacao } } : {}) };
}

const centavos = (v: number) => Math.round(v * 100) / 100;
/** Item mudado na conferência: refaz o mensal e o total pela conta qtd × unitário × meses */
export function recalcularItem(it: ItemCampos): ItemCampos {
  const q = it.quantidade, vu = it.valor_unitario, m = it.meses;
  if (q == null || vu == null) return it;
  return { ...it, valor_mensal: m ? centavos(q * vu) : it.valor_mensal ?? null, valor_total: centavos(q * vu * (m || 1)) };
}
/** Totais como o kit refaz quando os itens mudam (para mostrar na tela) */
export function totaisDosItens(itens: ItemCampos[]): { valor_total: number | null; meses: number | null; valor_mensal: number | null } {
  const total = centavos(itens.reduce((s, i) => s + Number(i.valor_total ?? 0), 0)) || null;
  const meses = [...new Set(itens.map((i) => i.meses).filter((x): x is number => !!x))];
  const m = meses.length === 1 ? meses[0] : null;
  const mensal = m && itens.every((i) => i.valor_mensal) ? centavos(itens.reduce((s, i) => s + Number(i.valor_mensal ?? 0), 0)) : null;
  return { valor_total: total, meses: m, valor_mensal: mensal };
}

/** Garantia: percentual × valor total */
export function valorGarantia(c: Campos): number | null {
  if (!c.garantia_exigida || !c.garantia_percentual || c.valor_total == null) return null;
  return centavos(c.valor_total * c.garantia_percentual / 100);
}
