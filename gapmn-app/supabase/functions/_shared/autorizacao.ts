// Quem pode chamar uma Edge Function que manda e-mail, push ou mensagem (revisão de segurança de 09/12/2026).
// O verify_jwt sozinho não protege: a chave anon é pública (está no site) e também é um JWT válido. Aqui só passam:
//   • a chave de serviço (outras funções); a rotina do relatório diário usa a chave antiga, guardada no segredo
//     SUPABASESERVICE_ROLE_KEY — vale também;
//   • a chave das rotinas agendadas (cabeçalho x-sync-key = SYNC_PROCESSOS_KEY), a mesma das sincronizações;
//   • um usuário logado de um dos setores permitidos.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export type Quem = { ok: true; servico: boolean; usuarioId: string | null } | { ok: false; status: number; erro: string };

export async function autorizar(req: Request, setores: string[] = []): Promise<Quem> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const chavesServico = [servico, Deno.env.get("SUPABASESERVICE_ROLE_KEY") ?? ""].filter((k) => k.length >= 20);
  if (token && chavesServico.includes(token)) return { ok: true, servico: true, usuarioId: null };
  const sync = Deno.env.get("SYNC_PROCESSOS_KEY") ?? "";
  if (sync.length >= 20 && req.headers.get("x-sync-key") === sync) return { ok: true, servico: true, usuarioId: null };
  if (!token) return { ok: false, status: 401, erro: "sem credencial" };
  if (!setores.length) return { ok: false, status: 403, erro: "só as rotinas do sistema chamam esta função" };
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, servico);
  const { data } = await admin.auth.getUser(token);
  if (!data?.user) return { ok: false, status: 401, erro: "login inválido" };
  const { data: perfil } = await admin.from("profiles").select("setor").eq("id", data.user.id).maybeSingle();
  const setor = String(perfil?.setor ?? "").toUpperCase();
  if (!setores.includes(setor)) return { ok: false, status: 403, erro: "o seu setor não pode usar esta função" };
  return { ok: true, servico: false, usuarioId: data.user.id };
}
