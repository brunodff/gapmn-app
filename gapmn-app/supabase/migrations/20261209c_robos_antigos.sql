-- Revisão de segurança (09/12/2026), segunda etapa: tabelas dos robôs antigos graváveis com a chave anon.
-- Fecha só o que nenhum robô usa (conferido pelo código e pelas estatísticas do banco em 09/12):
--   • siloms_documentos_unidade e siloms_solicitacoes_anulacao: nunca receberam linha; nenhum código usa;
--   • silas_frases (Despachante SILOMS): lê e grava (POST/merge), nunca apagou — sai só o DELETE anônimo.
-- Continuam abertas por dependerem de robôs com a chave anon: cnet_propostas_gapmn (cnet-bot apaga e regrava),
-- cnet_propostas, cnet_grupos, siloms_solicitacoes, siloms_solicitacoes_empenho e siloms_ne_identificadores.

drop policy if exists escrita on public.siloms_documentos_unidade;
create policy escrita on public.siloms_documentos_unidade for all to authenticated using (public.eh_admin_dev()) with check (public.eh_admin_dev());

drop policy if exists escrita on public.siloms_solicitacoes_anulacao;
create policy escrita on public.siloms_solicitacoes_anulacao for all to authenticated using (public.eh_admin_dev()) with check (public.eh_admin_dev());

drop policy if exists silas_upsert on public.silas_frases;
create policy silas_incluir on public.silas_frases for insert to anon, authenticated with check (true);
create policy silas_alterar on public.silas_frases for update to anon, authenticated using (true) with check (true);
