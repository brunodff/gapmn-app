// Gerar Contrato (Contratos › Gerar Contrato; pedido do Chefe da SCON, 27/11/2026, pacote rev3): o que o site faz em
// volta do kit da SCON. O formulário, a limpeza do texto dos documentos, a junção da resposta da IA com o formulário e
// o cadastro (o site tem a palavra final: nº, PAG desmembrado, unidade, razão social e CNPJ), as correções da tela de
// conferência e o nome do arquivo. O gerador e o validador são os do kit (Python, no navegador).
import { siglaChave, type UnidadeApoiada } from "../../apostilamento/unidades.ts";

export type DocChave = "tr" | "minuta" | "homologacao" | "proposta" | "nota_empenho";
export const DOCUMENTOS: { chave: DocChave; rotulo: string; obrigatorio: boolean }[] = [
  { chave: "tr", rotulo: "TR", obrigatorio: true },
  { chave: "minuta", rotulo: "Minuta", obrigatorio: true },
  { chave: "homologacao", rotulo: "Homologação", obrigatorio: true },
  { chave: "proposta", rotulo: "Proposta", obrigatorio: true },
  { chave: "nota_empenho", rotulo: "Nota de empenho", obrigatorio: false },
];

export interface FormularioContrato {
  numero: string;            // só o número ("013"); "XXX" deixa em amarelo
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

/** 013/GAPMN-DACTAIV/2026; nº vazio → ""; "XXX" → [[XXX]]/…, que sai em amarelo */
export function numeroCompleto(f: Pick<FormularioContrato, "numero" | "sufixo" | "ano">): string {
  const n = f.numero.trim();
  if (!n) return "";
  const num = /^x+$/i.test(n) ? "[[XXX]]" : n;
  return [num, f.sufixo.trim(), f.ano.trim()].filter(Boolean).join("/");
}

/** CT_013-GAPMN-DACTAIV-2026_TIM S A.docx (nº vazio ou em amarelo → XXX) */
export function nomeArquivo(numero: string, empresa: string): string {
  const n = numero.replace(/\[\[|\]\]/g, "").trim() || "XXX";
  const limpo = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
  return `${`CT_${limpo(n.replace(/\//g, "-"))}_${limpo(empresa) || "EMPRESA"}`.slice(0, 175)}.docx`;
}

/** O que o formulário manda para a IA (o site preenche nº, PAG desmembrado e unidade depois) */
export function formularioParaIA(f: FormularioContrato) {
  return {
    numero: numeroCompleto(f), pag_tipo: f.pag_tipo, pag_desmembrado: f.pag_tipo === "PAG desmembrado" ? f.pag_desmembrado.trim() || null : null,
    unidade_sigla: f.unidade_sigla, empresa: f.empresa.trim(), cnpj: mascaraCnpj(f.cnpj), itens_ganhos: f.itens_ganhos.trim(), itens: lerItens(f.itens_ganhos).itens,
  };
}

/** Erros que impedem ler os documentos (o nº do contrato vazio só bloqueia a geração do .docx) */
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

// ── texto dos documentos ──────────────────────────────────────────────────────────────────────────────────────────
/** Rodapés e cabeçalhos dos modelos da AGU e dos PDFs do Compras.gov.br (saem de todas as páginas) */
const RODAPES = [
  /c[âa]mara nacional de modelos/i, /hash md5/i, /^p\s*á\s*g\s*i\s*n\s*a\b/i, /^p[áa]gina\s+\d+\s*(de|\/)\s*\d+$/i, /^\d+\s*(de|\/)\s*\d+$/,
  /^\d+\s+de\s+\d+\s+\d{2}\/\d{2}\/\d{4},?\s+\d{2}:\d{2}/, /^aprovado pela secretaria de governo digital$/i,
  /^identidade visual pela secretaria de gest[ãa]o/i, /^atualiza[çc][ãa]o:\s*\w+\/\d+$/i,
];
/** Tira os rodapés conhecidos e os cabeçalhos: linha longa (25+ letras) repetida igual em metade ou mais das páginas
 *  fica só na 1ª vez em que aparece (o título da homologação, "UASG … PREGÃO 184/2026", fica na 1ª página). Linha curta
 *  repetida ("OU" entre as opções da minuta) nunca sai. */
export function limparPaginas(paginas: string[]): string {
  const limpa = (l: string) => l.replace(/\s+/g, " ").trim();
  const conta = new Map<string, number>();
  for (const p of paginas) for (const k of new Set(p.split("\n").map(limpa).filter((l) => l.length >= 25))) conta.set(k, (conta.get(k) ?? 0) + 1);
  const minimo = Math.max(3, Math.ceil(paginas.length * 0.5));
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const p of paginas) {
    const linhas: string[] = [];
    for (const bruta of p.split("\n")) {
      const l = limpa(bruta);
      if (!l || RODAPES.some((rx) => rx.test(l))) continue;
      if ((conta.get(l) ?? 0) >= minimo) {
        if (vistos.has(l)) continue;
        vistos.add(l);
      }
      linhas.push(l);
    }
    if (linhas.length) saida.push(linhas.join("\n"));
  }
  return saida.join("\n\n");
}

// ── resposta da IA ────────────────────────────────────────────────────────────────────────────────────────────────
export type Bloco = {
  tipo: "clausula" | "item" | "linha" | "tabela" | "reajuste" | "dotacao"; texto?: string; nivel?: number; manter_com_proximo?: boolean;
  colunas?: string[]; linhas?: string[][]; larguras_cm?: number[];
  num?: number; remissao?: string; data_orcamento?: string; indice?: string;
  introducao?: string; gestao_unidade?: string; fonte?: string; programa_trabalho?: string; natureza_despesa?: string; subelemento?: string; plano_interno?: string; nota_empenho?: string;
  origem?: "nota_empenho" | "tr";
};
export interface ItemContrato { item: string; quantidade: number | null; meses?: number | null; valor_unitario: number | null; valor_mensal?: number | null; valor_total: number | null }
export interface NotaEmpenho {
  numero?: string | null; data?: string | null; ug_emitente?: string | null; gestao?: string | null; favorecido_cnpj?: string | null; favorecido_nome?: string | null;
  natureza_despesa?: string | null; subelemento?: string | null; fonte?: string | null; ptres?: string | null; plano_interno?: string | null;
  valor?: number | string | null; tipo?: string | null; licitacao?: string | null; processo?: string | null;
}
export interface Relatorio {
  valor_homologado?: number | null; extraidos?: Record<string, unknown>;
  pendencias?: { onde?: string; o_que?: string }[]; ajustes?: { onde?: string; o_que?: string }[]; inconsistencias?: string[];
  dotacao_tr?: Record<string, string>;
}
export interface Contrato {
  numero: string; pag_tr: string; pag_desmembrado: string | null; licitacao: string; unidade: UnidadeKit;
  contratada: { razao_social: string; cnpj: string; endereco?: string; representante?: { tratamento?: string; nome?: string; instrumento?: string } };
  itens: ItemContrato[]; valor_total: number | null; blocos: Bloco[]; local_data?: string; relatorio?: Relatorio; nota_empenho?: NotaEmpenho | null;
}

/** O objeto JSON da resposta (sem cercas ```json, sem texto em volta); erro com o motivo, para a 2ª tentativa */
export function extrairJson(texto: string): Record<string, unknown> {
  const t = texto.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("a resposta não tem um objeto JSON");
  let obj: unknown;
  try { obj = JSON.parse(t.slice(a, b + 1)); } catch (e) { throw new Error(`JSON inválido: ${e instanceof Error ? e.message : String(e)}`); }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("a resposta não é um objeto JSON");
  const o = obj as Record<string, unknown>;
  const faltam = ["contratada", "itens", "blocos"].filter((k) => !(k in o));
  if (faltam.length) throw new Error(`faltam os campos: ${faltam.join(", ")}`);
  if (!Array.isArray(o.blocos) || !o.blocos.length) throw new Error("'blocos' vazio ou não é uma lista");
  if (!Array.isArray(o.itens)) throw new Error("'itens' não é uma lista");
  return o;
}

const numero = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/R\$\s*/i, "").trim();
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : null;
};

/** Resposta da IA + formulário + cadastro (o site tem a palavra final) */
export function juntarContrato(ia: Record<string, unknown>, f: FormularioContrato, u: UnidadeApoiada): Contrato {
  const c = (ia.contratada ?? {}) as Contrato["contratada"];
  const itens = ((ia.itens ?? []) as Record<string, unknown>[]).map((it) => ({
    item: String(it.item ?? ""), quantidade: numero(it.quantidade), meses: numero(it.meses), valor_unitario: numero(it.valor_unitario),
    valor_mensal: numero(it.valor_mensal), valor_total: numero(it.valor_total),
  }));
  const rel = (ia.relatorio ?? {}) as Relatorio;
  return {
    ...(ia as object),
    numero: numeroCompleto(f),
    pag_tr: String(ia.pag_tr ?? "").trim(),
    pag_desmembrado: f.pag_tipo === "PAG desmembrado" ? f.pag_desmembrado.trim() || null : null,
    licitacao: String(ia.licitacao ?? "").trim(),
    unidade: unidadeParaKit(u),
    contratada: { ...c, razao_social: f.empresa.trim(), cnpj: mascaraCnpj(f.cnpj) },
    itens,
    valor_total: numero(ia.valor_total),
    blocos: (ia.blocos ?? []) as Bloco[],
    local_data: String(ia.local_data ?? "").trim() || "MANAUS, DATA CONFORME ASSINATURA DIGITAL.",
    relatorio: { ...rel, valor_homologado: numero(rel.valor_homologado) },
    nota_empenho: (ia.nota_empenho && typeof ia.nota_empenho === "object" && Object.values(ia.nota_empenho as object).some((v) => v != null && v !== "")) ? ia.nota_empenho as NotaEmpenho : null,
  };
}

/** Nº, unidade, PAG desmembrado, empresa e CNPJ trocados no formulário depois da leitura: valem os do formulário */
export function aplicarFormulario(c: Contrato, f: FormularioContrato, u: UnidadeApoiada): Contrato {
  return { ...c, numero: numeroCompleto(f), pag_desmembrado: f.pag_tipo === "PAG desmembrado" ? f.pag_desmembrado.trim() || null : null,
    unidade: unidadeParaKit(u), contratada: { ...c.contratada, razao_social: f.empresa.trim(), cnpj: mascaraCnpj(f.cnpj) } };
}

// ── conferência ───────────────────────────────────────────────────────────────────────────────────────────────────
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
const fmt = (v: number, casas = 0) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: 2 });

