-- Sugestões e melhorias dos usuários do gapmn.app (pedido do Bruno, 07/12/2026).
-- Quem está logado escreve no campo do menu lateral; só ADMIN e DEV leem e marcam a situação (/app?vista=sugestoes).
-- Autor, setor, e-mail e data vêm do login (gatilho), não do navegador. Rodar no SQL Editor (não usar db push).

create table if not exists public.app_sugestoes (
  id              uuid primary key default gen_random_uuid(),
  criado_em       timestamptz not null default now(),
  autor_id        uuid default auth.uid(),
  autor_nome      text,
  autor_setor     text,
  autor_email     text,
  tela            text,
  texto           text not null check (char_length(btrim(texto)) between 3 and 4000),
  situacao        text not null default 'nova' check (situacao in ('nova', 'lida', 'em_andamento', 'feita', 'descartada')),
  atualizado_em   timestamptz,
  atualizado_por  text
);
create index if not exists app_sugestoes_criado_em on public.app_sugestoes (criado_em desc);

create or replace function public.app_sugestoes_autor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.autor_id := auth.uid();
  select p.nome_guerra, upper(p.setor) into new.autor_nome, new.autor_setor from public.profiles p where p.id = auth.uid();
  select u.email into new.autor_email from auth.users u where u.id = auth.uid();
  new.criado_em := now();
  new.situacao := 'nova';
  new.atualizado_em := null;
  new.atualizado_por := null;
  new.tela := left(new.tela, 60);
  return new;
end;
$$;

drop trigger if exists app_sugestoes_autor on public.app_sugestoes;
create trigger app_sugestoes_autor before insert on public.app_sugestoes
  for each row execute function public.app_sugestoes_autor();

alter table public.app_sugestoes enable row level security;

drop policy if exists "logado envia" on public.app_sugestoes;
create policy "logado envia" on public.app_sugestoes
  for insert to authenticated with check (autor_id = auth.uid());

drop policy if exists "admin e dev leem" on public.app_sugestoes;
create policy "admin e dev leem" on public.app_sugestoes
  for select to authenticated using (public.eh_admin_dev());

drop policy if exists "admin e dev marcam" on public.app_sugestoes;
create policy "admin e dev marcam" on public.app_sugestoes
  for update to authenticated using (public.eh_admin_dev()) with check (public.eh_admin_dev());

revoke all on public.app_sugestoes from anon;
grant select, insert, update on public.app_sugestoes to authenticated;
