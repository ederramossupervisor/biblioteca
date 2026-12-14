-- Roteiro/checklist de visita: uma linha por visita feita com o roteiro
create table if not exists public.roteiros_visita (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  escola_id uuid references public.escolas(id) on delete set null,
  agendamento_id uuid references public.agendamentos(id) on delete set null,
  data date not null default current_date,
  -- { "pront.3": { "s": "ok" | "nc" | "na", "o": "observação" } }
  respostas jsonb not null default '{}'::jsonb,
  concluido boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists roteiros_visita_agendamento_idx on public.roteiros_visita (agendamento_id);
create index if not exists roteiros_visita_data_idx on public.roteiros_visita (data desc);

alter table public.roteiros_visita enable row level security;
create policy "roteiros_visita_autenticado" on public.roteiros_visita
  for all to authenticated using (true) with check (true);

grant select, insert, update, delete on public.roteiros_visita to authenticated;
revoke truncate, references, trigger on public.roteiros_visita from authenticated;