/** Item mudado na conferência: refaz o mensal e o total, a soma do contrato e as células da tabela da Cláusula 1 */
export function atualizarItem(c: Contrato, i: number, mudar: Partial<ItemContrato>): Contrato {
  const itens = c.itens.map((it, k) => {
    if (k !== i) return it;
    const n = { ...it, ...mudar };
    const q = n.quantidade ?? 0, vu = n.valor_unitario ?? 0, m = n.meses ?? null;
    n.valor_mensal = m ? Math.round(q * vu * 100) / 100 : n.valor_mensal ?? null;
    n.valor_total = Math.round(q * vu * (m || 1) * 100) / 100;
    return n;
  });
  const total = Math.round(itens.reduce((s, it) => s + (it.valor_total ?? 0), 0) * 100) / 100;
  return { ...c, itens, valor_total: total, blocos: sincronizarTabela(c.blocos, itens, total) };
}

/** A tabela do objeto (ITEM | … | QTD | MESES | VALOR UNITÁRIO | VALOR MENSAL | VALOR TOTAL) com os valores dos itens */
export function sincronizarTabela(blocos: Bloco[], itens: ItemContrato[], total: number | null): Bloco[] {
  return blocos.map((b) => {
    if (b.tipo !== "tabela" || !b.colunas || !b.linhas) return b;
    const col = (rx: RegExp) => b.colunas!.findIndex((x) => rx.test(x));
    const iItem = col(/^item$/i), iQtd = col(/^(qtd|quant)/i), iMeses = col(/mes/i), iUnit = col(/unit/i), iMensal = col(/mensal/i), iTotal = col(/total/i);
    if (iItem < 0 || iTotal < 0) return b;
    const negrito = (s: string, v: string) => (/^\*\*.*\*\*$/.test(s.trim()) ? `**${v}**` : v);
    const linhas = b.linhas.map((l) => {
      const ehTotal = /valor total/i.test(l.join(" ")) && !itens.some((it) => l[iItem]?.replace(/\*/g, "").trim() === it.item);
      if (ehTotal) return l.map((x, k) => (k === iTotal && total != null ? negrito(x, brl(total)) : x));
      const it = itens.find((x) => l[iItem]?.replace(/\*/g, "").trim() === x.item);
      if (!it) return l;
      return l.map((x, k) => {
        if (k === iQtd && it.quantidade != null) return negrito(x, fmt(it.quantidade));
        if (k === iMeses && it.meses != null) return negrito(x, fmt(it.meses));
        if (k === iUnit && it.valor_unitario != null) return negrito(x, brl(it.valor_unitario));
        if (k === iMensal && it.valor_mensal != null) return negrito(x, brl(it.valor_mensal));
        if (k === iTotal && it.valor_total != null) return negrito(x, brl(it.valor_total));
        return x;
      });
    });
    return { ...b, linhas };
  });
}

