alter table public.notas add column if not exists fotos jsonb not null default '[]'::jsonb;

insert into storage.buckets (id, name, public, file_size_limit)
values ('notas-fotos', 'notas-fotos', false, 10485760)
on conflict (id) do nothing;

create policy "notas_fotos_autenticado" on storage.objects
  for all to authenticated
  using (bucket_id = 'notas-fotos')
  with check (bucket_id = 'notas-fotos');
