-- Etapa 1 das 9 ideias (22/12/2026): ideias 1 + 5 + 7
--   1) camadas separadas obra / edição / exemplar / leitura
--   5) identidade bibliográfica completa (título original, 1ª publicação,
--      idioma original, tradutor, ilustrador, organizador, coautores)
--   7) procedência e localização do exemplar (origem, de quem, aquisição,
--      localização, conservação)
--
-- `livros` NÃO é substituída: continua como projeção de compatibilidade de
-- todas as telas/estatísticas atuais (volumes, coleções, sessões, metas...).
-- As tabelas novas são aditivas e sincronizadas pelo app ao adicionar/editar
-- um livro. Backfill idempotente derivado fielmente de `livros` para todos
-- os usuários, sem alterar nenhum valor existente em `livros`.
--
-- Exclusão: apagar o livro apaga em cascata a obra primária e, com ela,
-- edições/exemplares/leituras ligados a essa obra (inclusive os adicionais),
-- porque sem o livro não há tela que os alcance. Isso preserva o
-- comportamento atual de exclusão ("excluir este livro e todos os seus
-- registros"). Empréstimo NÃO é duplicado aqui: continua em `emprestimos`.

create table if not exists public.obras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  livro_origem_id uuid not null unique references public.livros(id) on delete cascade,
  titulo text,
  subtitulo text,
  autor text,
  titulo_original text,
  ano_primeira_publicacao integer,
  idioma_original text,
  genero text,
  subgenero text,
  nacionalidade_autor text,
  classico boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.edicoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  -- Edição primária aponta para o livro; edições adicionais ficam com null.
  livro_id uuid references public.livros(id) on delete cascade,
  editora text,
  ano text,
  edicao text,
  isbn text,
  idioma text,
  tradutor text,
  ilustrador text,
  organizador text,
  -- Lista de {nome, funcao}; ex.: [{"nome":"...","funcao":"coautor"}]
  coautores jsonb not null default '[]'::jsonb,
  numero_paginas integer,
  formato text,
  url_capa text,
  imagem_capa text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists edicoes_livro_primario_uidx
  on public.edicoes (livro_id) where livro_id is not null;
create index if not exists edicoes_obra_idx on public.edicoes (obra_id);
create index if not exists edicoes_user_idx on public.edicoes (user_id);

create table if not exists public.exemplares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  edicao_id uuid not null references public.edicoes(id) on delete cascade,
  -- Exemplar primário aponta para o livro; adicionais ficam com null.
  livro_id uuid references public.livros(id) on delete cascade,
  origem text check (origem is null or origem in
    ('compra','presente','sebo','empréstimo','biblioteca','outro')),
  origem_de_quem text,
  data_aquisicao date,
  localizacao text,
  conservacao text,
  preco numeric,
  local_compra text,
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists exemplares_livro_primario_uidx
  on public.exemplares (livro_id) where livro_id is not null;
create index if not exists exemplares_edicao_idx on public.exemplares (edicao_id);
create index if not exists exemplares_user_idx on public.exemplares (user_id);

create table if not exists public.leituras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  edicao_id uuid references public.edicoes(id) on delete set null,
  exemplar_id uuid references public.exemplares(id) on delete set null,
  -- Leitura primária (ciclo 1) aponta para o livro; ciclos adicionais, null.
  livro_id uuid references public.livros(id) on delete cascade,
  ciclo_numero integer not null default 1,
  status text,
  data_inicio date,
  data_termino date,
  nota numeric,
  avaliacao text,
  paginas_lidas integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists leituras_livro_primario_uidx
  on public.leituras (livro_id) where livro_id is not null;
create index if not exists leituras_obra_idx on public.leituras (obra_id);
create index if not exists leituras_user_idx on public.leituras (user_id);
create index if not exists obras_user_idx on public.obras (user_id);

-- RLS: mesmo padrão dono_* de `livros`.
do $$
declare t text;
begin
  foreach t in array array['obras','edicoes','exemplares','leituras'] loop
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

-- ========== BACKFILL idempotente (derivado fiel de livros) ==========
insert into public.obras
  (user_id, livro_origem_id, titulo, subtitulo, autor, genero, subgenero,
   nacionalidade_autor, classico)
select user_id, id, titulo, subtitulo, autor, genero, subgenero,
       nacionalidade_autor, coalesce(classico, false)
from public.livros
on conflict (livro_origem_id) do nothing;

insert into public.edicoes
  (user_id, obra_id, livro_id, editora, ano, edicao, isbn, idioma,
   numero_paginas, formato, url_capa, imagem_capa)
select l.user_id, o.id, l.id, l.editora, l.ano, l.edicao, l.isbn, l.idioma,
       l.numero_paginas, l.formato, l.url_capa, l.imagem_capa
from public.livros l
join public.obras o on o.livro_origem_id = l.id
where not exists (select 1 from public.edicoes e where e.livro_id = l.id);

-- Origem/conservação/localização ficam nulos: não inventar procedência.
-- Preço e local de compra já existiam em livros e são do exemplar.
insert into public.exemplares
  (user_id, edicao_id, livro_id, preco, local_compra)
select l.user_id, e.id, l.id, l.preco, l.local_compra
from public.livros l
join public.edicoes e on e.livro_id = l.id
where not exists (select 1 from public.exemplares x where x.livro_id = l.id);

insert into public.leituras
  (user_id, obra_id, edicao_id, exemplar_id, livro_id, ciclo_numero,
   status, data_inicio, data_termino, nota, avaliacao, paginas_lidas)
select l.user_id, o.id, e.id, x.id, l.id, 1,
       l.status, l.data_inicio, l.data_termino, l.nota, l.avaliacao,
       coalesce(l.paginas_lidas, 0)
from public.livros l
join public.obras o on o.livro_origem_id = l.id
join public.edicoes e on e.livro_id = l.id
join public.exemplares x on x.livro_id = l.id
where not exists (select 1 from public.leituras le where le.livro_id = l.id);
