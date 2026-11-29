// Chamada ao motor do Gerar Contrato (função gerar-contrato no servidor, que fala com a API do Claude). A leitura vai
// por lote: a função cria o pedido e devolve o nº do lote; o site consulta a cada 15 s até a resposta ficar pronta
// (costuma levar poucos minutos). O nº do lote fica no rascunho, então dá para sair da tela e voltar depois.
// Se a resposta não for JSON válido, refaz 1 vez mandando o erro (§4.2 da especificação); se falhar de novo, o erro
// leva a resposta bruta para guardar no rascunho.
import { supabase } from "../../supabase";
import { extrairJson, type DocChave } from "./montar";

export interface PedidoMotor {
  formulario: Record<string, unknown>;
  unidade: Record<string, unknown>;
  textos: Partial<Record<DocChave, string>>;
}
export interface Correcao { erro: string; resposta: string }
export interface Pronto { texto: string; stop_reason: string | null; modelo: string; uso: Record<string, number | undefined> }
type Consulta = ({ situacao: "processando" } | ({ situacao: "pronto" } & Pronto) | { situacao: "erro"; erro: string }) & { criado_em?: string };

export class ErroMotor extends Error {
  constructor(msg: string, public respostaBruta: string | null = null) { super(msg); }
}

async function chamar<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("gerar-contrato", { body: corpo });
  if (error) {
    let msg = error.message;
    const ctx = (error as { context?: Response }).context;
    try { const j = ctx ? await ctx.json() : null; msg = j?.erro ?? j?.error ?? msg; } catch { /* sem corpo */ }
    if (ctx?.status === 403) msg = "Somente a Seção de Contratos (SCON) gera contratos.";
    throw new ErroMotor(msg);
  }
  if (data && typeof data === "object" && "erro" in data) throw new ErroMotor(String((data as { erro: unknown }).erro));
  return data as T;
}

/** Cria o pedido na API do Claude e devolve o nº do lote */
export async function iniciarLeitura(pedido: PedidoMotor, correcao?: Correcao): Promise<string> {
  const r = await chamar<{ lote: string }>({ acao: "iniciar", ...pedido, correcao });
  return r.lote;
}
export const cancelarLeitura = (lote: string) => chamar({ acao: "cancelar", lote }).catch(() => undefined);
export const consultarLeitura = (lote: string) => chamar<Consulta>({ acao: "consultar", lote });

const esperar = (ms: number, sinal?: AbortSignal) => new Promise<void>((ok, erro) => {
  const t = setTimeout(ok, ms);
  sinal?.addEventListener("abort", () => { clearTimeout(t); erro(new DOMException("parado", "AbortError")); }, { once: true });
});

/** Consulta o lote até ficar pronto */
export async function aguardarLeitura(lote: string, aoEsperar: (segundos: number) => void, sinal?: AbortSignal): Promise<Pronto> {
  const inicio = Date.now();
  for (;;) {
    const r = await consultarLeitura(lote);
    if (r.situacao === "pronto") return r;
    if (r.situacao === "erro") throw new ErroMotor(r.erro);
    aoEsperar(Math.round((Date.now() - (r.criado_em ? Math.min(Date.parse(r.criado_em), inicio) : inicio)) / 1000));
    await esperar(15_000, sinal);
  }
}

/** A resposta pronta virou JSON? Senão, o motivo (para a 2ª tentativa) */
export function conferirResposta(p: Pronto): { json: Record<string, unknown> } | { motivo: string; recusou: boolean } {
  if (p.stop_reason === "refusal") return { motivo: "A IA recusou montar este contrato (filtro de segurança). Confira os documentos e tente de novo.", recusou: true };
  if (p.stop_reason === "max_tokens") return { motivo: "a resposta foi cortada no limite de tamanho", recusou: false };
  try { return { json: extrairJson(p.texto) }; } catch (e) { return { motivo: e instanceof Error ? e.message : String(e), recusou: false }; }
}
