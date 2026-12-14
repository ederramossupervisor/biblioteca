-- Nem todo agendamento precisa de transporte. Padrão true mantém o comportamento dos registros existentes.
alter table public.agendamentos add column if not exists precisa_veiculo boolean not null default true;
