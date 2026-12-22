-- Etapa 3 das 9 ideias (22/12/2026): ideias 6 + 8
--   6) séries/coleções múltiplas e ordem (publicação × leitura)
--   8) relações entre obras
--
-- Tudo aditivo e idempotente. `livros.colecao/colecao_numero/colecao_total`
-- continua sendo a coleção PRIMÁRIA (compatibilidade e estatísticas
-- atuais); `colecoes_livros` guarda TODOS os vínculos (inclusive o
-- primário, sincronizado pelo app), e estatísticas/filtro/busca usam a
-- união primária + vínculos sem duplicar o mesmo livro na mesma coleção.
-- Nenhum valor existente em `livros` é alterado: o backfill é derivado
-- fielmente da coleção primária atual de cada livro.

-- ========== 6) COLEÇÕES/SÉRIES MÚLTIPLAS ==========
create table if not exists public.colecoes_livros (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  livro_id uuid not null references public.livros(id) on delete cascade,
  obra_id uuid not null references public.obras(id) on delete cascade,
  nome text not null,
  -- Chave de agrupamento: minúsculas, sem acentos, espaços colapsados
  -- (mesma regra de _chaveColecao no app).
  nome_chave text not null,
  numero integer,
  total integer,
  ordem_publicacao numeric,
  ordem_leitura numeric,
  papel text not null default 'principal' check (papel in
    ('principal','prequela','sequela','spin-off','subsérie','companheiro','outro')),
  serie_pai text,
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint colecoes_livros_unica unique (user_id, livro_id, nome_chave),
  constraint colecoes_livros_valores_check check (
    length(trim(nome)) > 0 and length(trim(nome_chave)) > 0
    and (numero is null or numero >= 0)
    and (total is null or total >= 0)
    and (ordem_publicacao is null or ordem_publicacao >= 0)
    and (ordem_leitura is null or ordem_leitura >= 0))
);
create index if not exists colecoes_livros_livro_idx on public.colecoes_livros (livro_id);
create index if not exists colecoes_livros_obra_idx on public.colecoes_livros (obra_id);
create index if not exists colecoes_livros_user_chave_idx on public.colecoes_livros (user_id, nome_chave);

-- ========== 8) RELAÇÕES ENTRE OBRAS ==========
-- Semântica: a obra de ORIGEM é [tipo] da obra de DESTINO
-- (ex.: origem é "sequela" de destino; origem foi "inspirado em" destino;
-- origem foi lida "li por causa deste" = por causa do destino).
create table if not exists public.relacoes_obras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  obra_origem_id uuid not null references public.obras(id) on delete cascade,
  obra_destino_id uuid not null references public.obras(id) on delete cascade,
  livro_origem_id uuid references public.livros(id) on delete cascade,
  livro_destino_id uuid references public.livros(id) on delete cascade,
  tipo text not null check (tipo in
    ('sequela','prequela','adaptação','comentário','mesmo universo',
     'li por causa deste','inspirado em','resposta a','outro')),
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint relacoes_obras_unica unique (user_id, obra_origem_id, obra_destino_id, tipo),
  constraint relacoes_obras_sem_autorrelacao check (obra_origem_id <> obra_destino_id)
);
create index if not exists relacoes_obras_origem_idx on public.relacoes_obras (obra_origem_id);
create index if not exists relacoes_obras_destino_idx on public.relacoes_obras (obra_destino_id);
create index if not exists relacoes_obras_user_idx on public.relacoes_obras (user_id);

-- RLS: mesmo padrão dono_* de `livros`.
do $$
declare t text;
begin
  foreach t in array array['colecoes_livros','relacoes_obras'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists dono_select on public.%I', t);
    execute format('drop policy if exists dono_insert on public.%I', t);
    execute format('drop policy if exists dono_update on public.%I', t);
    execute format('drop policy if exists dono_delete on public.%I', t);
    execute format('create policy dono_select on public.%I for select using (user_id = (select auth.uid()))', t);
    execute format('create policy dono_insert on public.%I for insert with check (user_id = (select auth.uid()))', t);
    execute format('create policy dono_update on public.%I for update using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy dono_delete on public.%I for delete using (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- ========== BACKFILL fiel da coleção primária (idempotente) ==========
-- nome_chave sem acentos via translate (sem depender da extensão unaccent).
insert into public.colecoes_livros
  (user_id, livro_id, obra_id, nome, nome_chave, numero, total, papel)
select l.user_id, l.id, o.id,
       regexp_replace(trim(l.colecao), '\s+', ' ', 'g'),
       lower(translate(regexp_replace(trim(l.colecao), '\s+', ' ', 'g'),
         'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
         'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')),
       l.colecao_numero, l.colecao_total, 'principal'
from public.livros l
join public.obras o on o.livro_origem_id = l.id
where l.colecao is not null and length(trim(l.colecao)) > 0
on conflict (user_id, livro_id, nome_chave) do nothing;
