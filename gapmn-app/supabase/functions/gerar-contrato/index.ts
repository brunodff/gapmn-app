// @ts-nocheck
/**
 * Edge Function: gerar-contrato
 * Motor da aba Contratos › Gerar Contrato (pedido do Chefe da SCON, 27/11/2026). Recebe o formulário, o registro da
 * unidade que assina (cadastro de unidades apoiadas) e o texto do TR, da minuta, da homologação, da proposta e, se
 * houver, da nota de empenho, já extraídos no navegador. A API do Claude monta o contrato.json do kit da SCON com
 * system = prompt_motor.md (a partir do "---") + catálogo de naturezas de despesa (kit.ts, gerado pelo
 * scripts/contratos/importar_kit_contrato.mjs). A chave fica aqui, nunca no navegador.
 *
 * Por lote (Message Batches), não numa chamada só: o contrato tem ~160 blocos (~12 mil tokens de saída) e a função
 * deste projeto é cortada aos ~150 s (medido em 29/11/2026), antes de a IA terminar. O lote não tem esse limite,
 * custa metade e a resposta fica guardada na Anthropic por 29 dias.
 *   {acao:"iniciar", formulario, unidade, textos, correcao?} → {lote}
 *   {acao:"consultar", lote} → {situacao:"processando"} | {situacao:"pronto", texto, stop_reason, modelo, uso} | {situacao:"erro", erro}
 *   {acao:"cancelar", lote} → {ok}
 * Só SCON, ADMIN e DEV (public.eh_scon_admin_dev): os demais recebem 403. A chave de serviço também passa (testes).
 *
 * Deploy: supabase functions deploy gerar-contrato --use-api     Secret: ANTHROPIC_API_KEY
 */
import Anthropic from "npm:@anthropic-ai/sdk@1.8.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { CATALOGO_ND, KIT_VERSAO, PROMPT_MOTOR } from "./kit.ts";

const MODELO = Deno.env.get("GERAR_CONTRATO_MODELO") ?? "claude-opus-5-5";
const ESFORCO = Deno.env.get("GERAR_CONTRATO_ESFORCO") ?? "high";
const LIMITE_TEXTO = 1_500_000; // caracteres somados dos documentos (~400 mil tokens)
const SYSTEM = `${PROMPT_MOTOR.trim()}\n\n=== CATALOGO ND ===\n${CATALOGO_ND.trim()}`;
const DOCUMENTOS = [["tr", "TR"], ["minuta", "MINUTA"], ["homologacao", "HOMOLOGACAO"], ["proposta", "PROPOSTA"], ["nota_empenho", "NOTA DE EMPENHO"]];

const json = (corpo, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Mensagem do usuário na ordem do prompt do kit: formulário, unidade, TR, minuta, homologação, proposta e NE */
function mensagemUsuario(formulario, unidade, textos) {
  const partes = [
    `Dados do formulário (JSON):\n${JSON.stringify(formulario, null, 1)}`,
    `Registro da unidade que assina, tirado do cadastro (só para contexto):\n${JSON.stringify(unidade, null, 1)}`,
  ];
  for (const [k, rotulo] of DOCUMENTOS) {
    const t = String(textos?.[k] ?? "").trim();
    if (t) partes.push(`=== ${rotulo} ===\n${t}`);
  }
  return partes.join("\n\n");
}

function mensagemErro(e) {
  if (e instanceof Anthropic.AuthenticationError) return `A chave da API do Claude no servidor foi recusada (secret ANTHROPIC_API_KEY): ${e.message}`;
  if (e instanceof Anthropic.PermissionDeniedError) return "A chave da API do Claude não tem acesso a este modelo ou ao lote.";
  if (e instanceof Anthropic.NotFoundError) return "O pedido não foi encontrado na API do Claude (lote expirado ou de outra chave).";
  if (e instanceof Anthropic.RateLimitError) return "Limite de uso da API do Claude atingido: tente de novo em alguns minutos.";
  if (e instanceof Anthropic.BadRequestError) return `A API do Claude recusou o pedido: ${e.message}`;
  if (e instanceof Anthropic.APIConnectionError) return "Sem conexão com a API do Claude: tente de novo.";
  if (e instanceof Anthropic.APIError) return e.status === 529 ? "A API do Claude está sobrecarregada: tente de novo em alguns minutos." : `Erro da API do Claude (${e.status ?? "?"}): ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}

/** Chave de serviço (testes): JWT com role service_role que a API de administração do Auth aceita */
async function ehChaveDeServico(token) {
  try {
    const carga = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (carga?.role !== "service_role") return false;
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/admin/users?per_page=1`, { headers: { apikey: token, Authorization: `Bearer ${token}` } });
    await r.body?.cancel();
    return r.ok;
  } catch {
    return false;
  }
}

