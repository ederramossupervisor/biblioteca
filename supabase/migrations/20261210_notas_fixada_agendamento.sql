alter table public.notas add column if not exists fixada boolean not null default false;
alter table public.notas add column if not exists agendamento_id uuid references public.agendamentos(id) on delete set null;
create index if not exists notas_agendamento_id_idx on public.notas (agendamento_id);
