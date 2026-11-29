-- Gerar Contrato (Contratos › Gerar Contrato; pedido do Chefe da SCON, 27/11/2026, pacote rev3).
-- 1. O cadastro de unidades apoiadas continua ÚNICO (apostilamento_unidades, o mesmo de Reajustes e Termos Aditivos)
--    e ganha o sufixo do nº do contrato (ex.: GAPMN-DACTAIV). "conferir: true" do pacote = rascunho (sai o aviso
--    amarelo até alguém salvar a unidade).
-- 2. Rascunhos do Gerar Contrato (formulário, textos extraídos, contrato.json, alertas e o .docx no depósito), só para
--    SCON, ADMIN e DEV: quem não é SCON não lê nem grava, então a regra vale no servidor e não só no botão.
-- 3. Carga inicial do pacote (kit/unidades_apoiadas_inicial.json) SÓ no que estiver vazio; nada já salvo muda.
--    Nomes, matrículas e atos dos Ordenadores não ficam aqui (repositório público): vão direto ao banco.

-- ── 1. Sufixo do nº do contrato ────────────────────────────────────────────────────────────────────────────────
alter table public.apostilamento_unidades add column if not exists sufixo_numero_contrato text;

-- ── 2. Rascunhos ───────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.contratos_gerados (
  id               uuid primary key default gen_random_uuid(),
  numero           text,                 -- 013/GAPMN-DACTAIV/2026
  empresa          text,
  cnpj             text,
  unidade_sigla    text,
  pag_tr           text,                 -- §7 da especificação: ligação futura com Reajustes e Termos Aditivos
  pag_desmembrado  text,
  data_orcamento   text,
  indice           text,
  situacao         text not null default 'lendo',
  formulario       jsonb not null default '{}'::jsonb,
  textos           jsonb not null default '{}'::jsonb,   -- texto extraído de cada documento
  contrato         jsonb,                                 -- contrato.json (com as correções da conferência)
  resultado        jsonb,                                 -- erros e alertas da última conferência
  resposta_bruta   text,                                  -- resposta da IA que não virou JSON (para análise)
  docx_path        text,                                  -- caminho no depósito contratos-gerados
  criado_por       uuid default auth.uid(),
  criado_nome      text,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now(),
  atualizado_nome  text
);
-- a leitura vai por lote na API do Claude (a função é cortada aos ~150 s): o nº do lote fica aqui até a resposta chegar
alter table public.contratos_gerados add column if not exists lote text;
alter table public.contratos_gerados add column if not exists tentativa integer not null default 1;
alter table public.contratos_gerados drop constraint if exists contratos_gerados_situacao_check;
alter table public.contratos_gerados add constraint contratos_gerados_situacao_check check (situacao in ('lendo', 'lido', 'gerado', 'erro'));
create index if not exists contratos_gerados_recentes on public.contratos_gerados (atualizado_em desc);
alter table public.contratos_gerados enable row level security;
drop policy if exists contratos_gerados_ler on public.contratos_gerados;
drop policy if exists contratos_gerados_incluir on public.contratos_gerados;
drop policy if exists contratos_gerados_alterar on public.contratos_gerados;
drop policy if exists contratos_gerados_remover on public.contratos_gerados;
create policy contratos_gerados_ler on public.contratos_gerados for select to authenticated using (public.eh_scon_admin_dev());
create policy contratos_gerados_incluir on public.contratos_gerados for insert to authenticated with check (public.eh_scon_admin_dev());
create policy contratos_gerados_alterar on public.contratos_gerados for update to authenticated using (public.eh_scon_admin_dev()) with check (public.eh_scon_admin_dev());
create policy contratos_gerados_remover on public.contratos_gerados for delete to authenticated using (public.eh_scon_admin_dev());

-- o .docx gerado: <id do rascunho>/<nome do arquivo>.docx
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contratos-gerados', 'contratos-gerados', false, 10485760,
        array['application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists contratos_gerados_docs_ler on storage.objects;
drop policy if exists contratos_gerados_docs_enviar on storage.objects;
drop policy if exists contratos_gerados_docs_trocar on storage.objects;
drop policy if exists contratos_gerados_docs_apagar on storage.objects;
create policy contratos_gerados_docs_ler on storage.objects for select to authenticated
  using (bucket_id = 'contratos-gerados' and public.eh_scon_admin_dev());
create policy contratos_gerados_docs_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'contratos-gerados' and public.eh_scon_admin_dev() and name ~ '^[0-9a-f-]{36}/[^/]{1,200}\.docx$');
create policy contratos_gerados_docs_trocar on storage.objects for update to authenticated
  using (bucket_id = 'contratos-gerados' and public.eh_scon_admin_dev()) with check (bucket_id = 'contratos-gerados' and public.eh_scon_admin_dev());
create policy contratos_gerados_docs_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'contratos-gerados' and public.eh_scon_admin_dev());

