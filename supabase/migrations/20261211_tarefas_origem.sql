-- Tarefa com link para a nota ou a visita de onde saiu
alter table public.tarefas
  add column if not exists nota_id uuid references public.notas(id) on delete set null,
  add column if not exists agendamento_id uuid references public.agendamentos(id) on delete set null;
create index if not exists tarefas_nota_id_idx on public.tarefas (nota_id);
create index if not exists tarefas_agendamento_id_idx on public.tarefas (agendamento_id);
