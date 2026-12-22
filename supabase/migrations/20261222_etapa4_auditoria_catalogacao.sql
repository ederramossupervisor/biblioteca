-- Etapa 4 das 9 ideias (22/12/2026): ideia 9) auditoria de catalogação.
--
-- A auditoria em si é somente leitura e calculada no cliente a partir de
-- livros + camadas (obras/edicoes/exemplares/colecoes_livros/emprestimos),
-- já filtradas pela RLS do usuário logado. Nada é corrigido automaticamente.
--
-- Única tabela nova: `auditoria_ignoradas`, para o usuário poder "ignorar"
-- uma pendência (e desfazer depois). Chave estável da pendência gerada pelo
-- cliente (ex.: 'sem-isbn:<livro_id>'); única por usuário. Tabela própria
-- (em vez de `configuracoes`) porque é uma lista com desfazer por item e
-- vínculo opcional ao livro, que some em cascata se o livro for excluído.

create table if not exists public.auditoria_ignoradas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  chave text not null,
  livro_id uuid references public.livros(id) on delete cascade,
  tipo text,
  created_at timestamptz not null default now(),
  unique (user_id, chave)
);
create index if not exists auditoria_ignoradas_user_idx
  on public.auditoria_ignoradas (user_id);

-- RLS: mesmo padrão dono_* das demais tabelas.
alter table public.auditoria_ignoradas enable row level security;
drop policy if exists dono_select on public.auditoria_ignoradas;
drop policy if exists dono_insert on public.auditoria_ignoradas;
drop policy if exists dono_update on public.auditoria_ignoradas;
drop policy if exists dono_delete on public.auditoria_ignoradas;
create policy dono_select on public.auditoria_ignoradas
  for select using (user_id = (select auth.uid()));
create policy dono_insert on public.auditoria_ignoradas
  for insert with check (user_id = (select auth.uid()));
create policy dono_update on public.auditoria_ignoradas
  for update using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy dono_delete on public.auditoria_ignoradas
  for delete using (user_id = (select auth.uid()));