-- ── 3. Carga inicial (só o que estiver vazio) ──────────────────────────────────────────────────────────────────
with carga (chave, sigla, grafias, nome, artigo, endereco, cnpj, ug, sufixo, aci_funcao, conferir) as (values
  ('GAPMN',      'GAP-MN',      array['GAPMN', 'GAP MN'],                                'GRUPAMENTO DE APOIO DE MANAUS', 'do',
   'Avenida Rodrigo Otávio, 780, Bairro Crespo, CEP 69073-177', '00.394.429/0188-24', '120630', 'GAPMN', 'Agente de Controle Interno do GAP-MN', false),
  ('CINDACTAIV', 'CINDACTA IV', array['DACTAIV', 'DACTA IV', 'CINDACTAIV', 'SINDACTA IV'], 'QUARTO CENTRO INTEGRADO DE DEFESA AÉREA E CONTROLE DE TRÁFEGO AÉREO', 'do',
   'Avenida do Turismo, 1350, Bairro Tarumã, CEP 69041-010', '00.394.429/0163-76', '120094', 'GAPMN-DACTAIV', 'Agente de Controle Interno do CINDACTA IV', false),
  ('PAMN',       'PAMN',        array['PREFEITURA'],                                     'PREFEITURA DE AERONÁUTICA DE MANAUS', 'da', '', '', '', 'GAPMN-PAMN', 'Agente de Controle Interno da PAMN', true),
  ('HAMN',       'HAMN',        array['HOSPITAL'],                                       'HOSPITAL DE AERONÁUTICA DE MANAUS', 'do', '', '', '', 'GAPMN-HAMN', 'Agente de Controle Interno do HAMN', true),
  ('BAMN',       'BAMN',        array['BASE AÉREA', 'BAMN-GAP'],                         'BASE AÉREA DE MANAUS', 'da', '', '', '', 'GAPMN-BAMN', 'Agente de Controle Interno da BAMN', true),
  ('COMAR',      'COMAR',       array['VII COMAR', 'COMAR VII'],                         'SÉTIMO COMANDO AÉREO REGIONAL', 'do', '', '', '', 'GAPMN-COMAR', 'Agente de Controle Interno do COMAR', true)
),
-- a unidade já cadastrada com a mesma sigla (sem espaço, hífen ou acento: CINDACTAIV = CINDACTA IV)
alvo as (
  select c.*, u.sigla as sigla_banco
  from carga c
  left join public.apostilamento_unidades u
    on upper(regexp_replace(translate(u.sigla, 'ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúç', 'AAAAEEIOOOUCaaaaeeiooouc'), '[^A-Za-z0-9]', '', 'g')) = c.chave
),
completar as (
  update public.apostilamento_unidades u set
    grafias = (select coalesce(array_agg(distinct g order by g), '{}') from unnest(u.grafias || a.grafias || array[a.sigla]) g where upper(g) <> upper(u.sigla)),
    nome = coalesce(nullif(btrim(u.nome), ''), a.nome),
    ug = coalesce(nullif(btrim(u.ug), ''), nullif(a.ug, '')),
    sufixo_numero_contrato = coalesce(nullif(btrim(u.sufixo_numero_contrato), ''), a.sufixo),
    ug_apoio = u.ug_apoio
      || case when coalesce(u.ug_apoio ->> 'endereco', '') = '' and a.endereco <> '' then jsonb_build_object('endereco', a.endereco) else '{}'::jsonb end
      || case when coalesce(u.ug_apoio ->> 'cnpj', '') = '' and a.cnpj <> '' then jsonb_build_object('cnpj', a.cnpj) else '{}'::jsonb end
      || case when coalesce(u.ug_apoio ->> 'nome', '') = '' then jsonb_build_object('nome', a.nome) else '{}'::jsonb end,
    aci = u.aci || case when coalesce(u.aci ->> 'funcao', '') = '' then jsonb_build_object('funcao', a.aci_funcao) else '{}'::jsonb end
  from alvo a
  where a.sigla_banco = u.sigla
  returning u.sigla
)
insert into public.apostilamento_unidades (sigla, grafias, nome, ug, artigo, cefa, padrao, rascunho, ordenador, aci, ug_apoio, cidade, sufixo_numero_contrato, atualizado_nome)
select a.sigla, a.grafias, a.nome, nullif(a.ug, ''), a.artigo, false, false, a.conferir,
       jsonb_build_object('nome', '', 'posto', '', 'feminino', false, 'portaria', '', 'publicacao', '', 'matricula', '', 'om_sigla', a.sigla),
       jsonb_build_object('nome', '', 'posto', '', 'funcao', a.aci_funcao),
       jsonb_build_object('nome', a.nome, 'sigla', a.sigla, 'endereco', a.endereco, 'cnpj', a.cnpj),
       'Manaus', a.sufixo, 'carga Gerar Contrato (27/11/2026)'
from alvo a
where a.sigla_banco is null
on conflict (sigla) do nothing;

select sigla, nome, ug, artigo, rascunho, sufixo_numero_contrato, coalesce(ug_apoio ->> 'endereco', '') <> '' as tem_endereco,
       coalesce(ug_apoio ->> 'cnpj', '') <> '' as tem_cnpj, coalesce(ordenador ->> 'nome', '') <> '' as tem_ordenador
from public.apostilamento_unidades order by padrao desc, sigla;
