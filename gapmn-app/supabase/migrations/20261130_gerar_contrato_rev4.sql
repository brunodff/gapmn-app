-- Gerar Contrato, rev4 da SCON (30/11/2026): SEM IA. O kit lê os documentos e monta o contrato por regras fixas, no
-- navegador. O rascunho passa a guardar o que o kit leu (extraidos, para gerar de novo sem reler os PDFs) e só as
-- correções que a SCON fez na conferência (campos_editados). As colunas da leitura por IA (lote, tentativa,
-- resposta_bruta) ficam sem uso.
alter table public.contratos_gerados add column if not exists extraidos jsonb;
alter table public.contratos_gerados add column if not exists campos_editados jsonb;

select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'contratos_gerados' and column_name in ('extraidos', 'campos_editados');
