-- Permite cancelar um agendamento sem excluí-lo
alter table public.agendamentos add column if not exists cancelado boolean not null default false;
