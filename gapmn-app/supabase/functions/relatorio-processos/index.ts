// @ts-nocheck
/**
 * Edge Function: relatorio-processos
 * Envia relatório ou notificação de processos licitatórios via WhatsApp.
 *
 * Deploy:
 *   supabase functions deploy relatorio-processos --no-verify-jwt
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { autorizar } from "../_shared/autorizacao.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function dataHoje(): string {
  return new Date().toLocaleDateString("pt-BR", {
    timeZone: "America/Manaus",
    weekday: "long", day: "2-digit", month: "2-digit", year: "numeric",
  });
}

function diasAtras(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

function emoji(status: string): string {
  const s = (status ?? "").toLowerCase();
  if (s.includes("homolog") || s.includes("concluí")) return "✅";
  if (s.includes("suspen") || s.includes("cancel"))   return "🚫";
  if (s.includes("aberto") || s.includes("andamento")) return "🔄";
  if (s.includes("aguard"))                            return "⏳";
  return "📋";
}

function truncar(s: string, max = 55): string {
  if (!s) return "—";
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

// ── Relatório diário ──────────────────────────────────────────────────────────

function buildRelatorio(processos: any[], controles: any[]): string {
  const ctrlMap = new Map(controles.map(c => [c.processo_id ?? c.id, c]));

  const emAndamento = processos.filter(p => {
    const s = (ctrlMap.get(p.id)?.status_livre ?? "").toLowerCase();
    return !s.includes("homolog") && !s.includes("cancel") && !s.includes("concluí") && !s.includes("encerr");
  });

  const homologRecente = processos.filter(p => {
    const ctrl = ctrlMap.get(p.id);
    const s    = (ctrl?.status_livre ?? "").toLowerCase();
    const upd  = ctrl?.updated_at ?? ctrl?.created_at ?? "";
    const seteDiasAtras = new Date(Date.now() - 7 * 86400000).toISOString();
    return (s.includes("homolog") || s.includes("concluí")) && upd >= seteDiasAtras;
  });

  let msg = `📊 *Relatório de Processos Licitatórios*\n`;
  msg    += `🗓️ ${dataHoje()}\n`;
  msg    += `━━━━━━━━━━━━━━━━━━━━\n\n`;

  // Resumo numérico
  msg += `📌 *Resumo:*\n`;
  msg += `• Em andamento: *${emAndamento.length}*\n`;
  msg += `• Homologados (últimos 7 dias): *${homologRecente.length}*\n`;
  msg += `• Total cadastrado: ${processos.length}\n\n`;

  // Processos em andamento
  if (emAndamento.length > 0) {
    msg += `━━━━━━━━━━━━━━━━━━━━\n`;
    msg += `🔄 *Em Andamento (${emAndamento.length}):*\n\n`;
    for (const p of emAndamento.slice(0, 8)) {
      const ctrl   = ctrlMap.get(p.id);
      const status = ctrl?.status_livre ?? "Sem status";
      const om     = ctrl?.om ? ` · ${ctrl.om}` : "";
      const numero = p.numero_processo ?? p.numero ?? p.nup ?? "S/N";
      msg += `${emoji(status)} *${numero}*${om}\n`;
      msg += `  ↳ ${truncar(p.objeto ?? p.descricao ?? "Sem descrição")}\n`;
      msg += `  Status: _${status}_\n\n`;
    }
    if (emAndamento.length > 8) {
      msg += `  _...e mais ${emAndamento.length - 8} processo(s)_\n\n`;
    }
  } else {
    msg += `━━━━━━━━━━━━━━━━━━━━\n`;
    msg += `🔄 *Em Andamento:* nenhum\n\n`;
  }

  // Homologados recentemente
  if (homologRecente.length > 0) {
    msg += `━━━━━━━━━━━━━━━━━━━━\n`;
    msg += `✅ *Homologados (últimos 7 dias):*\n\n`;
    for (const p of homologRecente) {
      const ctrl   = ctrlMap.get(p.id);
      const numero = p.numero_processo ?? p.numero ?? p.nup ?? "S/N";
      msg += `✅ *${numero}*\n`;
      msg += `  ↳ ${truncar(p.objeto ?? p.descricao ?? "Sem descrição")}\n`;
      if (ctrl?.pag) msg += `  PAG: ${ctrl.pag}\n`;
      msg += `\n`;
    }
  }

  msg += `━━━━━━━━━━━━━━━━━━━━\n`;
  msg += `_Sistema GAPMN · Relatório automático_`;

  return msg;
}

// ── Notificação em tempo real ─────────────────────────────────────────────────

function buildNotif(record: any, old_record?: any): string | null {
  if (old_record && old_record.status_livre === record.status_livre) return null;

  const numero = record.numero_processo ?? record.numero ?? record.nup ?? "S/N";
  const status = record.status_livre ?? "—";
  const om     = record.om ?? "";
  const pag    = record.pag ?? "";

  let msg = `${emoji(status)} *Processo Atualizado*\n`;
  msg    += `━━━━━━━━━━━━━━━━━━━━\n`;
  msg    += `*Processo:* ${numero}\n`;
  msg    += `*Novo status:* _${status}_\n`;
  if (old_record?.status_livre) msg += `*Anterior:* _${old_record.status_livre}_\n`;
  if (om)  msg += `*OM:* ${om}\n`;
  if (pag) msg += `*PAG:* ${pag}\n`;
  msg    += `🕐 ${dataHoje()}\n`;
  msg    += `━━━━━━━━━━━━━━━━━━━━\n`;
  msg    += `_Sistema GAPMN_`;

  return msg;
}

// ── Envia para todos os destinatários ativos ──────────────────────────────────

async function enviarParaDestintatarios(supa: any, mensagem: string, tipo: string) {
  const { data: destinatarios } = await supa
    .from("whatsapp_destinatarios")
    .select("numero, nome")
    .eq("ativo", true)
    .contains("tipos", [tipo]);

  if (!destinatarios?.length) {
    console.log("[relatorio-processos] Nenhum destinatário ativo para tipo:", tipo);
    return;
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  for (const dest of destinatarios) {
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/send-whatsapp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${SERVICE_KEY}`,
      },
      body: JSON.stringify({ mensagem, numero: dest.numero }),
    });
    const body = await resp.json().catch(() => ({}));
    console.log(`[relatorio-processos] → ${dest.nome} (${dest.numero}):`, resp.status, body);
  }
}

// ── Handler ───────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  // Só a chave de serviço ou a das rotinas (revisão de segurança, 09/12/2026)
  const quem = await autorizar(req);
  if (!quem.ok) return json({ ok: false, error: quem.erro }, quem.status);

  try {
    const payload = await req.json();
    const tipo: string = payload.tipo ?? "RELATORIO_DIARIO";

    const supa = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ── Notificação em tempo real ─────────────────────────────────────────────
    if (tipo === "PROCESSO_ATUALIZADO" || payload.type === "UPDATE" || payload.type === "INSERT") {
      const record     = payload.record     ?? payload;
      const old_record = payload.old_record ?? undefined;
      const msg = buildNotif(record, old_record);
      if (!msg) return json({ ok: true, skipped: "status não mudou" });
      await enviarParaDestintatarios(supa, msg, "PROCESSOS");
      return json({ ok: true, tipo: "PROCESSO_ATUALIZADO" });
    }

    // ── Relatório diário ──────────────────────────────────────────────────────
    const [{ data: processos, error: e1 }, { data: controles, error: e2 }] = await Promise.all([
      supa.from("processos_licitatorios").select("*").order("created_at", { ascending: false }),
      supa.from("processo_controle").select("*"),
    ]);

    if (e1) throw new Error("Erro ao buscar processos: " + e1.message);

    const msg = buildRelatorio(processos ?? [], controles ?? []);
    await enviarParaDestintatarios(supa, msg, "PROCESSOS");

    return json({ ok: true, tipo: "RELATORIO_DIARIO", total: processos?.length ?? 0 });
  } catch (err) {
    console.error("[relatorio-processos] erro:", err);
    return json({ ok: false, error: String(err) }, 500);
  }
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}