/** Garantia: percentual lido do TR × valor total */
export function garantia(c: Contrato): { percentual: number; valor: number } | null {
  const p = numero(c.relatorio?.extraidos?.garantia_percentual);
  if (!p || c.valor_total == null) return null;
  return { percentual: p, valor: Math.round(c.valor_total * p) / 100 };
}

export const blocoDe = (c: Contrato, tipo: "reajuste" | "dotacao") => c.blocos.findIndex((b) => b.tipo === tipo);
export function mudarBloco(c: Contrato, i: number, mudar: Partial<Bloco>): Contrato {
  return { ...c, blocos: c.blocos.map((b, k) => (k === i ? { ...b, ...mudar } : b)) };
}

/** Dotação pela nota de empenho (Gestão/Unidade = gestão/UG emitente; ND + subelemento; PTRES; PI; nº) */
export function dotacaoDaNota(ne: NotaEmpenho): Partial<Bloco> {
  const nd = digitos(ne.natureza_despesa).slice(0, 6), sub = digitos(ne.subelemento).slice(0, 2);
  return {
    gestao_unidade: [String(ne.gestao ?? "").trim() || "00001", String(ne.ug_emitente ?? "").trim()].filter(Boolean).join("/"),
    fonte: String(ne.fonte ?? "").trim(), programa_trabalho: String(ne.ptres ?? "").trim(),
    natureza_despesa: nd, subelemento: sub, plano_interno: String(ne.plano_interno ?? "").trim(),
    nota_empenho: String(ne.numero ?? "").trim(), origem: "nota_empenho",
  };
}

