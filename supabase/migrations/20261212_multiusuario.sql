-- Multiusuário: cada supervisor vê só os seus dados e as escolas que escolheu.
--
-- ANTES DE RODAR
--  * Rode no SQL Editor do Supabase, de uma vez só (o script é uma transação: se algo falhar, nada é alterado).
--  * Publique a função "lembretes" atualizada e o app novo logo em seguida:
--    a versão antiga da função e do app não funcionam mais depois desta migration.
--  * O primeiro usuário cadastrado (o seu) vira administrador e fica dono de tudo o que já existe.

begin;

-- ---------------------------------------------------------------- perfis
create table if not exists public.perfis (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nome text,
  papel text not null default 'supervisor' check (papel in ('admin', 'supervisor')),
  senha_definida boolean not null default false,
  escolas_definidas boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.perfis enable row level security;

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where user_id = auth.uid() and papel = 'admin')
$$;
revoke all on function public.eh_admin() from public, anon;
grant execute on function public.eh_admin() to authenticated;

-- o usuário que já existe vira administrador (já tem senha e escolhe as escolas abaixo)
insert into public.perfis (user_id, papel, senha_definida, escolas_definidas)
select id, 'admin', true, true from auth.users order by created_at limit 1
on conflict (user_id) do update set papel = 'admin', senha_definida = true, escolas_definidas = true;

do $$ begin
  if not exists (select 1 from public.perfis where papel = 'admin') then
    raise exception 'Nenhum usuário encontrado em auth.users: crie o seu login antes de rodar esta migration.';
  end if;
end $$;

drop policy if exists perfis_leitura on public.perfis;
drop policy if exists perfis_atualiza_proprio on public.perfis;
create policy perfis_leitura on public.perfis for select to authenticated
  using (user_id = auth.uid() or public.eh_admin());
create policy perfis_atualiza_proprio on public.perfis for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- cada pessoa só pode mudar o próprio nome e os avisos de "já fiz"; o papel só muda pelo SQL
revoke insert, update, delete on public.perfis from authenticated;
grant select on public.perfis to authenticated;
grant update (nome, senha_definida, escolas_definidas) on public.perfis to authenticated;

-- quando alguém é convidado/criado, o perfil nasce sozinho
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (user_id, nome)
  values (new.id, nullif(new.raw_user_meta_data ->> 'nome', ''))
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.novo_usuario();

-- ------------------------------------------- catálogo de escolas e vínculo
create table if not exists public.supervisor_escolas (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  escola_id uuid not null references public.escolas(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, escola_id)
);
alter table public.supervisor_escolas enable row level security;
drop policy if exists vinculo_leitura on public.supervisor_escolas;
drop policy if exists vinculo_insere on public.supervisor_escolas;
drop policy if exists vinculo_apaga on public.supervisor_escolas;
create policy vinculo_leitura on public.supervisor_escolas for select to authenticated
  using (user_id = auth.uid() or public.eh_admin());
create policy vinculo_insere on public.supervisor_escolas for insert to authenticated
  with check (user_id = auth.uid());
create policy vinculo_apaga on public.supervisor_escolas for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, delete on public.supervisor_escolas to authenticated;

-- 1) quem já usa o sistema supervisiona as escolas que já estão cadastradas
insert into public.supervisor_escolas (user_id, escola_id)
select p.user_id, e.id from public.perfis p cross join public.escolas e where p.papel = 'admin'
on conflict do nothing;

-- 2) catálogo completo (CEEFMTI = tempo integral). Quem já existe não é duplicado.
insert into public.escolas (nome, tempo_integral) values
  ('CEEFMTI Afonso Cláudio', true),
  ('CEEFMTI Elisa Paiva', true),
  ('EEEFM Domingos Perim', false),
  ('EEEFM Alto Rio Possmoser', false),
  ('EEEFM Álvaro Castelo', false),
  ('EEEFM Elvira Barros', false),
  ('EEEFM Fazenda Camporês', false),
  ('EEEFM Fazenda Emílio Schroeder', false),
  ('EEEFM Fioravante Caliman', false),
  ('EEEFM Frederico Boldt', false),
  ('EEEFM Gisela Salloker Fayet', false),
  ('EEEFM Graça Aranha', false),
  ('EEEFM Joaquim Caetano de Paiva', false),
  ('EEEFM Jose Cupertino', false),
  ('EEEFM Jose Giestas', false),
  ('EEEFM José Roberto Christo', false),
  ('EEEFM Leogildo Severiano de Souza', false),
  ('EEEFM Luiz Jouffroy', false),
  ('EEEFM Maria de Abreu Alvim', false),
  ('EE Mário Bergamin', false),
  ('EEEFM Marlene Brandão', false),
  ('EEEFM Pedra Azul', false),
  ('EEEFM Ponto do Alto', false),
  ('EEEFM Profª Aldy Soares Merçon Vargas', false),
  ('EEEFM Prof Hermann Berger', false),
  ('EEEFM São Jorge', false),
  ('EEEFM São Luís', false),
  ('EEEFM Teofilo Paulino', false),
  ('EEEM Francisco Guilherme', false),
  ('EE Ivana Casagrande Scabelo', false),
  ('EE Severino Paste', false),
  ('EEEM Mata Fria', false),
  ('EEEM Sobreiro', false)
