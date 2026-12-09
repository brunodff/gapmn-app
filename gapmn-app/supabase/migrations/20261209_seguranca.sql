-- Revisão de segurança do gapmn.app (09/12/2026). Rodar no SQL Editor (não usar db push), um bloco por vez.
-- Nenhum bloco apaga dados. Os robôs antigos que gravam com a chave anon (arp-bot, cnet-bot, robôs do SILOMS)
-- continuam funcionando: aqui só sai o que nenhum deles usa (apagar atas, ler inscrições de push, etc.).

-- ── 1. Cadastro: o papel nunca vem do formulário (itens 8 e 9) ──────────────────────────────────────────────
-- handle_new_user e handle_new_user_profile copiavam raw_user_meta_data->>'role': um cadastro feito direto
-- na API com {"role":"admin"} virava agente (is_agent) e podia alterar e apagar contratos_scon e processos.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, nome_guerra, unidade, avatar_key, role, approved)
  values (new.id, coalesce(new.email, ''),
          left(coalesce(new.raw_user_meta_data->>'nome_guerra', ''), 60),
          left(coalesce(new.raw_user_meta_data->>'unidade', ''), 80),
          left(coalesce(new.raw_user_meta_data->>'avatar_key', '7_homem'), 40),
          'user', false)
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.handle_new_user_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, nome_guerra, unidade, avatar_key, role, approved)
  values (new.id, coalesce(new.email, ''),
          left(coalesce(new.raw_user_meta_data->>'nome_guerra', ''), 60),
          left(coalesce(new.raw_user_meta_data->>'unidade', ''), 80),
          left(coalesce(new.raw_user_meta_data->>'avatar_key', '7_homem'), 40),
          'user', false)
  on conflict (id) do nothing;
  return new;
end $$;

-- Cadastro só com e-mail @fab.mil.br também no servidor (a página já pedia, mas a API aceitava qualquer um:
-- há contas teste.com e gapmn.com). Contas que já existem não são afetadas.
create or replace function public.cadastro_so_fab()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(coalesce(new.email, '')) !~ '@fab\.mil\.br$' then
    raise exception 'Cadastro só com e-mail institucional @fab.mil.br' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists cadastro_so_fab on auth.users;
create trigger cadastro_so_fab before insert on auth.users
  for each row execute function public.cadastro_so_fab();

-- ── 2. Atas: RLS ligado sem quebrar o arp-bot (itens 1 e 14) ────────────────────────────────────────────────
-- atas_gap_mn, itens_ata_gap_mn e compras_tr_gap_mn estavam SEM RLS e com DELETE/UPDATE/TRUNCATE para anon:
-- qualquer pessoa com a chave pública (está no site) podia apagar as atas. O arp-bot lê, insere e altera com a
-- chave anon; ninguém apaga com ela. Depois disto, apagar = só ADMIN/DEV/SLIC logado; sync-atas usa a chave de
-- serviço e não é afetada.
revoke truncate, trigger, references on public.atas_gap_mn, public.itens_ata_gap_mn, public.compras_tr_gap_mn from anon, authenticated;

alter table public.atas_gap_mn enable row level security;
drop policy if exists atas_ler on public.atas_gap_mn;
create policy atas_ler on public.atas_gap_mn for select to anon, authenticated using (true);
drop policy if exists atas_alterar_robo on public.atas_gap_mn;
create policy atas_alterar_robo on public.atas_gap_mn for update to anon, authenticated using (true) with check (true);
drop policy if exists mn_delete on public.atas_gap_mn;
create policy mn_delete on public.atas_gap_mn for delete to authenticated
  using ((select setor from public.profiles where id = auth.uid()) in ('ADMIN', 'DEV', 'SLIC'));
-- (mn_insert, mn_select e mn_update continuam)

alter table public.itens_ata_gap_mn enable row level security;
drop policy if exists itens_ata_ler on public.itens_ata_gap_mn;
create policy itens_ata_ler on public.itens_ata_gap_mn for select to anon, authenticated using (true);
drop policy if exists itens_ata_incluir on public.itens_ata_gap_mn;
create policy itens_ata_incluir on public.itens_ata_gap_mn for insert to anon, authenticated with check (true);
drop policy if exists itens_ata_alterar on public.itens_ata_gap_mn;
create policy itens_ata_alterar on public.itens_ata_gap_mn for update to anon, authenticated using (true) with check (true);
drop policy if exists itens_ata_apagar on public.itens_ata_gap_mn;
create policy itens_ata_apagar on public.itens_ata_gap_mn for delete to authenticated
  using ((select setor from public.profiles where id = auth.uid()) in ('ADMIN', 'DEV', 'SLIC'));

