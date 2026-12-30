const Anotacoes = (() => {
  let todasAnotacoes = [];
  let livrosCache = [];
  let editandoId = null;
  let excluindoId = null;
  let formularioLigado = false;
  let exclusaoLigada = false;

  async function init() {
    const page = document.getElementById('page-anotacoes');
    if (!page || !page.classList.contains('active')) return;

    console.log('📝 Carregando Anotações...');
    await carregarLivrosCache();
    await carregarTodasAnotacoes();
    configurarPesquisa();
    configurarFormularioEdicao();
    configurarExclusao();
    carregarGrifos();
    document.getElementById('tab-grifos')?.addEventListener('shown.bs.tab', carregarGrifos);
    console.log('✅ Módulo Anotações pronto.');
  }

  // ===== Grifos feitos no leitor (EPUB e PDF) =====
  // Os grifos ficam salvos no localStorage por livro (chave calixteca_highlights_*
  // — ver js/leitor.js), não na planilha. Aqui só juntamos tudo pra exibir numa
  // lista só, agrupada por livro.
  function carregarGrifos() {
    const container = document.getElementById('lista-grifos');
    if (!container) return;

    const grupos = {}; // chave do livro -> { titulo, autor, vinculado, itens: [] }

    for (const chaveStorage of Util.lsNomes('calixteca_highlights_')) {
      let itens;
      try {
        itens = JSON.parse(Util.lsGet(chaveStorage) || '[]');
      } catch (e) { continue; }
      if (!Array.isArray(itens) || itens.length === 0) continue;

      const chaveLivro = chaveStorage.replace('calixteca_highlights_', '');
      let titulo = 'Livro não identificado';
      let autor = '';
      let vinculado = false;

      if (chaveLivro.startsWith('id_')) {
        const livroID = chaveLivro.replace('id_', '');
        const livro = livrosCache.find(l => l.ID === livroID);
        if (livro) {
          titulo = livro.Título || titulo;
          autor = livro.Autor || '';
          vinculado = true;
        } else {
          titulo = 'Livro removido da biblioteca';
        }
      } else if (chaveLivro.startsWith('titulo_')) {
        // Ainda não vinculado à biblioteca — o melhor que temos é o slug do título
        titulo = chaveLivro.replace('titulo_', '').replace(/-/g, ' ');
        titulo = titulo.charAt(0).toUpperCase() + titulo.slice(1);
      }

      grupos[chaveLivro] = { titulo, autor, vinculado, itens };
    }

    const chavesLivros = Object.keys(grupos);
    if (chavesLivros.length === 0) {
      container.innerHTML = '<p class="text-muted text-center py-4">Nenhum grifo ainda. Selecione um trecho no leitor e toque em "Grifar".</p>';
      return;
    }

    container.innerHTML = chavesLivros.map(chave => {
      const grupo = grupos[chave];
      const itensOrdenados = [...grupo.itens].sort((a, b) => new Date(b.data) - new Date(a.data));
      return `
        <div class="card mb-3 shadow-sm">
          <div class="card-header fw-bold d-flex justify-content-between align-items-center">
            <span>${Util.escapeHTML(grupo.titulo)}${grupo.autor ? ' — ' + Util.escapeHTML(grupo.autor) : ''}</span>
            ${!grupo.vinculado ? '<span class="badge bg-secondary">não vinculado</span>' : ''}
          </div>
          <ul class="list-group list-group-flush">
            ${itensOrdenados.map(h => `
              <li class="list-group-item" style="border-left: 4px solid ${h.cor || '#ffe58a'};">
                <blockquote class="blockquote mb-1" style="font-size: 0.95rem;">${Util.escapeHTML(h.texto)}</blockquote>
                <small class="text-muted">${h.tipo === 'pdf' ? `Página ${h.pagina}` : 'EPUB'} · ${Util.formatDate ? Util.formatDate(h.data) : new Date(h.data).toLocaleDateString('pt-BR')}</small>
              </li>
            `).join('')}
          </ul>
        </div>`;
    }).join('');
  }

  async function carregarLivrosCache() {
    try {
      const resp = await API.enviar({ acao: 'listBooks' });
      if (Array.isArray(resp)) {
        livrosCache = resp;
      }
    } catch (e) {
      console.warn('Erro ao carregar livros para cache de anotações', e);
    }
  }

  async function carregarTodasAnotacoes() {
    try {
      const resp = await API.enviar({ acao: 'listNotes', livroID: '' });
      if (Array.isArray(resp)) {
        todasAnotacoes = resp;
        DB.salvarAnotacoes(resp).catch(e => console.warn('Cache anotações falhou:', e));
      }
    } catch (e) {
      console.warn('Falha na API, tentando cache offline...');
      const cached = await DB.obterAnotacoes();
      if (cached.length > 0) {
        todasAnotacoes = cached;
        Util.toast('Modo offline - dados do último acesso.', 'info');
      }
    }
    renderizarAnotacoes(todasAnotacoes);
  }

  function aplicarPesquisa() {
    const searchInput = document.getElementById('anotacoes-search');
    const termo = searchInput ? searchInput.value.toLowerCase().trim() : '';
    if (!termo) {
      renderizarAnotacoes(todasAnotacoes);
      return;
    }
    const filtradas = todasAnotacoes.filter(anot => {
      const livro = livrosCache.find(l => l.ID === anot.LivroID);
      const nomeLivro = livro ? livro.Título + ' ' + livro.Autor : '';
      const campos = [
        nomeLivro,
        anot.Capítulo || '',
        anot.Trecho || '',
        anot['Comentário'] || '',
        anot.Resumo || '',
        anot.Categoria || ''
      ];
      return campos.some(campo => String(campo || '').toLowerCase().includes(termo));
    });
    renderizarAnotacoes(filtradas);
  }

  function configurarPesquisa() {
    const searchInput = document.getElementById('anotacoes-search');
    if (searchInput && !searchInput.dataset.ligado) {
      searchInput.dataset.ligado = '1';
      searchInput.addEventListener('input', aplicarPesquisa);
    }
  }

  // ===== Editar anotação =====
  function abrirEdicao(anotacao) {
    editandoId = anotacao.ID;

    const selectLivro = document.getElementById('editar-anotacao-livro');
    const livrosOrdenados = [...livrosCache].sort((a, b) =>
      String(a.Título || '').localeCompare(String(b.Título || ''), 'pt-BR'));
    selectLivro.innerHTML = livrosOrdenados.map(l =>
      `<option value="${Util.escapeHTML(l.ID)}">${Util.escapeHTML(l.Título || 'Sem título')}${l.Autor ? ' — ' + Util.escapeHTML(l.Autor) : ''}</option>`
    ).join('');
    selectLivro.value = anotacao.LivroID || '';

    const selectCategoria = document.getElementById('editar-anotacao-categoria');
    const categoria = anotacao.Categoria || 'Geral';
    if (![...selectCategoria.options].some(o => o.value === categoria)) {
      const opcao = document.createElement('option');
      opcao.value = categoria;
      opcao.textContent = categoria;
      selectCategoria.appendChild(opcao);
    }
    selectCategoria.value = categoria;

    document.getElementById('editar-anotacao-capitulo').value = anotacao.Capítulo || '';
    document.getElementById('editar-anotacao-pagina').value = anotacao.Página || '';
    document.getElementById('editar-anotacao-resumo').value = anotacao.Resumo || '';
    document.getElementById('editar-anotacao-trecho').value = anotacao.Trecho || '';
    document.getElementById('editar-anotacao-comentario').value = anotacao['Comentário'] || '';

    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-editar-anotacao'));
    modal.show();
  }

  function configurarFormularioEdicao() {
    if (formularioLigado) return;
    const form = document.getElementById('form-editar-anotacao');
    if (!form) return;
    formularioLigado = true;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!editandoId) return;

      const dados = {
        id: editandoId,
        livroID: document.getElementById('editar-anotacao-livro').value || null,
        categoria: document.getElementById('editar-anotacao-categoria').value || 'Geral',
        capitulo: document.getElementById('editar-anotacao-capitulo').value.trim(),
        pagina: document.getElementById('editar-anotacao-pagina').value.trim(),
        resumo: document.getElementById('editar-anotacao-resumo').value.trim(),
        trecho: document.getElementById('editar-anotacao-trecho').value.trim(),
        comentario: document.getElementById('editar-anotacao-comentario').value.trim()
      };

      if (!dados.resumo && !dados.trecho && !dados.comentario) {
        Util.toast('A anotação precisa de algum texto: resumo, trecho ou comentário.', 'warning');
        return;
      }

      const botao = document.getElementById('btn-salvar-anotacao');
      botao.disabled = true;
      try {
        const resp = await API.enviar({ acao: 'updateNote', anotacao: dados });
        const atualizada = resp && resp.anotacao;
        const indice = todasAnotacoes.findIndex(a => String(a.ID) === String(editandoId));
        if (indice >= 0 && atualizada) todasAnotacoes[indice] = atualizada;
        DB.salvarAnotacoes(todasAnotacoes).catch(() => {});
        bootstrap.Modal.getInstance(document.getElementById('modal-editar-anotacao'))?.hide();
        aplicarPesquisa();
        Util.toast('Anotação atualizada.', 'success');
      } catch (erro) {
        console.error('Erro ao editar anotação:', erro);
        Util.toast('Não consegui salvar a anotação. Confira a conexão e tente de novo.', 'danger');
      } finally {
        botao.disabled = false;
      }
    });
  }

  // ===== Excluir anotação =====
  function abrirExclusao(anotacao) {
    excluindoId = anotacao.ID;
    const livro = livrosCache.find(l => l.ID === anotacao.LivroID);
    const texto = anotacao.Trecho || anotacao['Comentário'] || anotacao.Resumo || '(sem texto)';
    document.getElementById('excluir-anotacao-texto').textContent =
      texto.length > 240 ? texto.slice(0, 240) + '…' : texto;
    document.getElementById('excluir-anotacao-livro').textContent = livro
      ? `${livro.Título || ''}${livro.Autor ? ' — ' + livro.Autor : ''}` : '';
    bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-excluir-anotacao')).show();
  }

  function configurarExclusao() {
    if (exclusaoLigada) return;
    const botao = document.getElementById('btn-confirmar-excluir-anotacao');
    if (!botao) return;
    exclusaoLigada = true;

    botao.addEventListener('click', async () => {
      if (!excluindoId) return;
      botao.disabled = true;
      try {
        await API.enviar({ acao: 'deleteNote', id: excluindoId });
        todasAnotacoes = todasAnotacoes.filter(a => String(a.ID) !== String(excluindoId));
        excluindoId = null;
        DB.salvarAnotacoes(todasAnotacoes).catch(() => {});
        bootstrap.Modal.getInstance(document.getElementById('modal-excluir-anotacao'))?.hide();
        aplicarPesquisa();
        Util.toast('Anotação excluída.', 'success');
      } catch (erro) {
        console.error('Erro ao excluir anotação:', erro);
        Util.toast('Não consegui excluir a anotação. Confira a conexão e tente de novo.', 'danger');
      } finally {
        botao.disabled = false;
      }
    });
  }

  function abrirModalCompartilhamento(trecho, livro, autor, urlCapa) {
    const modalElement = document.getElementById('modal-compartilhar-citacao');
    const existingModal = bootstrap.Modal.getInstance(modalElement);
    if (existingModal && modalElement.classList.contains('show')) {
      existingModal.hide();
      modalElement.addEventListener('hidden.bs.modal', () => {
        configurarEAbrirModal(trecho, livro, autor, urlCapa);
      }, { once: true });
    } else {
      configurarEAbrirModal(trecho, livro, autor, urlCapa);
    }
  }

  function configurarEAbrirModal(trecho, livro, autor, urlCapa) {
    const modalElement = document.getElementById('modal-compartilhar-citacao');

    document.getElementById('citacao-texto').textContent = `"${trecho}"`;
    document.getElementById('citacao-livro').textContent = livro;
    document.getElementById('citacao-autor').textContent = autor;

    const cartao = document.getElementById('cartao-citacao');
    let formatoAtual = 'feed';

    // --- CORES DE FUNDO ---
    const containerCores = document.getElementById('cores-predefinidas');
    if (containerCores) {
      const coresPredefinidas = [
        { nome: 'Escuro padrão', valor: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', corTexto: '#fff' },
        { nome: 'Roxo elegante', valor: 'linear-gradient(135deg, #4c1d95 0%, #1e1b4b 100%)', corTexto: '#fff' },
        { nome: 'Azul sereno', valor: 'linear-gradient(135deg, #1e3a5f 0%, #0f172a 100%)', corTexto: '#fff' },
        { nome: 'Verde natureza', valor: 'linear-gradient(135deg, #064e3b 0%, #022c22 100%)', corTexto: '#fff' },
        { nome: 'Vinho', valor: 'linear-gradient(135deg, #4c0519 0%, #1f0808 100%)', corTexto: '#fff' },
        { nome: 'Claro limpo', valor: '#f8f9fa', corTexto: '#1e293b' },
        { nome: 'Sépia', valor: '#f5e6d3', corTexto: '#3e2723' },
        { nome: 'Preto', valor: '#000000', corTexto: '#ffffff' }
      ];
      containerCores.innerHTML = '';
      coresPredefinidas.forEach(tema => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-sm btn-outline-secondary';
        btn.style.background = tema.valor;
        btn.style.color = tema.corTexto;
        btn.style.border = '1px solid var(--border-color)';
        btn.textContent = tema.nome;
        btn.addEventListener('click', () => {
          cartao.style.background = tema.valor;
          cartao.style.color = tema.corTexto;
        });
        containerCores.appendChild(btn);
      });
    }

    // --- CAPA DO LIVRO ---
    const btnCapa = document.getElementById('btn-fundo-capa');
    if (btnCapa) {
      btnCapa.onclick = async () => {
        if (!urlCapa) {
          Util.toast('Este livro não possui capa cadastrada.', 'warning');
          return;
        }
        try {
          const resp = await API.enviar({ acao: 'proxyImage', url: urlCapa });
          if (resp && resp.dataUrl) {
            cartao.style.background = `url(${resp.dataUrl}) center/cover no-repeat`;
            cartao.style.color = '#fff';
          }
        } catch (e) {
          Util.toast('Falha ao carregar capa.', 'danger');
        }
      };
    }

    // --- GRADIENTE ALEATÓRIO ---
    const btnGradiente = document.getElementById('btn-fundo-gradiente');
    if (btnGradiente) {
      btnGradiente.onclick = () => {
        const cores = ['#1e293b', '#0f172a', '#4c1d95', '#1e3a5f', '#064e3b', '#4c0519', '#1e1b4b'];
        const c1 = cores[Math.floor(Math.random() * cores.length)];
        const c2 = cores[Math.floor(Math.random() * cores.length)];
        cartao.style.background = `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`;
        cartao.style.color = '#ffffff';
      };
    }

    // --- TAMANHO DA FONTE ---
    // Citação longa começa com fonte (e capa) menores para caber no cartão;
    // o controle deslizante continua livre para ajustar depois.
    const rangeFonte = document.getElementById('range-tamanho-fonte');
    const tamanhoTrecho = String(trecho || '').length;
    const fonteInicial = tamanhoTrecho <= 160 ? 20 :
      tamanhoTrecho <= 260 ? 18 :
      tamanhoTrecho <= 380 ? 16 : 14;
    document.getElementById('citacao-texto').style.fontSize = (fonteInicial / 16) + 'rem';
    // O controle manual é o teto: a fonte efetiva só diminui abaixo dele
    // quando a citação não cabe no formato fixo (ver ajustarCartaoAoFormato).
    let fonteTeto = fonteInicial;
    if (rangeFonte) {
      rangeFonte.value = fonteInicial;
      rangeFonte.oninput = (e) => {
        fonteTeto = Number(e.target.value) || fonteInicial;
        ajustarCartaoAoFormato();
      };
    }
    let capaAlturaBase = 150;
    let capaLarguraBase = 110;

    // --- CAPA DO LIVRO (entre o texto e o nome do livro/autor) ---
    const capaWrap = document.getElementById('citacao-capa-wrap');
    const capaImg = document.getElementById('citacao-capa');
    const checkCapa = document.getElementById('check-capa-citacao');
    let capaCarregada = false;

    function atualizarVisibilidadeCapa() {
      if (!capaWrap) return;
      const mostrar = capaCarregada && (!checkCapa || checkCapa.checked);
      capaWrap.style.display = mostrar ? 'flex' : 'none';
    }

    if (capaWrap && capaImg) {
      capaCarregada = false;
      const tamanhoTrechoCapa = String(trecho || '').length;
      capaAlturaBase = tamanhoTrechoCapa > 380 ? 100 : tamanhoTrechoCapa > 260 ? 120 : 150;
      capaLarguraBase = tamanhoTrechoCapa > 380 ? 80 : tamanhoTrechoCapa > 260 ? 90 : 110;
      capaImg.style.maxHeight = capaAlturaBase + 'px';
      capaImg.style.maxWidth = capaLarguraBase + 'px';
      capaImg.removeAttribute('src');
      capaImg.alt = livro ? `Capa de ${livro}` : '';
      atualizarVisibilidadeCapa();
      if (checkCapa) {
        checkCapa.checked = true;
        checkCapa.disabled = !urlCapa;
        checkCapa.onchange = () => { atualizarVisibilidadeCapa(); ajustarCartaoAoFormato(); };
      }
      if (urlCapa) {
        // Token para ignorar a resposta se outro cartão for aberto antes.
        const tokenCapa = String(Date.now()) + Math.random();
        capaImg.dataset.token = tokenCapa;
        const mostrarCapa = (src, crossOrigin) => {
          if (capaImg.dataset.token !== tokenCapa) return;
          if (crossOrigin) capaImg.crossOrigin = 'anonymous';
          else capaImg.removeAttribute('crossorigin');
          capaImg.onload = () => {
            if (capaImg.dataset.token !== tokenCapa) return;
            capaCarregada = true;
            atualizarVisibilidadeCapa();
            ajustarCartaoAoFormato();
          };
          capaImg.onerror = () => {
            if (capaImg.dataset.token !== tokenCapa) return;
            capaCarregada = false;
            atualizarVisibilidadeCapa();
            ajustarCartaoAoFormato();
          };
          capaImg.src = src;
        };
        if (/^(data:|blob:)/i.test(urlCapa) || urlCapa.startsWith(window.location.origin)) {
          mostrarCapa(urlCapa, false);
        } else {
          // Via proxy (dataUrl) para a capa entrar na imagem exportada sem
          // contaminar o canvas; se o proxy falhar, tenta direto com CORS
          // e, sem CORS, a capa simplesmente não aparece.
          API.enviar({ acao: 'proxyImage', url: urlCapa })
            .then(resp => {
              if (resp && resp.dataUrl) mostrarCapa(resp.dataUrl, false);
              else mostrarCapa(urlCapa, true);
            })
            .catch(() => mostrarCapa(urlCapa, true));
        }
      }
    }

    // --- ALINHAMENTO ---
    const botoesAlign = document.querySelectorAll('#modal-compartilhar-citacao [data-align]');
    const textoCitacao = document.getElementById('citacao-texto');
    function aplicarAlinhamento(alinhamento) {
      botoesAlign.forEach(b => b.classList.toggle('active', b.dataset.align === alinhamento));
      if (textoCitacao) textoCitacao.style.textAlign = alinhamento;
      // No justificado, título/autor e capa ficam centralizados; nos demais,
      // acompanham o alinhamento escolhido, como já era.
      cartao.style.textAlign = alinhamento === 'justify' ? 'center' : alinhamento;
      if (capaWrap) {
        capaWrap.style.justifyContent =
          alinhamento === 'left' ? 'flex-start' :
          alinhamento === 'right' ? 'flex-end' : 'center';
      }
    }
    botoesAlign.forEach(btn => {
      btn.onclick = () => aplicarAlinhamento(btn.dataset.align);
    });
    aplicarAlinhamento('center');

    // --- CARTÃO NO FORMATO FIXO ---
    // Stories é sempre 9:16 e Feed sempre 1:1: o cartão NÃO cresce além do
    // formato. Citação longa cabe reduzindo a fonte (a partir do teto do
    // controle manual), os espaçamentos e, se preciso, a capa.
    function ajustarCartaoAoFormato() {
      const largura = cartao.clientWidth;
      if (!largura || !textoCitacao) return;
      const alturaFormato = formatoAtual === 'stories' ? largura * 16 / 9 : largura;
      cartao.style.height = alturaFormato + 'px';
      cartao.style.minHeight = '0';

      const logo = document.getElementById('citacao-logo');
      const livroEl = document.getElementById('citacao-livro');
      const autorEl = document.getElementById('citacao-autor');

      function alturaConteudo() {
        const estilo = getComputedStyle(cartao);
        let total = parseFloat(estilo.paddingTop) + parseFloat(estilo.paddingBottom);
        for (const filho of cartao.children) {
          const estiloFilho = getComputedStyle(filho);
          if (estiloFilho.display === 'none') continue;
          total += filho.offsetHeight +
            (filho.style.marginTop === 'auto' ? 0 : parseFloat(estiloFilho.marginTop) || 0) +
            (parseFloat(estiloFilho.marginBottom) || 0);
        }
        return total;
      }
      const cabe = () => alturaConteudo() <= alturaFormato + 1;

      function aplicar(fonte, compacto, fatorCapa) {
        cartao.style.padding = compacto ? '1.5rem' : '2rem';
        textoCitacao.style.fontSize = (fonte / 16) + 'rem';
        textoCitacao.style.lineHeight = fonte >= 16 ? '1.6' : fonte >= 13 ? '1.5' : '1.42';
        textoCitacao.style.marginBottom = compacto ? '1rem' : '1.5rem';
        if (capaWrap) capaWrap.style.marginBottom = compacto ? '0.75rem' : '1.25rem';
        if (capaImg) {
          capaImg.style.maxHeight = Math.round(capaAlturaBase * fatorCapa) + 'px';
          capaImg.style.maxWidth = Math.round(capaLarguraBase * fatorCapa) + 'px';
        }
        if (logo) logo.style.marginTop = compacto ? '1rem' : '2rem';
        if (livroEl) livroEl.style.fontSize = compacto ? '0.95rem' : '';
        if (autorEl) autorEl.style.fontSize = compacto ? '0.85rem' : '0.9rem';
      }

      // 1) Como antes: fonte do controle, espaçamentos cheios.
      aplicar(fonteTeto, false, 1);
      if (cabe()) return;
      // 2) Espaçamentos compactos, ainda na fonte do controle.
      aplicar(fonteTeto, true, 1);
      if (cabe()) return;
      // 3) Reduz a fonte abaixo do teto (e a capa junto, se apertar).
      for (let fonte = fonteTeto - 0.5; fonte >= 10; fonte -= 0.5) {
        aplicar(fonte, true, fonte >= 14 ? 1 : fonte >= 12 ? 0.8 : 0.65);
        if (cabe()) return;
      }
      // 4) Citação muito longa: capa mínima e fonte menor, sem cortar nada.
      for (let fonte = Math.min(fonteTeto, 11); fonte >= 8.5; fonte -= 0.5) {
        aplicar(fonte, true, 0.5);
        cartao.style.padding = '1rem';
        textoCitacao.style.lineHeight = '1.35';
        if (cabe()) return;
      }
    }
    if (textoCitacao) textoCitacao.oninput = ajustarCartaoAoFormato;
    // Rotação/redimensionamento muda a largura: refaz a proporção fixa.
    modalElement._ajustarCartaoCitacao = ajustarCartaoAoFormato;
    if (!modalElement.dataset.resizeCitacao) {
      modalElement.dataset.resizeCitacao = '1';
      window.addEventListener('resize', () => {
        if (modalElement.classList.contains('show') && modalElement._ajustarCartaoCitacao) {
          modalElement._ajustarCartaoCitacao();
        }
      });
    }

    // --- FORMATO (FEED / STORIES) ---
    function definirFormato(formato) {
      formatoAtual = formato;
      const btnFeed = document.querySelector('#modal-compartilhar-citacao [data-format="feed"]');
      const btnStories = document.querySelector('#modal-compartilhar-citacao [data-format="stories"]');
      cartao.classList.remove('format-feed', 'format-stories');
      if (formato === 'stories') {
        cartao.classList.add('format-stories');
        btnStories.classList.add('active');
        btnFeed.classList.remove('active');
      } else {
        cartao.classList.add('format-feed');
        btnFeed.classList.add('active');
        btnStories.classList.remove('active');
      }
      ajustarCartaoAoFormato();
    }

    const btnFeed = document.querySelector('#modal-compartilhar-citacao [data-format="feed"]');
    const btnStories = document.querySelector('#modal-compartilhar-citacao [data-format="stories"]');
    if (btnFeed) btnFeed.onclick = () => definirFormato('feed');
    if (btnStories) btnStories.onclick = () => definirFormato('stories');
    definirFormato('feed');

    // --- BOTÃO DE DOWNLOAD COM FEEDBACK ---
    const btnDownload = document.getElementById('btn-baixar-citacao');
    if (btnDownload) {
      btnDownload.onclick = async () => {
        const textoOriginal = btnDownload.innerHTML;
        btnDownload.disabled = true;
        btnDownload.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Gerando...';

        try {
          // Garante a capa já carregada antes de desenhar o cartão.
          if (capaImg && capaWrap && capaWrap.style.display !== 'none' && capaImg.src && !capaImg.complete) {
            await Promise.race([
              capaImg.decode ? capaImg.decode().catch(() => {}) : Promise.resolve(),
              new Promise(resolve => setTimeout(resolve, 3000))
            ]);
          }
          ajustarCartaoAoFormato();
          const canvas = await html2canvas(cartao, {
            backgroundColor: null,
            scale: 2,
            useCORS: true,
            allowTaint: true
          });
          canvas.toBlob(blob => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `citacao-${livro.replace(/\s+/g, '-').toLowerCase()}.png`;
            a.click();
            URL.revokeObjectURL(url);
            Util.toast('Imagem baixada!', 'success');
          }, 'image/png');
        } catch (erro) {
          console.error(erro);
          Util.toast('Erro ao gerar imagem.', 'danger');
        } finally {
          btnDownload.disabled = false;
          btnDownload.innerHTML = textoOriginal;
        }
      };
    }


    // --- ABRIR O MODAL ---
    const modal = new bootstrap.Modal(modalElement);
    modal.show();

    modalElement.addEventListener('shown.bs.modal', () => {
      ajustarCartaoAoFormato();
      document.getElementById('btn-baixar-citacao')?.focus();
    }, { once: true });
  }

  // --- RENDERIZAR ANOTAÇÕES (POST-IT) ---
  function renderizarAnotacoes(lista) {
    const container = document.getElementById('lista-anotacoes');
    if (!container) return;
    container.innerHTML = '';

    if (lista.length === 0) {
      container.innerHTML = `
        <div class="empty-state text-center text-muted py-5">
          <i class="fas fa-sticky-note fa-3x mb-3"></i>
          <p>Nenhuma anotação encontrada.</p>
        </div>`;
      return;
    }

    lista.forEach(a => {
      const livro = livrosCache.find(l => l.ID === a.LivroID);
      const nomeLivro = livro ? livro.Título : 'Livro desconhecido';
      const nomeAutor = livro ? livro.Autor : 'Autor desconhecido';
      const urlCapa = livro ? (livro.URLCapa || livro.ImagemCapa || '') : '';
      const trecho = a.Trecho || a['Comentário'] || '';

      const div = document.createElement('div');
      div.className = 'anotacao-card d-flex flex-column';
      div.dataset.id = a.ID;

      div.innerHTML = `
        <div class="cabecalho d-flex justify-content-between align-items-center mb-2">
          <span class="badge bg-secondary">${Util.escapeHTML(a.Categoria) || 'Geral'}</span>
          <div class="d-flex align-items-center gap-1">
            <button class="btn btn-sm btn-link p-0 text-secondary editar-anotacao"
                    title="Editar anotação" aria-label="Editar anotação">
              <i class="fas fa-pen"></i>
            </button>
            <button class="btn btn-sm btn-link p-0 text-secondary excluir-anotacao"
                    title="Excluir anotação" aria-label="Excluir anotação">
              <i class="fas fa-trash"></i>
            </button>
            ${trecho ? `
            <button class="btn btn-sm btn-link p-0 text-secondary compartilhar-anotacao" 
                    title="Compartilhar como citação" 
                    data-trecho="${trecho.replace(/"/g, '&quot;')}" 
                    data-livro="${nomeLivro}" 
                    data-autor="${nomeAutor}" 
                    data-capa="${urlCapa}">
              <i class="fas fa-camera"></i>
            </button>` : ''}
            <span class="data text-muted" style="font-size:0.7rem; white-space:nowrap;">
              ${a.Data ? new Date(a.Data).toLocaleDateString('pt-BR') : ''}
            </span>
          </div>
        </div>

        <div class="titulo-livro mb-2" style="font-size:0.85rem; font-weight:500; color:#333;">
          ${Util.escapeHTML(nomeLivro)} – ${Util.escapeHTML(nomeAutor)}
        </div>

        ${a.Capítulo ? `<p class="mb-1"><strong>Capítulo:</strong> ${Util.escapeHTML(a.Capítulo)}</p>` : ''}
        ${a.Página ? `<p class="mb-1"><strong>Página:</strong> ${Util.escapeHTML(a.Página)}</p>` : ''}
        ${a.Resumo ? `<p class="mb-1"><strong>Resumo:</strong> ${Util.escapeHTML(a.Resumo)}</p>` : ''}
        ${a.Trecho ? `<blockquote class="blockquote mb-1">${Util.escapeHTML(a.Trecho)}</blockquote>` : ''}
        ${a['Comentário'] ? `<p class="mb-0 fst-italic text-secondary">${Util.escapeHTML(a['Comentário'])}</p>` : ''}
      `;

      container.appendChild(div);
    });

    container.querySelectorAll('.editar-anotacao').forEach((btn, indice) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        abrirEdicao(lista[indice]);
      });
    });

    container.querySelectorAll('.excluir-anotacao').forEach((btn, indice) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        abrirExclusao(lista[indice]);
      });
    });

    container.querySelectorAll('.compartilhar-anotacao').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const trecho = btn.dataset.trecho;
        const livro = btn.dataset.livro;
        const autor = btn.dataset.autor;
        const capa = btn.dataset.capa;
        abrirModalCompartilhamento(trecho, livro, autor, capa);
      });
    });
  }

  async function destacarAnotacao(id) {
    if (!todasAnotacoes.length) {
      await carregarLivrosCache();
      await carregarTodasAnotacoes();
    }
    requestAnimationFrame(() => {
      const card = document.querySelector(`.anotacao-card[data-id="${CSS.escape(String(id))}"]`);
      if (!card) return;
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('anotacao-destacada');
      setTimeout(() => card.classList.remove('anotacao-destacada'), 2500);
    });
  }

  return { init, destacarAnotacao, abrirModalCompartilhamento };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => Anotacoes.init());
} else {
  Anotacoes.init();
}