on conflict (nome) do nothing;

-- a lista de todas as escolas (para quem está escolhendo as suas)
create or replace function public.listar_catalogo_escolas() returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select e.id, e.nome from public.escolas e where e.ativa order by e.nome
$$;
revoke all on function public.listar_catalogo_escolas() from public, anon;
grant execute on function public.listar_catalogo_escolas() to authenticated;

-- cada um enxerga (e ajusta os marcadores de) só as escolas que supervisiona
do $$
declare p text;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'escolas' loop
    execute format('drop policy %I on public.escolas', p);
  end loop;
end $$;
create policy escolas_leitura on public.escolas for select to authenticated
  using (exists (select 1 from public.supervisor_escolas se where se.escola_id = escolas.id and se.user_id = auth.uid()));
create policy escolas_atualiza on public.escolas for update to authenticated
  using (exists (select 1 from public.supervisor_escolas se where se.escola_id = escolas.id and se.user_id = auth.uid()))
  with check (exists (select 1 from public.supervisor_escolas se where se.escola_id = escolas.id and se.user_id = auth.uid()));

-- ----------------------------------------------- dados que têm dono
do $$
declare
  t text;
  p text;
begin
  foreach t in array array['agendamentos', 'tarefas', 'notas', 'lembretes', 'roteiros_visita', 'edocs', 'pareceres', 'push_subscriptions'] loop
    execute format('alter table public.%I add column if not exists user_id uuid references auth.users(id) on delete cascade', t);
    execute format('update public.%I set user_id = (select user_id from public.perfis where papel = ''admin'' order by created_at limit 1) where user_id is null', t);
    execute format('alter table public.%I alter column user_id set default auth.uid()', t);
    execute format('alter table public.%I alter column user_id set not null', t);
    execute format('create index if not exists %I on public.%I (user_id)', t || '_user_idx', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p, t);
    end loop;
    execute format('create policy dono_total on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- configuração de notificações: uma linha por pessoa (antes era uma só, com id = 1)
alter table public.config_notificacoes add column if not exists user_id uuid references auth.users(id) on delete cascade;
update public.config_notificacoes set user_id = (select user_id from public.perfis where papel = 'admin' order by created_at limit 1) where user_id is null;
alter table public.config_notificacoes drop column if exists id cascade;   -- leva junto a chave primária e o CHECK (id = 1)
alter table public.config_notificacoes alter column user_id set not null;
alter table public.config_notificacoes alter column user_id set default auth.uid();
alter table public.config_notificacoes add primary key (user_id);
do $$
declare p text;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'config_notificacoes' loop
    execute format('drop policy %I on public.config_notificacoes', p);
  end loop;
end $$;
create policy dono_total on public.config_notificacoes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- quem entra depois ganha a configuração padrão de notificações
create or replace function public.novo_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.config_notificacoes (user_id) values (new.user_id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists ao_criar_perfil on public.perfis;
create trigger ao_criar_perfil after insert on public.perfis
  for each row execute function public.novo_perfil();

-- ------------------------------------------- material compartilhado
-- Todos leem; só o administrador altera (cronograma, legislações, modelos e links da equipe).
do $$
declare
  t text;
  p text;
begin
  foreach t in array array['cronograma_etapas', 'cronograma_vts', 'legislacoes', 'legislacao_vinculos', 'modelos', 'links'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p, t);
    end loop;
    execute format('create policy leitura_todos on public.%I for select to authenticated using (true)', t);
    execute format('create policy admin_escreve on public.%I for all to authenticated using (public.eh_admin()) with check (public.eh_admin())', t);
  end loop;
end $$;

commit;
