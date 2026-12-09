// @ts-nocheck
/**
 * Edge Function: send-whatsapp
 * Envia mensagem de texto via Evolution API (WhatsApp).
 *
 * Deploy:
 *   supabase functions deploy send-whatsapp --no-verify-jwt
 *
 * Secrets (Supabase → Settings → Edge Functions → Secrets):
 *   EVOLUTION_API_URL      = https://sua-instancia.railway.app
 *   EVOLUTION_API_KEY      = sua-api-key
 *   EVOLUTION_INSTANCE     = nome-da-instancia
 *   WHATSAPP_DESTINO       = 5592999999999  (ou vários separados por vírgula)
 */

import { autorizar } from "../_shared/autorizacao.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  mensagem: string;
  numero?: string; // sobrescreve WHATSAPP_DESTINO se fornecido
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  // Só a chave de serviço ou a das rotinas (revisão de segurança, 09/12/2026)
  const quem = await autorizar(req);
  if (!quem.ok) return json({ ok: false, error: quem.erro }, quem.status);

  try {
    const { mensagem, numero }: Payload = await req.json();
    if (!mensagem) return json({ ok: false, error: "mensagem obrigatória" }, 400);

    const EVOLUTION_URL      = Deno.env.get("EVOLUTION_API_URL") ?? "";
    const EVOLUTION_KEY      = Deno.env.get("EVOLUTION_API_KEY") ?? "";
    const EVOLUTION_INSTANCE = Deno.env.get("EVOLUTION_INSTANCE") ?? "";
    const DESTINOS_ENV       = Deno.env.get("WHATSAPP_DESTINO") ?? "";

    if (!EVOLUTION_URL || !EVOLUTION_KEY || !EVOLUTION_INSTANCE) {
      return json({ ok: false, error: "Variáveis EVOLUTION_* não configuradas" }, 500);
    }

    // Suporta múltiplos destinatários separados por vírgula
    const numeros = numero
      ? [numero]
      : DESTINOS_ENV.split(",").map(n => n.trim()).filter(Boolean);

    if (!numeros.length) return json({ ok: false, error: "Nenhum número de destino configurado" }, 400);

    const resultados: Array<{ numero: string; ok: boolean; erro?: string }> = [];

    for (const num of numeros) {
      const resp = await fetch(
        `${EVOLUTION_URL}/message/sendText/${EVOLUTION_INSTANCE}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": EVOLUTION_KEY,
          },
          body: JSON.stringify({ number: num, text: mensagem }),
        }
      );

      const body = await resp.json().catch(() => ({}));
      resultados.push({
        numero: num,
        ok: resp.ok,
        erro: resp.ok ? undefined : JSON.stringify(body),
      });

      console.log(`[send-whatsapp] ${num} → ${resp.ok ? "✓" : "✗ " + JSON.stringify(body)}`);
    }

    const tudo_ok = resultados.every(r => r.ok);
    return json({ ok: tudo_ok, resultados }, tudo_ok ? 200 : 207);
  } catch (err) {
    console.error("[send-whatsapp] erro:", err);
    return json({ ok: false, error: String(err) }, 500);
  }
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}