/** Pendências em amarelo do contrato: as do relatório da IA e os [[…]] que sobraram (nº, cadastro, dotação…) */
export function pendenciasAmarelas(c: Contrato): { onde: string; o_que: string }[] {
  const lista = [...(c.relatorio?.pendencias ?? [])].map((p) => ({ onde: String(p.onde ?? ""), o_que: String(p.o_que ?? "") }));
  const ja = new Set(lista.map((p) => p.o_que.toLowerCase()));
  const add = (onde: string, o_que: string) => { if (!ja.has(o_que.toLowerCase())) { ja.add(o_que.toLowerCase()); lista.push({ onde, o_que }); } };
  const jaFala = (rx: RegExp) => lista.some((p) => rx.test(`${p.onde} ${p.o_que}`));
  if ((/\[\[/.test(c.numero) || !c.numero) && !jaFala(/n[º°o]\.? do contrato/i)) add("Título e cabeçalho", "nº do contrato");
  const u = c.unidade;
  for (const [v, nome] of [[u.nome, "nome da unidade"], [u.endereco, "endereço da unidade"], [u.cnpj, "CNPJ da unidade"], [u.ordenador.posto, "posto do Ordenador de Despesas"],
    [u.ordenador.nome, "nome do Ordenador de Despesas"], [u.ordenador.ato_nomeacao, "ato de nomeação do Ordenador"], [u.ordenador.publicacao, "publicação da nomeação"], [u.ordenador.matricula, "matrícula do Ordenador"]] as const) {
    if (!v) add("Preâmbulo (cadastro da unidade)", nome);
  }
  const dot = c.blocos.find((b) => b.tipo === "dotacao");
  if (dot && dot.origem !== "nota_empenho" && !jaFala(/dota[çc][ãa]o/i)) add("Dotação orçamentária", "dotação em amarelo: conferir com a nota de empenho");
  return lista;
}
