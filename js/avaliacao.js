// Avaliação dos livros: nota geral manual em meias estrelas + três
// critérios opcionais. Critério vazio é null (não avaliado), nunca zero.
const AvaliacaoLivro = (() => {
  const CRITERIOS = [
    { campo: 'notaEscrita', propriedade: 'NotaEscrita', coluna: 'nota_escrita', rotulo: 'Escrita' },
    { campo: 'notaHistoriaConteudo', propriedade: 'NotaHistoriaConteudo', coluna: 'nota_historia_conteudo', rotulo: 'História ou conteúdo' },
    { campo: 'notaImpactoPessoal', propriedade: 'NotaImpactoPessoal', coluna: 'nota_impacto_pessoal', rotulo: 'Impacto pessoal' }
  ];
  const ANCORAS = {
    0: 'sem nota',
    0.5: 'muito ruim',
    1: 'ruim',
    1.5: 'entre ruim e fraco',
    2: 'fraco',
    2.5: 'entre fraco e mediano',
    3: 'bom ou mediano',
    3.5: 'bom, quase muito bom',
    4: 'muito bom',
    4.5: 'excelente, quase inesquecível',
    5: 'inesquecível'
  };

  function escapar(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Normaliza para 0,5–5 em passos de meia estrela. Retorna null para
  // vazio/inválido/zero; quem usa nota geral converte null para 0.
  function normalizar(valor) {
    if (valor === '' || valor === null || valor === undefined) return null;
    const numero = Number(String(valor).replace(',', '.'));
    if (!Number.isFinite(numero) || numero <= 0) return null;
    return Math.max(0.5, Math.min(5, Math.round(numero * 2) / 2));
  }

  function formatar(valor) {
    const nota = normalizar(valor);
    if (nota === null) return '—';
    return Number.isInteger(nota) ? String(nota) : nota.toFixed(1).replace('.', ',');
  }

  function ancora(valor) {
    const nota = normalizar(valor);
    return ANCORAS[nota === null ? 0 : nota] || 'sem nota';
  }

  function classeIcone(valor, posicao) {
    const nota = normalizar(valor) || 0;
    if (nota >= posicao) return 'fas fa-star';
    if (nota >= posicao - 0.5) return 'fas fa-star-half-stroke';
    return 'far fa-star';
  }

  function textoEstrelas(valor) {
    const nota = normalizar(valor) || 0;
    const cheias = Math.floor(nota);
    const meia = nota - cheias >= 0.5;
    return '★'.repeat(cheias) + (meia ? '½' : '') +
      '☆'.repeat(Math.max(0, 5 - cheias - (meia ? 1 : 0)));
  }

  function valoresCriterios(origem) {
    const valores = {};
    CRITERIOS.forEach((criterio) => {
      const bruto = origem ? (origem[criterio.campo] ?? origem[criterio.propriedade] ?? origem[criterio.coluna]) : null;
      valores[criterio.campo] = normalizar(bruto);
    });
    return valores;
  }

  function mediaCriterios(origem) {
    const valores = Object.values(valoresCriterios(origem)).filter((v) => v !== null);
    if (!valores.length) return null;
    return valores.reduce((soma, v) => soma + v, 0) / valores.length;
  }

  function sugestaoNotaGeral(origem) {
    const media = mediaCriterios(origem);
    return media === null ? null : normalizar(media);
  }

  // HTML das cinco estrelas. No modo editável cada estrela tem dois
  // botões reais (metade esquerda = x,5; direita = x), então toque,
  // foco e teclado funcionam sem depender da posição do clique.
  function html(valor, opcoes = {}) {
    const nota = normalizar(valor);
    const rotulo = opcoes.rotulo || 'Nota geral';
    const campo = opcoes.campo || 'nota';
    const livroID = opcoes.livroID || '';
    const editavel = !!opcoes.editavel;
    const descricao = nota === null
      ? `${rotulo}: sem nota`
      : `${rotulo}: ${formatar(nota)} de 5 — ${ancora(nota)}`;
    let saida = `<span class="avaliacao-estrelas${opcoes.compacto ? ' avaliacao-estrelas-compactas' : ''}" role="group" aria-label="${escapar(descricao)}">`;
    for (let posicao = 1; posicao <= 5; posicao++) {
      saida += `<span class="avaliacao-estrela"><i class="${classeIcone(nota, posicao)}" aria-hidden="true"></i>`;
      if (editavel) {
        [posicao - 0.5, posicao].forEach((valorBotao, indice) => {
          const selecionado = nota === valorBotao;
          const acao = selecionado
            ? `Remover ${rotulo.toLowerCase()} (${formatar(valorBotao)} de 5)`
            : `Avaliar ${rotulo.toLowerCase()} com ${formatar(valorBotao)} de 5`;
          saida += `<button type="button" class="avaliacao-metade ${indice === 0 ? 'avaliacao-metade-esquerda' : 'avaliacao-metade-direita'}" data-valor-estrela="${valorBotao}" data-campo-avaliacao="${escapar(campo)}" data-livro="${escapar(livroID)}" aria-label="${escapar(acao)}" aria-pressed="${selecionado}" title="${escapar(acao)}"></button>`;
        });
      }
      saida += '</span>';
    }
    return saida + '</span>';
  }

  function resumoCriterios(origem) {
    const valores = valoresCriterios(origem);
    return CRITERIOS
      .filter((criterio) => valores[criterio.campo] !== null)
      .map((criterio) => `${criterio.rotulo}: ${formatar(valores[criterio.campo])}`)
      .join(' · ');
  }

  return {
    CRITERIOS, normalizar, formatar, ancora, classeIcone, textoEstrelas,
    valoresCriterios, mediaCriterios, sugestaoNotaGeral, html, resumoCriterios
  };
})();
