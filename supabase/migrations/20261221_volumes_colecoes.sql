-- Obra em volumes e coleção (pedido do Eder em 21/12/2026)
-- Volume: cada volume é um registro em livros (capa/páginas/status próprios),
-- ligado aos demais por `obra` + volume_numero/volume_total. A obra só conta
-- como 1 livro lido quando todos os volumes estão Finalizados (regra no app).
-- Coleção: livros diferentes ligados por `colecao` (+ número/total opcionais);
-- cada um conta sozinho e a coleção ganha estatística própria (x de y).
-- Colunas anuláveis: registros existentes e a conta do outro usuário não mudam.
-- RLS de livros (dono_select/insert/update/delete) já cobre as colunas novas.
alter table public.livros
  add column if not exists obra text,
  add column if not exists volume_numero integer,
  add column if not exists volume_total integer,
  add column if not exists colecao text,
  add column if not exists colecao_numero integer,
  add column if not exists colecao_total integer;
