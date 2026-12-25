// Retrospectiva de leitura — cartaz do ano para postar.
// Mostra o resumo de um ano (o corrente por padrão, ou outro no seletor),
// com capas dos finalizados, destaques, ritmo e conquistas, usando a ação
// 'resumoAno' do backend (contagem colapsada por obra/ciclo).
// Formatos de imagem: cartaz 4:5 (1080×1350), feed 1:1 (1080×1080) e
// stories 9:16 (1080×1920). O cartaz é desenhado em 540px de largura e
// renderizado em escala 2; a prévia no modal é o mesmo cartaz reduzido.
const Retrospectiva = (() => {
  const FORMATOS = {
    cartaz: { rotulo: 'Cartaz 4:5', largura: 540, altura: 675 },
    feed: { rotulo: 'Feed 1:1', largura: 540, altura: 540 },
    stories: { rotulo: 'Stories 9:16', largura: 540, altura: 960 }
  };
  let anoAtualSelecionado = new Date().getFullYear();
  let formatoAtual = 'cartaz';
  let resumoAtual = null;
  let nomeAtual = ''; // nome no cartaz (editável no modal, lembrado no aparelho)
  const cacheCapasProxy = new Map(); // url -> dataUrl (ou null)

  function init() {
    const btn = document.getElementById('btn-ver-retrospectiva');
    if (!btn) return;
    btn.addEventListener('click', abrir);

    const select = document.getElementById('retrospectiva-ano-select');
    if (select) {
      popularSeletorDeAnos(select);
      select.addEventListener('change', () => {
        anoAtualSelecionado = Number(select.value);
        carregar(anoAtualSelecionado);
      });
    }
    const btnBaixar = document.getElementById('btn-baixar-retrospectiva');
    if (btnBaixar) btnBaixar.addEventListener('click', () => gerarImagem('baixar'));
    const btnCompartilhar = document.getElementById('btn-compartilhar-retrospectiva');
    if (btnCompartilhar) btnCompartilhar.addEventListener('click', () => gerarImagem('compartilhar'));
    window.addEventListener('resize', ajustarPrevia);

    console.log('✅ Módulo Retrospectiva pronto.');
  }

  function popularSeletorDeAnos(select) {
    const anoCorrente = new Date().getFullYear();
    const PRIMEIRO_ANO_APP = 2024; // ajuste aqui se sua conta for mais antiga
    const anoMaisAntigo = Math.min(PRIMEIRO_ANO_APP, anoCorrente);
    select.innerHTML = '';
    for (let ano = anoCorrente; ano >= anoMaisAntigo; ano--) {
      const opt = document.createElement('option');
      opt.value = ano;
      opt.textContent = ano;
      select.appendChild(opt);
    }
    select.value = anoCorrente;
  }

  async function abrir() {
    const modalEl = document.getElementById('modal-retrospectiva');
    if (!modalEl || typeof bootstrap === 'undefined') return;
    const modal = new bootstrap.Modal(modalEl);
    modal.show();

    anoAtualSelecionado = new Date().getFullYear();
    const select = document.getElementById('retrospectiva-ano-select');
    if (select) select.value = anoAtualSelecionado;

    await carregar(anoAtualSelecionado);
  }

  async function carregar(ano) {
    const corpo = document.getElementById('retrospectiva-corpo');
    corpo.innerHTML = '<div class="text-center py-5"><span class="spinner-border" role="status"></span></div>';
    definirBotoesAtivos(false);
    try {
      const resumo = await API.enviar({ acao: 'resumoAno', ano });
      if (!resumo || resumo.erro) throw new Error('Resposta inválida da API');
      resumoAtual = resumo;
      renderizar(resumo);
    } catch (e) {
      console.warn('Falha ao montar retrospectiva:', e);
      resumoAtual = null;
      corpo.innerHTML = '<p class="text-danger text-center py-4">Não foi possível montar a retrospectiva agora. Verifique sua conexão e tente de novo.</p>';
    }
  }

  function definirBotoesAtivos(ativo) {
    ['btn-baixar-retrospectiva', 'btn-compartilhar-retrospectiva'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = !ativo;
    });
  }

  const esc = (v) => Util.escapeHTML(v === null || v === undefined ? '' : String(v));
  // Títulos/autores podem vir com espaço sobrando no cadastro; sem limpar,
  // sai “O Conde de Monte Cristo ” com espaço antes da aspa de fechamento.
  const limpo = (v) => String(v === null || v === undefined ? '' : v).trim().replace(/\s+/g, ' ');
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('pt-BR');
  const fmt1 = (n) => (Number(n) || 0).toFixed(1).replace('.', ',');
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  // ---------- Plano de layout: nada pode ser cortado ----------
  // Cada formato tem altura fixa. Antes, o cartaz empilhava todas as
  // seções com tamanhos fixos e o excedente era cortado em silêncio
  // (com 43 capas, o "Livro do ano" saía pela metade nos stories).
  // Agora o layout é planejado: densidade pela quantidade de capas,
  // colunas do mosaico e conjunto de seções escolhidos por uma
  // estimativa de altura que espelha o CSS (css/retrospectiva.css).
  // Stories mostra tudo; cartaz e feed mostram um subconjunto coerente
  // e completo (livro do ano + destaques lado a lado), e ganham
  // comparações/conquistas quando sobra espaço. Como rede de segurança,
  // ajustarParaCaber() mede o cartaz já montado no navegador e condensa
  // mais um degrau se ainda passar da altura — prévia e imagem iguais.
  const ALTURAS = {
    // alturas estimadas (px, margens incluídas) por formato e densidade
    stories: {
      normal:        { pad: 64, cabecalho: 146, numeros: 80, comparacao: 47, capasExtra: 43, livro: 122, destaques: 80, ritmo: 122, ritmoNotas: 30, conquistas: 66, rodape: 44 },
      compacta:      { pad: 50, cabecalho: 135, numeros: 74, comparacao: 42, capasExtra: 36, livro: 105, destaques: 70, ritmo: 92,  ritmoNotas: 28, conquistas: 54, rodape: 38 },
      'muito-compacta': { pad: 44, cabecalho: 130, numeros: 72, comparacao: 40, capasExtra: 32, livro: 98,  destaques: 64, ritmo: 86,  ritmoNotas: 26, conquistas: 50, rodape: 34 }
    },
    cartaz: {
      normal:        { pad: 34, cabecalho: 117, numeros: 70, comparacao: 47, capasExtra: 36, meio: 120, livro: 97, ritmoNotas: 28, conquistas: 60, rodape: 38 },
      compacta:      { pad: 34, cabecalho: 117, numeros: 70, comparacao: 42, capasExtra: 36, meio: 120, livro: 97, ritmoNotas: 28, conquistas: 54, rodape: 38 },
      'muito-compacta': { pad: 30, cabecalho: 112, numeros: 68, comparacao: 40, capasExtra: 32, meio: 112, livro: 88, ritmoNotas: 26, conquistas: 50, rodape: 34 }
    },
    feed: {
      normal:        { pad: 26, cabecalho: 106, numeros: 68, comparacao: 42, capasExtra: 36, meio: 112, livro: 89, ritmoNotas: 28, conquistas: 54, rodape: 38 },
      compacta:      { pad: 26, cabecalho: 106, numeros: 68, comparacao: 42, capasExtra: 36, meio: 112, livro: 89, ritmoNotas: 28, conquistas: 54, rodape: 38 },
      'muito-compacta': { pad: 24, cabecalho: 98, numeros: 66, comparacao: 40, capasExtra: 32, meio: 104, livro: 80, ritmoNotas: 26, conquistas: 50, rodape: 34 }
    }
  };
  const LARGURA_CONTEUDO = { stories: 468, cartaz: 476, feed: 484 };

  // tem: { comparacao, livro, destaques, ritmo, conquistas } (o que os
  // dados sustentam). Retorna densidade, colunas/fileiras do mosaico,
  // seções que entram e a altura estimada total.
  function planejarLayout(formatoChave, qtdCapas, tem) {
    const formato = FORMATOS[formatoChave] || FORMATOS.cartaz;
    tem = tem || {};
    const densidade = qtdCapas > 50 ? 'muito-compacta' : (qtdCapas > 18 ? 'compacta' : 'normal');
    const alt = ALTURAS[formatoChave][densidade];
    const largura = LARGURA_CONTEUDO[formatoChave];
    const minColunas = formatoChave === 'stories' ? 7 : 8;
    const maxColunas = qtdCapas > 50 ? 16 : (formatoChave === 'feed' ? 15 : 13);

    // Conjunto-base de seções por formato (só o que os dados têm).
    const secoes = new Set();
    if (formatoChave === 'stories') {
      if (tem.comparacao) secoes.add('comparacao');
      if (tem.livro) secoes.add('livro');
      if (tem.destaques) secoes.add('destaques');
      if (tem.ritmo) secoes.add('ritmo');
      if (tem.conquistas) secoes.add('conquistas');
    } else {
      if (tem.livro || tem.destaques) secoes.add('meio'); // lado a lado
      if (formatoChave === 'cartaz' && tem.ritmo) secoes.add('ritmoNotas');
    }
    // Ordem de sacrifício se nem com o mosaico mais denso couber:
    // nunca meio cartão cortado — seção inteira sai, ou fica inteira.
    const sacrificaveis = formatoChave === 'stories'
      ? ['comparacao', 'ritmo', 'conquistas', 'destaques']
      : ['ritmoNotas', 'meio'];

    function alturaMosaico(colunas) {
      if (!qtdCapas) return 0;
      const fileiras = Math.ceil(qtdCapas / colunas);
      const capaLargura = (largura - (colunas - 1) * 6) / colunas;
      return alt.capasExtra + fileiras * capaLargura * 1.5 + (fileiras - 1) * 6;
    }
    function estimar(colunas) {
      let total = alt.pad + alt.cabecalho + alt.numeros + alturaMosaico(colunas) + alt.rodape;
      secoes.forEach((s) => { total += alt[s] || 0; });
      // "meio" sem destaques é só o cartão do livro do ano, mais baixo.
      if (secoes.has('meio') && !tem.destaques) total -= (alt.meio - alt.livro);
      return Math.round(total);
    }

    const limite = formato.altura - 12; // margem de segurança
    const fileirasAlvo = formatoChave === 'stories' && densidade === 'muito-compacta' ? 5 : 4;
    let colunas = Math.max(minColunas, Math.min(maxColunas, Math.ceil(qtdCapas / fileirasAlvo) || minColunas));
    while (estimar(colunas) > limite && colunas < maxColunas) colunas++;
    for (const secao of sacrificaveis) {
      if (estimar(colunas) <= limite) break;
      secoes.delete(secao);
      if (secao === 'ritmo' && tem.ritmo) secoes.add('ritmoNotas');
    }
    // Sobrou espaço no cartaz? Comparações e conquistas entram inteiras.
    if (formatoChave === 'cartaz') {
      ['comparacao', 'conquistas'].forEach((secao) => {
        if (tem[secao] && estimar(colunas) + alt[secao] <= limite) secoes.add(secao);
      });
    }
    return {
      formato: formatoChave, densidade, colunas,
      fileiras: qtdCapas ? Math.ceil(qtdCapas / colunas) : 0,
      secoes: Array.from(secoes),
      alturaEstimada: estimar(colunas), alturaFormato: formato.altura
    };
  }

  // Rede de segurança no navegador real: se, mesmo planejado, o cartaz
  // passar da altura do formato (fonte maior, título longo etc.),
  // condensa em degraus até caber. Aplicado na prévia e no clone da
  // imagem, para os dois saírem idênticos.
  function ajustarParaCaber(cartao) {
    if (!cartao || !cartao.clientHeight) return 0;
    let nivel = 0;
    while (nivel < 3 && cartao.scrollHeight > cartao.clientHeight + 1) {
      nivel++;
      cartao.classList.add('retro-ajuste-' + nivel);
    }
    return nivel;
  }

  function estrelas(nota) {
    if (nota === null || nota === undefined || isNaN(nota)) return '';
    const cheias = Math.round(nota);
    let html = '<span class="retro-estrelas" aria-label="nota ' + esc(fmt1(nota)) + ' de 5">';
    for (let i = 1; i <= 5; i++) {
      html += '<span class="' + (i <= cheias ? 'retro-estrela-cheia' : 'retro-estrela-vazia') + '">★</span>';
    }
    return html + '</span>';
  }

  function capaHtml(item, classe) {
    if (item && item.capa) {
      return '<span class="retro-capa ' + classe + '"><img src="' + esc(item.capa) + '" alt="" crossorigin="anonymous" loading="lazy" onerror="this.parentNode.classList.add(\'retro-capa-sem-imagem\');this.remove();"><span class="retro-capa-titulo">' + esc(limpo(item.titulo)) + '</span></span>';
    }
    return '<span class="retro-capa retro-capa-sem-imagem ' + classe + '"><span class="retro-capa-titulo">' + esc(limpo(item && item.titulo)) + '</span></span>';
  }

  function comparacoesHtml(resumo) {
    const partes = [];
    const horas = Number(resumo.horasLidas) || 0;
    if (horas >= 24) partes.push(fmt1(horas / 24) + ' dias inteiros lendo');
    if (resumo.maiorLivro && resumo.maiorLivro.numPag > 0 && resumo.paginasLidas > resumo.maiorLivro.numPag) {
      const vezes = resumo.paginasLidas / resumo.maiorLivro.numPag;
      partes.push('o equivalente a ' + fmt1(vezes) + '× “' + limpo(resumo.maiorLivro.titulo) + '”');
    }
    if (resumo.diasComLeitura > 0 && resumo.paginasLidas > 0) {
      partes.push(fmt(resumo.paginasLidas / resumo.diasComLeitura) + ' páginas por dia de leitura');
    }
    if (!partes.length) return '';
    return '<p class="retro-comparacao">' + esc(partes.join(' · ')) + '</p>';
  }

  // modo: 'grafico' (colunas por mês + notas) ou 'notas' (só a linha
  // de ritmo, para cartaz/feed e para quando o gráfico não couber).
  function ritmoHtml(resumo, modo) {
    const ritmo = resumo.ritmo || {};
    const meses = Array.isArray(ritmo.paginasPorMes) ? ritmo.paginasPorMes : [];
    const maior = Math.max(0, ...meses);
    if (!maior && !ritmo.maiorSequencia) return '';
    const barras = meses.map((paginas, i) => {
      const altura = maior > 0 ? Math.max(3, Math.round((paginas / maior) * 100)) : 3;
      const destaque = paginas === maior && maior > 0;
      return '<span class="retro-mes' + (destaque ? ' retro-mes-destaque' : '') + '" title="' + MESES_CURTOS[i] + ': ' + fmt(paginas) + ' páginas">' +
        '<span class="retro-mes-valor">' + (destaque ? fmt(paginas) : '') + '</span>' +
        '<span class="retro-mes-barra" style="height:' + altura + '%"></span>' +
        '<span class="retro-mes-rotulo">' + MESES_CURTOS[i] + '</span></span>';
    }).join('');
    const notas = [];
    if (ritmo.melhorMes) notas.push('Melhor mês: <strong>' + esc(ritmo.melhorMes.nome) + '</strong> (' + fmt(ritmo.melhorMes.paginas) + ' pág.)');
    if (ritmo.maiorSequencia > 1) notas.push('Maior sequência: <strong>' + fmt(ritmo.maiorSequencia) + ' dias</strong> seguidos');
    if (resumo.velocidadeMedia > 0) notas.push('Velocidade média: <strong>' + esc(fmt1(resumo.velocidadeMedia)) + ' pág/h</strong>');
    if (modo === 'notas') {
      return notas.length
        ? '<section class="retro-ritmo-notas-secao"><p class="retro-ritmo-notas">' + notas.join(' · ') + '</p></section>'
        : '';
    }
    return '<section class="retro-secao retro-ritmo">' +
      '<h4 class="retro-secao-titulo">Páginas por mês</h4>' +
      '<div class="retro-meses">' + barras + '</div>' +
      (notas.length ? '<p class="retro-ritmo-notas">' + notas.join(' · ') + '</p>' : '') +
      '</section>';
  }

  function destaquesHtml(resumo) {
    const itens = [];
    if (resumo.maiorLivro && (!resumo.livroDoAno || limpo(resumo.maiorLivro.titulo) !== limpo(resumo.livroDoAno.titulo))) {
      itens.push({ rotulo: 'Maior livro', valor: limpo(resumo.maiorLivro.titulo), detalhe: fmt(resumo.maiorLivro.numPag) + ' páginas' });
    } else if (resumo.maiorLivro) {
      itens.push({ rotulo: 'Maior livro', valor: fmt(resumo.maiorLivro.numPag) + ' páginas', detalhe: 'também foi o livro do ano' });
    }
    if (resumo.leituraMaisRapida) {
      itens.push({ rotulo: 'Leitura mais rápida', valor: limpo(resumo.leituraMaisRapida.titulo), detalhe: fmt1(resumo.leituraMaisRapida.velocidade) + ' pág/h' });
    }
    if (resumo.autorTop) {
      itens.push({ rotulo: 'Autor do ano', valor: limpo(resumo.autorTop.nome), detalhe: resumo.autorTop.count + (resumo.autorTop.count === 1 ? ' livro' : ' livros') });
    }
    if (resumo.generoTop) {
      itens.push({ rotulo: 'Gênero favorito', valor: limpo(resumo.generoTop.nome), detalhe: resumo.generoTop.count + (resumo.generoTop.count === 1 ? ' livro' : ' livros') });
    }
    if (!itens.length) return '';
    return '<div class="retro-destaques">' + itens.map((item) =>
      '<div class="retro-destaque-item"><span class="retro-destaque-rotulo">' + esc(item.rotulo) + '</span>' +
      '<strong class="retro-destaque-valor">' + esc(item.valor) + '</strong>' +
      '<span class="retro-destaque-detalhe">' + esc(item.detalhe) + '</span></div>').join('') + '</div>';
  }

  function conquistasHtml(resumo) {
    const c = resumo.conquistas;
    if (!c || !c.noAno) return '';
    let html = '<section class="retro-secao retro-conquistas"><span class="retro-conquistas-icone">🏆</span><div>' +
      '<strong>' + fmt(c.noAno) + (c.noAno === 1 ? ' conquista desbloqueada' : ' conquistas desbloqueadas') + ' em ' + esc(resumo.ano) + '</strong>' +
      '<span>' + fmt(c.total) + ' de ' + fmt(c.catalogo) + ' no total';
    if (c.destaque && c.destaque.nome) html += ' · destaque: ' + esc(limpo(c.destaque.nome));
    return html + '</span></div></section>';
  }

  function livroDoAnoHtml(resumo) {
    const livroDoAno = resumo.livroDoAno;
    if (!livroDoAno) return '';
    return '<section class="retro-secao retro-livro-ano">' + capaHtml(livroDoAno, 'retro-capa-destaque') +
      '<div class="retro-livro-ano-texto"><span class="retro-destaque-rotulo">Livro do ano</span>' +
      '<strong class="retro-livro-ano-titulo">' + esc(limpo(livroDoAno.titulo)) + '</strong>' +
      (livroDoAno.autor ? '<span class="retro-livro-ano-autor">' + esc(limpo(livroDoAno.autor)) + '</span>' : '') +
      estrelas(livroDoAno.nota) +
      (livroDoAno.nota !== null && livroDoAno.nota !== undefined
        ? '<span class="retro-livro-ano-nota">nota ' + esc(fmt1(livroDoAno.nota)) + ' de 5</span>' : '') +
      '</div></section>';
  }

  function cartaoHtml(resumo) {
    const marca = limpo(resumo.marca) || limpo(document.title) || 'calixteca';
    const logo = (document.querySelector('[data-app-logo]') || {}).src || 'img/icons/icon-128x128.png';
    const capas = Array.isArray(resumo.capas) ? resumo.capas : [];
    const nome = limpo(nomeAtual) || limpo(resumo.nomeLeitor);
    const comparacao = comparacoesHtml(resumo);
    const destaques = destaquesHtml(resumo);
    const conquistas = conquistasHtml(resumo);
    const ritmo = resumo.ritmo || {};
    const temRitmo = !!((ritmo.paginasPorMes || []).some((n) => n > 0) || ritmo.maiorSequencia > 1 || resumo.velocidadeMedia > 0);
    const plano = planejarLayout(formatoAtual, capas.length, {
      comparacao: !!comparacao, livro: !!resumo.livroDoAno,
      destaques: !!destaques, ritmo: temRitmo, conquistas: !!conquistas
    });
    const tem = (secao) => plano.secoes.includes(secao);
    const livro = livroDoAnoHtml(resumo);
    // Stories empilha livro do ano e destaques; cartaz/feed põem os dois
    // lado a lado — é o que faz o subconjunto caber sem cortar nada.
    const meio = formatoAtual === 'stories'
      ? (tem('livro') ? livro : '') + (tem('destaques') ? destaques : '')
      : (tem('meio')
        ? '<div class="retro-meio">' + livro + destaques + '</div>'
        : '');
    return '<article id="retrospectiva-cartao" class="retro-cartao retro-formato-' + formatoAtual +
      ' retro-densidade-' + plano.densidade + '">' +
      '<header class="retro-cabecalho">' +
        '<p class="retro-marca-topo">' + esc(marca) + ' apresenta</p>' +
        '<h3 class="retro-titulo">Retrospectiva de leitura</h3>' +
        '<div class="retro-ano">' + esc(resumo.ano) + '</div>' +
        '<p class="retro-leitor"' + (nome ? '' : ' hidden') + '>' + esc(nome) + '</p>' +
      '</header>' +
      '<section class="retro-numeros">' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.livrosFinalizados) + '</strong><span>livros finalizados</span></div>' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.paginasLidas) + '</strong><span>páginas lidas</span></div>' +
        '<div class="retro-numero-item"><strong>' + esc(fmt1(resumo.horasLidas)) + 'h</strong><span>de leitura</span></div>' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.diasComLeitura) + '</strong><span>dias com leitura</span></div>' +
      '</section>' +
      (tem('comparacao') ? comparacao : '') +
      (capas.length
        ? '<section class="retro-secao retro-capas-secao"><h4 class="retro-secao-titulo">Os livros do ano</h4>' +
          '<div class="retro-capas" style="--retro-colunas:' + plano.colunas + '">' +
          capas.map((c) => capaHtml(c, 'retro-capa-grade')).join('') + '</div></section>'
        : '') +
      meio +
      (tem('ritmo') ? ritmoHtml(resumo, 'grafico') : '') +
      (tem('ritmoNotas') ? ritmoHtml(resumo, 'notas') : '') +
      (tem('conquistas') ? conquistas : '') +
      '<footer class="retro-rodape"><img src="' + esc(logo) + '" alt="">' + esc(marca) + ' · retrospectiva ' + esc(resumo.ano) + '</footer>' +
      '</article>';
  }

  function renderizar(resumo) {
    const corpo = document.getElementById('retrospectiva-corpo');
    const vazio = !resumo.livrosFinalizados && !resumo.paginasLidas && !resumo.diasComLeitura;
    if (vazio) {
      corpo.innerHTML = '<div class="retro-vazio"><div class="retro-vazio-icone">📚</div>' +
        '<h4>Nada por aqui em ' + esc(resumo.ano) + ' — ainda</h4>' +
        '<p>Quando você finalizar livros e registrar sessões neste ano, a retrospectiva monta o cartaz com capas, destaques e ritmo.</p></div>';
      definirBotoesAtivos(false);
      return;
    }
    const botoes = Object.entries(FORMATOS).map(([chave, f]) =>
      '<button type="button" class="retro-formato-btn' + (chave === formatoAtual ? ' ativo' : '') +
      '" data-formato="' + chave + '" aria-pressed="' + (chave === formatoAtual) + '">' + esc(f.rotulo) + '</button>').join('');
    if (!nomeAtual) {
      try { nomeAtual = localStorage.getItem('retro-nome-cartaz') || ''; } catch (e) { /* sem memória local */ }
    }
    if (!nomeAtual) nomeAtual = limpo(resumo.nomeLeitor);
    corpo.innerHTML =
      '<div class="retro-formatos" role="group" aria-label="Formato da imagem">' + botoes + '</div>' +
      '<label class="retro-nome-campo">Nome no cartaz' +
      '<input type="text" id="retro-nome-input" maxlength="40" autocomplete="name" ' +
      'placeholder="Seu nome" value="' + esc(nomeAtual) + '"></label>' +
      '<div class="retro-previa" id="retro-previa"><div class="retro-previa-escala" id="retro-previa-escala">' +
      cartaoHtml(resumo) + '</div></div>' +
      '<p class="retro-ajuda">Baixe ou compartilhe no formato escolhido — a imagem sai em 1080px de largura, pronta para postar.</p>';
    corpo.querySelectorAll('.retro-formato-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        formatoAtual = btn.dataset.formato;
        renderizar(resumoAtual);
      });
    });
    const inputNome = document.getElementById('retro-nome-input');
    if (inputNome) {
      inputNome.addEventListener('input', () => {
        nomeAtual = inputNome.value;
        try { localStorage.setItem('retro-nome-cartaz', nomeAtual); } catch (e) { /* idem */ }
        const leitor = corpo.querySelector('.retro-leitor');
        if (leitor) {
          leitor.textContent = limpo(nomeAtual);
          leitor.hidden = !limpo(nomeAtual);
        }
      });
    }
    definirBotoesAtivos(true);
    ajustarParaCaber(document.getElementById('retrospectiva-cartao'));
    requestAnimationFrame(ajustarPrevia);
  }

  // A prévia é o cartaz de 540px reduzido para caber no modal.
  function ajustarPrevia() {
    const previa = document.getElementById('retro-previa');
    const escalaEl = document.getElementById('retro-previa-escala');
    const cartao = document.getElementById('retrospectiva-cartao');
    if (!previa || !escalaEl || !cartao) return;
    const formato = FORMATOS[formatoAtual];
    const larguraDisponivel = previa.clientWidth || formato.largura;
    const escala = Math.min(1, larguraDisponivel / formato.largura);
    escalaEl.style.width = formato.largura + 'px';
    escalaEl.style.height = formato.altura + 'px';
    escalaEl.style.transform = 'scale(' + escala + ')';
    previa.style.height = Math.round(formato.altura * escala) + 'px';
  }

  // Capas de origens sem CORS mancham o canvas e o PNG não sai. Antes de
  // renderizar, troca cada capa pelo dataUrl do proxy (com cache); se o
  // proxy falhar, a capa vira bloco com o título — nunca imagem quebrada.
  async function prepararCapas(clone) {
    const imagens = Array.from(clone.querySelectorAll('.retro-capa img'));
    const urls = [...new Set(imagens.map((img) => img.getAttribute('src')).filter((u) => u && u.startsWith('http')))];
    let indice = 0;
    async function trabalhador() {
      while (indice < urls.length) {
        const url = urls[indice++];
        if (!cacheCapasProxy.has(url)) {
          try {
            const resp = await API.enviar({ acao: 'proxyImage', url });
            cacheCapasProxy.set(url, resp && resp.dataUrl ? resp.dataUrl : null);
          } catch (e) {
            cacheCapasProxy.set(url, null);
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, urls.length) }, trabalhador));
    imagens.forEach((img) => {
      const dataUrl = cacheCapasProxy.get(img.getAttribute('src'));
      if (dataUrl) {
        img.removeAttribute('crossorigin');
        img.src = dataUrl;
      } else if ((img.getAttribute('src') || '').startsWith('http')) {
        img.parentNode.classList.add('retro-capa-sem-imagem');
        img.remove();
      }
    });
    await Promise.all(Array.from(clone.querySelectorAll('img')).map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = resolve;
        setTimeout(resolve, 3000); // nunca travar a geração esperando imagem
      });
    }));
  }

  async function gerarImagem(modo) {
    if (!resumoAtual) return;
    if (typeof html2canvas === 'undefined') {
      Util.toast('Biblioteca de imagem não carregada. Tente recarregar a página.', 'warning');
      return;
    }
    const botao = document.getElementById(modo === 'compartilhar'
      ? 'btn-compartilhar-retrospectiva' : 'btn-baixar-retrospectiva');
    const textoOriginal = botao ? botao.innerHTML : '';
    definirBotoesAtivos(false);
    if (botao) botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Gerando...';

    const formato = FORMATOS[formatoAtual];
    const palco = document.createElement('div');
    palco.className = 'retro-palco';
    palco.innerHTML = cartaoHtml(resumoAtual);
    document.body.appendChild(palco);
    try {
      const clone = palco.querySelector('.retro-cartao');
      await prepararCapas(clone);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      ajustarParaCaber(clone);
      const canvas = await html2canvas(clone, {
        backgroundColor: null, scale: 2, useCORS: true, allowTaint: false,
        width: formato.largura, height: formato.altura,
        windowWidth: formato.largura, windowHeight: formato.altura
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Não foi possível gerar a imagem.');
      const nomeArquivo = 'retrospectiva-leitura-' + resumoAtual.ano + '-' + formatoAtual + '.png';
      const arquivo = new File([blob], nomeArquivo, { type: 'image/png' });
      if (modo === 'compartilhar' && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], title: 'Retrospectiva de leitura ' + resumoAtual.ano });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nomeArquivo;
        a.click();
        URL.revokeObjectURL(url);
        Util.toast(modo === 'compartilhar'
          ? 'Compartilhamento não disponível aqui — imagem baixada.'
          : 'Imagem baixada!', 'success');
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return; // pessoa cancelou o compartilhar
      console.error(e);
      Util.toast('Erro ao gerar imagem.', 'danger');
    } finally {
      palco.remove();
      if (botao) botao.innerHTML = textoOriginal;
      definirBotoesAtivos(!!resumoAtual);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, _formatos: FORMATOS, _planejarLayout: planejarLayout, _cartaoHtml: cartaoHtml, _ajustarParaCaber: ajustarParaCaber };
})();