alter table public.compras_tr_gap_mn enable row level security;
drop policy if exists compras_tr_ler on public.compras_tr_gap_mn;
create policy compras_tr_ler on public.compras_tr_gap_mn for select to authenticated using (true);
drop policy if exists compras_tr_gravar on public.compras_tr_gap_mn;
create policy compras_tr_gravar on public.compras_tr_gap_mn for all to authenticated
  using ((select setor from public.profiles where id = auth.uid()) in ('ADMIN', 'DEV', 'SLIC'))
  with check ((select setor from public.profiles where id = auth.uid()) in ('ADMIN', 'DEV', 'SLIC'));

-- ── 3. Push: inscrições lidas por qualquer um (itens 2 e 14) ────────────────────────────────────────────────
-- "service_role_read_all" valia para todos (public): qualquer pessoa lia endpoint e chaves de todas as
-- inscrições e, com a chave VAPID privada que está no repositório, mandava push falso. A chave de serviço
-- ignora RLS: a send-push continua lendo tudo.
drop policy if exists service_role_read_all on public.push_subscriptions;

-- ── 4. Funções que a chave anon podia chamar (itens 1 e 14) ─────────────────────────────────────────────────
-- set_contrato_data_orcamento: qualquer pessoa trocava a data do orçamento de qualquer contrato (a base dos
-- reajustes). Fica só para quem está logado e é da SCON/SEO/SLIC/ADMIN/DEV.
create or replace function public.set_contrato_data_orcamento(p_id uuid, p_data_orcamento date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_agent() or public.eh_admin_dev()) then
    raise exception 'Sem permissão para alterar a data do orçamento' using errcode = '42501';
  end if;
  update public.contratos_scon set data_orcamento = p_data_orcamento where id = p_id;
end $$;
revoke execute on function public.set_contrato_data_orcamento(uuid, date) from anon, public;
grant execute on function public.set_contrato_data_orcamento(uuid, date) to authenticated, service_role;

-- notify_push: disparava push para todos a pedido de qualquer um
revoke execute on function public.notify_push(text) from anon, public;
grant execute on function public.notify_push(text) to authenticated, service_role;

-- ── 5. Dados usados nos documentos oficiais (itens 1 e 4) ───────────────────────────────────────────────────
-- Ordenador, ACI, endereço e CNPJ das OMs (apostilamento_unidades, aditivos_om) saem nos termos e pareceres.
-- A tela diz "configuração: ADMIN e DEV", mas o banco deixava qualquer usuário logado alterar.
drop policy if exists unidades_incluir on public.apostilamento_unidades;
create policy unidades_incluir on public.apostilamento_unidades for insert to authenticated with check (public.eh_scon_admin_dev());
drop policy if exists unidades_alterar on public.apostilamento_unidades;
create policy unidades_alterar on public.apostilamento_unidades for update to authenticated
  using (public.eh_scon_admin_dev()) with check (public.eh_scon_admin_dev());
drop policy if exists unidades_remover on public.apostilamento_unidades;
create policy unidades_remover on public.apostilamento_unidades for delete to authenticated using (public.eh_scon_admin_dev() and not padrao);

drop policy if exists "aditivos_om gravam" on public.aditivos_om;
create policy "aditivos_om gravam" on public.aditivos_om for insert to authenticated with check (public.eh_scon_admin_dev());
drop policy if exists "aditivos_om alteram" on public.aditivos_om;
create policy "aditivos_om alteram" on public.aditivos_om for update to authenticated
  using (public.eh_scon_admin_dev()) with check (public.eh_scon_admin_dev());

-- ── 6. Storage (item 14) ────────────────────────────────────────────────────────────────────────────────────
-- atas-docs: anon enviava e trocava arquivos (hospedar arquivo malicioso no domínio do Supabase do app, trocar
-- PDF de ata). Só o app envia, com login.
drop policy if exists atas_docs_insert on storage.objects;
create policy atas_docs_insert on storage.objects for insert to authenticated with check (bucket_id = 'atas-docs');
drop policy if exists atas_docs_update on storage.objects;
create policy atas_docs_update on storage.objects for update to authenticated using (bucket_id = 'atas-docs');

-- empenhos-pdf e contratos-docs: buckets públicos continuam abrindo pelo link (e-mails já enviados), mas a
-- LISTA de arquivos deixa de sair para quem não está logado.
drop policy if exists pdf_ne_public_read on storage.objects;
create policy pdf_ne_ler_logado on storage.objects for select to authenticated using (bucket_id = 'empenhos-pdf');
drop policy if exists contratos_docs_public_read on storage.objects;

-- contratos-docs: qualquer usuário logado apagava qualquer documento de contrato
drop policy if exists contratos_docs_delete on storage.objects;
create policy contratos_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'contratos-docs' and (public.is_agent() or public.eh_admin_dev()));
