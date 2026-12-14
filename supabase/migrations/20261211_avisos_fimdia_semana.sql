-- Novos avisos push: fim do dia (visitas de amanhã e visitas sem nota) e resumo da semana
alter table public.config_notificacoes
  add column if not exists vespera_ativo boolean not null default true,
  add column if not exists semnota_ativo boolean not null default true,
  add column if not exists fimdia_hora integer not null default 17 check (fimdia_hora between 12 and 21),
  add column if not exists semana_ativo boolean not null default true,
  add column if not exists semana_hora integer not null default 7 check (semana_hora between 5 and 12);

-- A função de avisos precisa ler as notas
grant select on public.notas to service_role;
