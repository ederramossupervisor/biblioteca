-- Permissões das tabelas do Circuito (já aplicado no projeto)
grant select, insert, update, delete on public.cronograma_etapas, public.cronograma_vts to authenticated;
revoke truncate, references, trigger on public.cronograma_etapas, public.cronograma_vts from authenticated;
