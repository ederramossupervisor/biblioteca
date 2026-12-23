-- Conquistas: uma por usuário e nome. Garante que o aviso de conquista
-- concluída apareça uma única vez, mesmo com verificações simultâneas
-- em aparelhos diferentes (a segunda gravação é recusada e ignorada
-- pelo app). Idempotente; não altera registros existentes.
create unique index if not exists conquistas_user_nome_unico
  on public.conquistas (user_id, nome);
