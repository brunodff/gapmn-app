-- Encerramento, Rescisão e Conta Vinculada (pacote da SCON de 10/12/2026, rev3): rascunhos das três abas, no mesmo
-- modelo dos Termos Aditivos (o formulário inteiro em "dados" = o dados.json do kit; o andamento em "estado").
-- Mesmas regras da contratos_aditivos: qualquer usuário logado prepara (são os gestores que preenchem); apagar, só quem
-- criou ou SCON, ADMIN e DEV. "Salvo por" e as datas são gravados pelo banco.

create table if not exists public.contratos_procedimentos (
  id              uuid primary key default gen_random_uuid(),
  aba             text not null check (aba in ('encerramento', 'rescisao', 'conta_vinculada')),
  numero_contrato text not null,
  ugr             text,
  situacao        text not null default 'rascunho' check (situacao in ('rascunho', 'gerado', 'concluido')),
  versao          integer not null default 1,   -- quem salva confere a versão (não sobrescreve o trabalho de outro)
  dados           jsonb not null default '{}'::jsonb,
  estado          jsonb not null default '{}'::jsonb,
  criado_em       timestamptz not null default now(),
  criado_por      uuid default auth.uid(),
  criado_nome     text,
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid,
  atualizado_nome text
);
create index if not exists contratos_procedimentos_contrato_idx on public.contratos_procedimentos (numero_contrato, aba);
create index if not exists contratos_procedimentos_aba_idx on public.contratos_procedimentos (aba, atualizado_em desc);

alter table public.contratos_procedimentos enable row level security;
drop policy if exists "procedimentos leem" on public.contratos_procedimentos;
create policy "procedimentos leem" on public.contratos_procedimentos for select to authenticated using (true);
drop policy if exists "procedimentos criam" on public.contratos_procedimentos;
create policy "procedimentos criam" on public.contratos_procedimentos for insert to authenticated with check (true);
drop policy if exists "procedimentos editam" on public.contratos_procedimentos;
create policy "procedimentos editam" on public.contratos_procedimentos for update to authenticated using (true) with check (true);
drop policy if exists "procedimentos apagam" on public.contratos_procedimentos;
create policy "procedimentos apagam" on public.contratos_procedimentos for delete to authenticated using (
  criado_por = auth.uid() or public.eh_scon_admin_dev()
);
revoke all on public.contratos_procedimentos from anon;

create or replace function public.procedimento_ao_salvar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.atualizado_por := auth.uid();
    if tg_op = 'INSERT' then new.criado_por := coalesce(new.criado_por, auth.uid()); end if;
  end if;
  new.atualizado_em := now();
  return new;
end;
$$;
drop trigger if exists procedimento_ao_salvar on public.contratos_procedimentos;
create trigger procedimento_ao_salvar before insert or update on public.contratos_procedimentos
  for each row execute function public.procedimento_ao_salvar();

notify pgrst, 'reload schema';
