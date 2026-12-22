-- Etapa 2 das 9 ideias (22/12/2026): ideias 3 + 2 + 4
--   3) histórico de ciclos de leitura (eventos por leitura)
--   2) coletâneas / obras completas (conteúdos da obra, leitura parcial)
--   4) progresso fiel (miolo real, capítulos, percentual, minuto do audiobook)
--
-- Tudo aditivo e idempotente. `livros` continua como projeção de
-- compatibilidade do ciclo ATUAL (a leitura com livro_id preenchido);
-- ciclos anteriores ficam preservados em `leituras` com livro_id nulo.
-- Nenhum valor existente em livros/leituras/sessoes é alterado pelo
-- backfill: os eventos são derivados fielmente das datas/status atuais.
--
-- Regra das estatísticas de concluídos (ver js/api.js): conta cada CICLO
-- finalizado no ano do seu data_termino (obra em volumes: 1 por ciclo
-- completo, com todos os volumes finalizados naquele ciclo). Assim a
-- releitura em andamento não apaga a conclusão anterior do ano dela, e
-- ao concluir a releitura ela conta no ano da nova conclusão. Com os
-- dados atuais (1 ciclo por livro) a contagem é idêntica à de antes.

-- ========== 4) PROGRESSO FIEL: colunas novas (todas anuláveis) ==========
alter table public.edicoes
  add column if not exists pagina_inicial_real integer,
  add column if not exists pagina_final_real integer,
  add column if not exists total_capitulos integer,
  add column if not exists duracao_audio_min numeric;

alter table public.leituras
  add column if not exists capitulo_atual integer,
  add column if not exists percentual_atual numeric,
  add column if not exists audio_minuto_atual numeric;

alter table public.sessoes
  add column if not exists capitulo_inicial integer,
  add column if not exists capitulo_final integer,
  add column if not exists percentual_inicial numeric,
  add column if not exists percentual_final numeric,
  add column if not exists audio_minuto_inicial numeric,
  add column if not exists audio_minuto_final numeric;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'edicoes_miolo_real_check') then
    alter table public.edicoes add constraint edicoes_miolo_real_check check (
      (pagina_inicial_real is null or pagina_inicial_real >= 0)
      and (pagina_final_real is null or pagina_final_real >= 0)
      and (pagina_inicial_real is null or pagina_final_real is null
           or pagina_final_real >= pagina_inicial_real)
      and (total_capitulos is null or total_capitulos >= 0)
      and (duracao_audio_min is null or duracao_audio_min >= 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'leituras_progresso_fiel_check') then
    alter table public.leituras add constraint leituras_progresso_fiel_check check (
      (capitulo_atual is null or capitulo_atual >= 0)
      and (percentual_atual is null or (percentual_atual >= 0 and percentual_atual <= 100))
      and (audio_minuto_atual is null or audio_minuto_atual >= 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sessoes_progresso_fiel_check') then
    alter table public.sessoes add constraint sessoes_progresso_fiel_check check (
      (capitulo_inicial is null or capitulo_inicial >= 0)
      and (capitulo_final is null or capitulo_final >= 0)
      and (percentual_inicial is null or (percentual_inicial >= 0 and percentual_inicial <= 100))
      and (percentual_final is null or (percentual_final >= 0 and percentual_final <= 100))
      and (audio_minuto_inicial is null or audio_minuto_inicial >= 0)
      and (audio_minuto_final is null or audio_minuto_final >= 0));
  end if;
end $$;

-- ========== 3) EVENTOS DE LEITURA (histórico de ciclos) ==========
create table if not exists public.eventos_leitura (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  leitura_id uuid not null references public.leituras(id) on delete cascade,
  -- Livro de origem da obra (alcança também ciclos antigos, sem livro_id).
  livro_id uuid references public.livros(id) on delete cascade,
  tipo text not null check (tipo in
    ('inicio','pausa','retomada','abandono','termino','releitura')),
  data date,
  motivo text,
  nota numeric,
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists eventos_leitura_leitura_idx on public.eventos_leitura (leitura_id);
create index if not exists eventos_leitura_livro_idx on public.eventos_leitura (livro_id);
create index if not exists eventos_leitura_user_idx on public.eventos_leitura (user_id);

-- ========== 2) CONTEÚDOS (coletâneas / obras completas) ==========
create table if not exists public.conteudos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  livro_id uuid references public.livros(id) on delete cascade,
  titulo text not null default '',
  autor text,
  ordem integer,
  pagina_inicial integer,
  pagina_final integer,
  lido boolean not null default false,
  data_leitura date,
  nota numeric,
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists conteudos_obra_idx on public.conteudos (obra_id);
create index if not exists conteudos_livro_idx on public.conteudos (livro_id);
create index if not exists conteudos_user_idx on public.conteudos (user_id);

-- RLS: mesmo padrão dono_* de `livros`.
do $$
declare t text;
begin
  foreach t in array array['eventos_leitura','conteudos'] loop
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

-- ========== BACKFILL de eventos (derivado fiel, idempotente) ==========
-- Início: só quando há data_inicio registrada.
insert into public.eventos_leitura (user_id, leitura_id, livro_id, tipo, data)
select le.user_id, le.id, o.livro_origem_id, 'inicio', le.data_inicio
from public.leituras le
join public.obras o on o.id = le.obra_id
where le.data_inicio is not null
  and not exists (select 1 from public.eventos_leitura ev
                  where ev.leitura_id = le.id and ev.tipo = 'inicio'
                    and ev.data = le.data_inicio);

-- Término: ciclo finalizado com data_termino; a nota do ciclo acompanha.
insert into public.eventos_leitura (user_id, leitura_id, livro_id, tipo, data, nota)
select le.user_id, le.id, o.livro_origem_id, 'termino', le.data_termino, le.nota
from public.leituras le
join public.obras o on o.id = le.obra_id
where le.status = 'Finalizado' and le.data_termino is not null
  and not exists (select 1 from public.eventos_leitura ev
                  where ev.leitura_id = le.id and ev.tipo = 'termino'
                    and ev.data = le.data_termino);

-- Abandono: status Abandonado; motivo fica nulo (não inventar).
-- A data é o data_termino registrado, quando houver (é a data em que a
-- leitura foi encerrada na ficha); sem ele, o evento fica sem data.
insert into public.eventos_leitura (user_id, leitura_id, livro_id, tipo, data, motivo)
select le.user_id, le.id, o.livro_origem_id, 'abandono', le.data_termino, null
from public.leituras le
join public.obras o on o.id = le.obra_id
where le.status = 'Abandonado'
  and not exists (select 1 from public.eventos_leitura ev
                  where ev.leitura_id = le.id and ev.tipo = 'abandono');
