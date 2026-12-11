-- Encerramento, Rescisão e Conta Vinculada – rev4 da SCON (11/12/2026): o fiscal gera tudo e envia o subprocesso à SCON;
-- a SCON devolve, confere e conclui. Situações novas e, no banco, o que só a SCON (ADMIN e DEV) pode fazer:
-- devolver, conferir e concluir, e tirar a palavra MINUTA do Termo de Rescisão ("Aprovado pela CJU").
-- Rodar no SQL Editor do Supabase (depois da 20261211_contratos_procedimentos.sql).

alter table public.contratos_procedimentos drop constraint if exists contratos_procedimentos_situacao_check;
alter table public.contratos_procedimentos add constraint contratos_procedimentos_situacao_check
  check (situacao in ('rascunho', 'gerado', 'enviado_scon', 'devolvido', 'conferido', 'concluido'));

create or replace function public.procedimento_ao_salvar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.eh_scon_admin_dev() then
    if new.situacao in ('devolvido', 'conferido', 'concluido')
       and (tg_op = 'INSERT' or new.situacao is distinct from old.situacao) then
      raise exception 'Somente a Seção de Contratos devolve, confere ou conclui' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.aba = 'rescisao'
       and coalesce(new.dados #>> '{rescisao,minuta}', 'true') = 'false'
       and coalesce(old.dados #>> '{rescisao,minuta}', 'true') <> 'false' then
      raise exception 'Somente a Seção de Contratos marca o termo como aprovado pela CJU' using errcode = '42501';
    end if;
  end if;
  if auth.uid() is not null then
    new.atualizado_por := auth.uid();
    if tg_op = 'INSERT' then new.criado_por := coalesce(new.criado_por, auth.uid()); end if;
  end if;
  new.atualizado_em := now();
  return new;
end;
$$;

notify pgrst, 'reload schema';

select pg_get_constraintdef(oid) as situacoes from pg_constraint where conname = 'contratos_procedimentos_situacao_check';