function pedido(formulario, unidade, textos, correcao) {
  const messages = [{ role: "user", content: [{ type: "text", text: mensagemUsuario(formulario, unidade, textos), cache_control: { type: "ephemeral" } }] }];
  // 2ª tentativa (a 1ª não deu JSON válido): a resposta anterior e o erro, para a IA corrigir
  if (correcao?.erro) {
    const anterior = String(correcao.resposta ?? "").trim().slice(0, 300_000);
    if (anterior) messages.push({ role: "assistant", content: anterior });
    messages.push({ role: "user", content: `A resposta anterior não pôde ser usada: ${String(correcao.erro).slice(0, 2000)}\nDevolva de novo o contrato completo: somente o objeto JSON válido, no formato pedido, sem texto antes ou depois.` });
  }
  return {
    model: MODELO,
    max_tokens: 64000,
    thinking: { type: "adaptive" },
    output_config: { effort: ESFORCO },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);

  // só SCON, ADMIN e DEV (a mesma regra dos termos da SCON); a chave de serviço passa para os testes
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!(await ehChaveDeServico(token))) {
    const sb = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: auth } } });
    const { data: quem } = await sb.auth.getUser(token);
    if (!quem?.user) return json({ erro: "login necessário" }, 401);
    const { data: scon, error } = await sb.rpc("eh_scon_admin_dev");
    if (error || scon !== true) return json({ erro: "Somente a Seção de Contratos (SCON) gera contratos." }, 403);
  }
  const chave = Deno.env.get("ANTHROPIC_API_KEY");
  if (!chave) return json({ erro: "falta o secret ANTHROPIC_API_KEY no servidor" }, 500);

  let corpo;
  try { corpo = await req.json(); } catch { return json({ erro: "corpo inválido (JSON)" }, 400); }
  const client = new Anthropic({ apiKey: chave, maxRetries: 2 });

  try {
    if (corpo?.acao === "iniciar") {
      const { formulario, unidade, textos, correcao } = corpo;
      if (!formulario || !unidade || !textos) return json({ erro: "faltam o formulário, a unidade ou os textos dos documentos" }, 400);
      for (const [k, rotulo] of DOCUMENTOS.slice(0, 4)) {
        if (!String(textos[k] ?? "").trim()) return json({ erro: `falta o texto do documento: ${rotulo}` }, 400);
      }
      const tamanho = DOCUMENTOS.reduce((s, [k]) => s + String(textos[k] ?? "").length, 0);
      if (tamanho > LIMITE_TEXTO) return json({ erro: `Os documentos somam ${tamanho.toLocaleString("pt-BR")} caracteres (limite ${LIMITE_TEXTO.toLocaleString("pt-BR")}).` }, 413);
      const lote = await client.messages.batches.create({ requests: [{ custom_id: "contrato", params: pedido(formulario, unidade, textos, correcao) }] });
      console.log(JSON.stringify({ gerar_contrato: "iniciar", kit: KIT_VERSAO, lote: lote.id, caracteres: tamanho, correcao: !!correcao?.erro }));
      return json({ lote: lote.id, modelo: MODELO });
    }

    const loteId = String(corpo?.lote ?? "");
    if (!/^msgbatch_[A-Za-z0-9]+$/.test(loteId)) return json({ erro: "lote inválido" }, 400);

    if (corpo?.acao === "cancelar") {
      await client.messages.batches.cancel(loteId);
      return json({ ok: true });
    }

    if (corpo?.acao === "consultar") {
      const lote = await client.messages.batches.retrieve(loteId);
      if (lote.processing_status !== "ended") return json({ situacao: "processando", criado_em: lote.created_at });
      for await (const r of await client.messages.batches.results(loteId)) {
        if (r.custom_id !== "contrato") continue;
        if (r.result.type === "succeeded") {
          const m = r.result.message;
          const texto = (m.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("");
          const u = m.usage ?? {};
          const uso = { entrada: u.input_tokens, cache_lido: u.cache_read_input_tokens, cache_gravado: u.cache_creation_input_tokens, saida: u.output_tokens };
          console.log(JSON.stringify({ gerar_contrato: "pronto", lote: loteId, modelo: m.model, stop: m.stop_reason, ...uso }));
          return json({ situacao: "pronto", texto, stop_reason: m.stop_reason, modelo: m.model, uso, criado_em: lote.created_at, terminado_em: lote.ended_at });
        }
        if (r.result.type === "errored") {
          const e = r.result.error?.error ?? r.result.error ?? {};
          return json({ situacao: "erro", erro: `A API do Claude não processou o pedido (${e.type ?? "erro"}): ${e.message ?? ""}`.trim() });
        }
        return json({ situacao: "erro", erro: r.result.type === "expired" ? "O pedido expirou na fila da API do Claude (24 h): leia os documentos de novo." : "O pedido foi cancelado." });
      }
      return json({ situacao: "erro", erro: "O lote terminou sem resultado." });
    }
    return json({ erro: "ação desconhecida (use iniciar, consultar ou cancelar)" }, 400);
  } catch (e) {
    console.error("gerar-contrato:", mensagemErro(e));
    return json({ erro: mensagemErro(e) }, 502);
  }
});
