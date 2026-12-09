import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { autorizar } from "../_shared/autorizacao.ts";

/**
 * email-confirmation-notify
 *
 * Fluxo:
 * - Recebe POST de webhook do DB (auth.users UPDATE)
 * - Detecta transição: email_confirmed_at null -> not null
 * - Garante profile (approved=false)
 * - Cria token de aprovação
 * - Envia e-mail para admins com links Approve/Reject
 * - Endpoint GET /admin-approval finaliza (approve/reject)
 */

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") || "onboarding@resend.dev";
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const BRAND_NAME = Deno.env.get("BRAND_NAME") || "GAP-MN";
const TIMEZONE = Deno.env.get("TIMEZONE") || "America/Manaus";

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// base pública da função (sempre /functions/v1/)
const FN_PUBLIC_BASE = `${SUPABASE_URL.replace(/\/$/, "")}/functions/v1/email-confirmation-notify`;

function htmlPage(title: string, bodyHtml: string) {
  return new Response(
    `<!doctype html>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  :root { color-scheme: light dark; }
  body{font-family:system-ui;margin:40px;max-width:760px;line-height:1.5}
  .btn{display:inline-block;padding:.6rem 1rem;border-radius:10px;text-decoration:none;border:1px solid currentColor;margin-right:10px}
  code{background:rgba(0,0,0,.06);padding:2px 6px;border-radius:6px}
</style>
<h1>${title}</h1>
${bodyHtml}`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

async function sendResend(to: string[], subject: string, html: string) {
  if (!RESEND_API_KEY) {
    console.warn("RESEND_API_KEY ausente; não enviando e-mail.");
    return;
  }
  if (!to.length) {
    console.warn("ADMIN_EMAILS vazio; não enviando e-mail.");
    return;
  }

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${BRAND_NAME} <${FROM_EMAIL}>`,
      to,
      subject,
      html,
    }),
  });

  if (!r.ok) {
    const txt = await r.text();
    console.error("Resend error:", txt);
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // ===== 1) Clique do Admin (Approve/Reject) =====
  if (url.pathname.endsWith("/admin-approval")) {
    const token = url.searchParams.get("token") ?? "";
    const action = url.searchParams.get("action") ?? "";

    if (!token || !["approve", "reject"].includes(action)) {
      return htmlPage("Link inválido", "<p>Parâmetros ausentes ou ação inválida.</p>");
    }

    const { data: tok, error: tokErr } = await sb
      .from("approval_tokens")
      .select("id,user_id,expires_at,used_at")
      .eq("id", token)
      .maybeSingle();

    if (tokErr || !tok) return htmlPage("Token inválido", "<p>Token não encontrado.</p>");
    if (tok.used_at) return htmlPage("Token já usado", "<p>Este link já foi utilizado.</p>");
    if (new Date(tok.expires_at) < new Date())
      return htmlPage("Token expirado", "<p>Gere um novo token.</p>");

    if (action === "approve") {
      // Aprova: seta approved=true. Se profile não existir, cria.
      const { error: upErr, count } = await sb
        .from("profiles")
        .update({ approved: true })
        .eq("id", tok.user_id)
        .select("id", { count: "exact", head: true });

      if (upErr) return htmlPage("Erro", "<p>Não foi possível aprovar.</p>");

      if (!count || count === 0) {
        const { data: u } = await sb.auth.admin.getUserById(tok.user_id).catch(() => ({ data: null as any }));
        const email = u?.user?.email ?? null;

        const { error: upsertErr } = await sb
          .from("profiles")
          .upsert({ id: tok.user_id, email, approved: true }, { onConflict: "id" });

        if (upsertErr) {
          return htmlPage(
            "Erro",
            "<p>Não há linha correspondente em <code>public.profiles</code> e o upsert falhou.</p>"
          );
        }
      }
    } else {
      // reject: opcional (por enquanto só marca token como usado)
      // Você poderia deletar o usuário:
      // await sb.auth.admin.deleteUser(tok.user_id);
    }

    await sb
      .from("approval_tokens")
      .update({ used_at: new Date().toISOString() })
      .eq("id", token);

    return htmlPage(
      action === "approve" ? "Usuário aprovado" : "Usuário rejeitado",
      "<p>Operação concluída. Pode fechar esta página.</p>"
    );
  }

  // ===== 2) Webhook do DB (auth.users UPDATE) =====
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  // O webhook só vale vindo do banco (chave de serviço): a chave anon também passa no verify_jwt
  // (revisão de segurança, 09/12/2026). O link de aprovação acima continua protegido pelo token.
  const quem = await autorizar(req);
  if (!quem.ok) return new Response(JSON.stringify({ error: quem.erro }), { status: quem.status });
  const body = await req.json().catch(() => ({}));
  const type = body?.type;
  const table = body?.table;
  const schema = body?.schema;
  const rec = body?.record;
  const old = body?.old_record;

  // Só processa UPDATE auth.users
  if (type !== "UPDATE" || table !== "users" || schema !== "auth" || !rec || !old) {
    return new Response(JSON.stringify({ ok: true, ignored: true }), { status: 200 });
  }

  const becameConfirmed = old.email_confirmed_at === null && rec.email_confirmed_at !== null;
  if (!becameConfirmed) {
    return new Response(JSON.stringify({ ok: true, ignored: "no confirm transition" }), { status: 200 });
  }

  // Garante profile (approved=false)
  await sb.from("profiles").upsert(
    { id: rec.id, email: rec.email, approved: false },
    { onConflict: "id" }
  );

  // Cria token de aprovação
  const { data: tokenRow, error: tokErr } = await sb
    .from("approval_tokens")
    .insert({ user_id: rec.id })
    .select("id")
    .single();

  if (tokErr || !tokenRow) {
    console.error("token error", tokErr);
    return new Response(JSON.stringify({ ok: true, warn: "token_failed" }), { status: 200 });
  }

  const approveUrl = `${FN_PUBLIC_BASE}/admin-approval?token=${tokenRow.id}&action=approve`;
  const rejectUrl = `${FN_PUBLIC_BASE}/admin-approval?token=${tokenRow.id}&action=reject`;

  const confirmedAtLocal = new Date(rec.email_confirmed_at).toLocaleString("pt-BR", {
    timeZone: TIMEZONE,
  });

  const subject = `GAP-MN | Novo usuário confirmou: ${rec.email}`;
  const html = `
    <h2>Novo usuário confirmou o e-mail</h2>
    <ul>
      <li><b>Email:</b> ${rec.email}</li>
      <li><b>User ID:</b> ${rec.id}</li>
      <li><b>Confirmado em:</b> ${confirmedAtLocal}</li>
    </ul>
    <p>Deseja liberar o acesso ao aplicativo?</p>
    <p>
      <a class="btn" href="${approveUrl}">✅ Aprovar</a>
      <a class="btn" href="${rejectUrl}">❌ Recusar</a>
    </p>
  `;

  await sendResend(ADMIN_EMAILS, subject, html);

  return new Response(JSON.stringify({ ok: true }), { status: 200 });
});
