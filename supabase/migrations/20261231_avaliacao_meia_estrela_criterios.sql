-- Avaliação em meias estrelas: três critérios opcionais por livro/ciclo.
-- Colunas nullable: vazio = não avaliado (distinto de zero). Nenhum dado
-- existente é alterado; livros espelha o ciclo atual em leituras.
alter table public.livros
  add column if not exists nota_escrita numeric,
  add column if not exists nota_historia_conteudo numeric,
  add column if not exists nota_impacto_pessoal numeric;

alter table public.leituras
  add column if not exists nota_escrita numeric,
  add column if not exists nota_historia_conteudo numeric,
  add column if not exists nota_impacto_pessoal numeric;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'livros_nota_escrita_meia_estrela') then
    alter table public.livros add constraint livros_nota_escrita_meia_estrela
      check (nota_escrita is null or (nota_escrita >= 0.5 and nota_escrita <= 5 and nota_escrita * 2 = trunc(nota_escrita * 2)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'livros_nota_historia_conteudo_meia_estrela') then
    alter table public.livros add constraint livros_nota_historia_conteudo_meia_estrela
      check (nota_historia_conteudo is null or (nota_historia_conteudo >= 0.5 and nota_historia_conteudo <= 5 and nota_historia_conteudo * 2 = trunc(nota_historia_conteudo * 2)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'livros_nota_impacto_pessoal_meia_estrela') then
    alter table public.livros add constraint livros_nota_impacto_pessoal_meia_estrela
      check (nota_impacto_pessoal is null or (nota_impacto_pessoal >= 0.5 and nota_impacto_pessoal <= 5 and nota_impacto_pessoal * 2 = trunc(nota_impacto_pessoal * 2)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'leituras_nota_escrita_meia_estrela') then
    alter table public.leituras add constraint leituras_nota_escrita_meia_estrela
      check (nota_escrita is null or (nota_escrita >= 0.5 and nota_escrita <= 5 and nota_escrita * 2 = trunc(nota_escrita * 2)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'leituras_nota_historia_conteudo_meia_estrela') then
    alter table public.leituras add constraint leituras_nota_historia_conteudo_meia_estrela
      check (nota_historia_conteudo is null or (nota_historia_conteudo >= 0.5 and nota_historia_conteudo <= 5 and nota_historia_conteudo * 2 = trunc(nota_historia_conteudo * 2)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'leituras_nota_impacto_pessoal_meia_estrela') then
    alter table public.leituras add constraint leituras_nota_impacto_pessoal_meia_estrela
      check (nota_impacto_pessoal is null or (nota_impacto_pessoal >= 0.5 and nota_impacto_pessoal <= 5 and nota_impacto_pessoal * 2 = trunc(nota_impacto_pessoal * 2)));
  end if;
end $$;
