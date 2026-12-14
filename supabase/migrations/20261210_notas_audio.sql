alter table public.notas add column if not exists audios jsonb not null default '[]'::jsonb;

insert into storage.buckets (id, name, public, file_size_limit)
values ('notas-audio', 'notas-audio', false, 26214400)
on conflict (id) do nothing;

create policy "notas_audio_autenticado" on storage.objects
  for all to authenticated
  using (bucket_id = 'notas-audio')
  with check (bucket_id = 'notas-audio');
