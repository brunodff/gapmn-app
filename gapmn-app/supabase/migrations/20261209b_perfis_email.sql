-- Revisão de segurança (09/12/2026), segunda etapa: o e-mail dos usuários deixa de sair para qualquer usuário
-- logado (profiles_public_read deixava ler os 144 e-mails). Nome, setor, unidade e avatar continuam visíveis;
-- o e-mail só pela função perfis_com_email(), que só ADMIN e DEV executam (painel Administração do app).
-- Rodar em duas partes: a 1 antes de publicar o app; a 2 depois que o app novo estiver no ar.

-- ── Parte 1 ──
create or replace function public.perfis_com_email()
returns table (id uuid, nome_guerra text, email text, setor text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome_guerra, p.email, p.setor
    from public.profiles p
   where public.eh_admin_dev()
   order by p.nome_guerra
$$;
revoke execute on function public.perfis_com_email() from anon, public;
grant execute on function public.perfis_com_email() to authenticated, service_role;

-- ── Parte 2 ──
revoke select on public.profiles from anon, authenticated;
grant select (id, nome_guerra, unidade, avatar_key, role, created_at, approved, updated_at, setor) on public.profiles to authenticated;
notify pgrst, 'reload schema';
