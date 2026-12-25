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
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('pt-BR');
  const fmt1 = (n) => (Number(n) || 0).toFixed(1).replace('.', ',');
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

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
      return '<span class="retro-capa ' + classe + '"><img src="' + esc(item.capa) + '" alt="" crossorigin="anonymous" loading="lazy" onerror="this.parentNode.classList.add(\'retro-capa-sem-imagem\');this.remove();"><span class="retro-capa-titulo">' + esc(item.titulo || '') + '</span></span>';
    }
    return '<span class="retro-capa retro-capa-sem-imagem ' + classe + '"><span class="retro-capa-titulo">' + esc((item && item.titulo) || '') + '</span></span>';
  }

  function comparacoesHtml(resumo) {
    const partes = [];
    const horas = Number(resumo.horasLidas) || 0;
    if (horas >= 24) partes.push(fmt1(horas / 24) + ' dias inteiros lendo');
    if (resumo.maiorLivro && resumo.maiorLivro.numPag > 0 && resumo.paginasLidas > resumo.maiorLivro.numPag) {
      const vezes = resumo.paginasLidas / resumo.maiorLivro.numPag;
      partes.push('o equivalente a ' + fmt1(vezes) + '× “' + resumo.maiorLivro.titulo + '”');
    }
    if (resumo.diasComLeitura > 0 && resumo.paginasLidas > 0) {
      partes.push(fmt(resumo.paginasLidas / resumo.diasComLeitura) + ' páginas por dia de leitura');
    }
    if (!partes.length) return '';
    return '<p class="retro-comparacao">' + esc(partes.join(' · ')) + '</p>';
  }

  function ritmoHtml(resumo) {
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
    return '<section class="retro-secao retro-ritmo">' +
      '<h4 class="retro-secao-titulo">Páginas por mês</h4>' +
      '<div class="retro-meses">' + barras + '</div>' +
      (notas.length ? '<p class="retro-ritmo-notas">' + notas.join(' · ') + '</p>' : '') +
      '</section>';
  }

  function destaquesHtml(resumo) {
    const itens = [];
    if (resumo.maiorLivro && (!resumo.livroDoAno || resumo.maiorLivro.titulo !== resumo.livroDoAno.titulo)) {
      itens.push({ rotulo: 'Maior livro', valor: resumo.maiorLivro.titulo, detalhe: fmt(resumo.maiorLivro.numPag) + ' páginas' });
    } else if (resumo.maiorLivro) {
      itens.push({ rotulo: 'Maior livro', valor: fmt(resumo.maiorLivro.numPag) + ' páginas', detalhe: 'também foi o livro do ano' });
    }
    if (resumo.leituraMaisRapida) {
      itens.push({ rotulo: 'Leitura mais rápida', valor: resumo.leituraMaisRapida.titulo, detalhe: fmt1(resumo.leituraMaisRapida.velocidade) + ' pág/h' });
    }
    if (resumo.autorTop) {
      itens.push({ rotulo: 'Autor do ano', valor: resumo.autorTop.nome, detalhe: resumo.autorTop.count + (resumo.autorTop.count === 1 ? ' livro' : ' livros') });
    }
    if (resumo.generoTop) {
      itens.push({ rotulo: 'Gênero favorito', valor: resumo.generoTop.nome, detalhe: resumo.generoTop.count + (resumo.generoTop.count === 1 ? ' livro' : ' livros') });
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
    if (c.destaque && c.destaque.nome) html += ' · destaque: ' + esc(c.destaque.nome);
    return html + '</span></div></section>';
  }

  function cartaoHtml(resumo) {
    const marca = resumo.marca || document.title || 'calixteca';
    const logo = (document.querySelector('[data-app-logo]') || {}).src || 'img/icons/icon-128x128.png';
    const capas = Array.isArray(resumo.capas) ? resumo.capas : [];
    // Mosaico de capas dimensionado para caber no formato sem cortar o
    // rodapé: stories comporta 5 fileiras; cartaz/feed, 3.
    const fileiras = formatoAtual === 'stories' ? 5 : 3;
    const colunas = Math.max(5, Math.min(formatoAtual === 'stories' ? 9 : 15,
      Math.ceil(capas.length / fileiras) || 5));
    const livroDoAno = resumo.livroDoAno;
    return '<article id="retrospectiva-cartao" class="retro-cartao retro-formato-' + formatoAtual + '">' +
      '<header class="retro-cabecalho">' +
        '<p class="retro-marca-topo">' + esc(marca) + ' apresenta</p>' +
        '<h3 class="retro-titulo">Retrospectiva de leitura</h3>' +
        '<div class="retro-ano">' + esc(resumo.ano) + '</div>' +
        (resumo.nomeLeitor ? '<p class="retro-leitor">' + esc(resumo.nomeLeitor) + '</p>' : '') +
      '</header>' +
      '<section class="retro-numeros">' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.livrosFinalizados) + '</strong><span>livros finalizados</span></div>' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.paginasLidas) + '</strong><span>páginas lidas</span></div>' +
        '<div class="retro-numero-item"><strong>' + esc(fmt1(resumo.horasLidas)) + 'h</strong><span>de leitura</span></div>' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.diasComLeitura) + '</strong><span>dias com leitura</span></div>' +
      '</section>' +
      comparacoesHtml(resumo) +
      (capas.length
        ? '<section class="retro-secao retro-capas-secao"><h4 class="retro-secao-titulo">Os livros do ano</h4>' +
          '<div class="retro-capas" style="--retro-colunas:' + colunas + '">' +
          capas.map((c) => capaHtml(c, 'retro-capa-grade')).join('') + '</div></section>'
        : '') +
      (livroDoAno
        ? '<section class="retro-secao retro-livro-ano">' + capaHtml(livroDoAno, 'retro-capa-destaque') +
          '<div class="retro-livro-ano-texto"><span class="retro-destaque-rotulo">Livro do ano</span>' +
          '<strong class="retro-livro-ano-titulo">' + esc(livroDoAno.titulo) + '</strong>' +
          (livroDoAno.autor ? '<span class="retro-livro-ano-autor">' + esc(livroDoAno.autor) + '</span>' : '') +
          estrelas(livroDoAno.nota) +
          (livroDoAno.nota !== null && livroDoAno.nota !== undefined
            ? '<span class="retro-livro-ano-nota">nota ' + esc(fmt1(livroDoAno.nota)) + ' de 5</span>' : '') +
          '</div></section>'
        : '') +
      destaquesHtml(resumo) +
      ritmoHtml(resumo) +
      conquistasHtml(resumo) +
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
    corpo.innerHTML =
      '<div class="retro-formatos" role="group" aria-label="Formato da imagem">' + botoes + '</div>' +
      '<div class="retro-previa" id="retro-previa"><div class="retro-previa-escala" id="retro-previa-escala">' +
      cartaoHtml(resumo) + '</div></div>' +
      '<p class="retro-ajuda">Baixe ou compartilhe no formato escolhido — a imagem sai em 1080px de largura, pronta para postar.</p>';
    corpo.querySelectorAll('.retro-formato-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        formatoAtual = btn.dataset.formato;
        renderizar(resumoAtual);
      });
    });
    definirBotoesAtivos(true);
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

  return { init, _formatos: FORMATOS };
})();
