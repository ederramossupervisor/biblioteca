const Biblioteca = (() => {
  let livros = [];
  let statusFiltro = '';
  let colecaoFiltro = '';
  let ordemColecao = 'publicacao'; // 'publicacao' | 'leitura' (Etapa 3)
  let visualizacao = 'grade'; // 'grade' (prateleira visual) | 'lista'
  const filtroColecaoSelect = document.getElementById('biblioteca-filtro-colecao');
  const ordemColecaoSelect = document.getElementById('biblioteca-ordem-colecao');
  const grid = document.getElementById('biblioteca-grid');
  const searchInput = document.getElementById('biblioteca-search');
  const contador = document.getElementById('biblioteca-contador');
  const btnVerGrade = document.getElementById('biblioteca-ver-grade');
  const btnVerLista = document.getElementById('biblioteca-ver-lista');
  const btnLimparFiltros = document.getElementById('biblioteca-limpar-filtros');

  async function init() {
    if (!grid) return;
    try {
      const salva = Util.getPreference('biblioteca_visualizacao', 'grade');
      if (salva === 'lista' || salva === 'grade') visualizacao = salva;
    } catch (_) { /* preferência local indisponível: fica na grade */ }
    aplicarVisualizacao(false);
    await carregarLivros();
    configurarEventos();
    console.log('✅ Módulo Biblioteca pronto.');
  }

  function aplicarVisualizacao(salvar = true) {
    if (grid) {
      grid.classList.toggle('modo-grade', visualizacao === 'grade');
      grid.classList.toggle('modo-lista', visualizacao === 'lista');
    }
    if (btnVerGrade) {
      btnVerGrade.classList.toggle('active', visualizacao === 'grade');
      btnVerGrade.setAttribute('aria-pressed', String(visualizacao === 'grade'));
    }
    if (btnVerLista) {
      btnVerLista.classList.toggle('active', visualizacao === 'lista');
      btnVerLista.setAttribute('aria-pressed', String(visualizacao === 'lista'));
    }
    if (salvar) {
      try { Util.setPreference('biblioteca_visualizacao', visualizacao); } catch (_) {}
    }
  }

  function definirVisualizacao(modo) {
    if (modo !== 'grade' && modo !== 'lista') return;
    visualizacao = modo;
    aplicarVisualizacao(true);
    aplicarFiltros();
  }

  function limparFiltros() {
    statusFiltro = '';
    colecaoFiltro = '';
    ordemColecao = 'publicacao';
    if (searchInput) searchInput.value = '';
    if (filtroColecaoSelect) filtroColecaoSelect.value = '';
    if (ordemColecaoSelect) ordemColecaoSelect.value = 'publicacao';
    document.querySelectorAll('#biblioteca-filtros-status .chip-filtro').forEach(chip => {
      const ativo = !chip.dataset.status;
      chip.classList.toggle('active', ativo);
      chip.setAttribute('aria-pressed', String(ativo));
    });
    aplicarFiltros();
  }

  async function carregarLivros() {
    // Mostra o que já temos em IndexedDB na hora (stale-while-revalidate),
    // sem esperar a rede pra pintar a tela.
    let temCacheLocal = false;
    try {
      const cached = await DB.obterLivros();
      if (cached && cached.length > 0) {
        livros = cached;
        temCacheLocal = true;
        aplicarFiltros();
      }
    } catch (e) {
      console.warn('Falha ao ler cache local de livros:', e);
    }

    try {
      const resp = await API.enviar({ acao: 'listAllBooks' });
      if (Array.isArray(resp)) {
        livros = resp;
        DB.salvarLivros(resp).catch(e => console.warn('Cache livros falhou:', e));
        aplicarFiltros();
      } else if (resp && resp.erro) {
        throw new Error(resp.erro);
      }
    } catch (e) {
      console.warn('Falha na API ao atualizar livros.');
      if (temCacheLocal) {
        Util.toast('Modo offline - dados do último acesso.', 'info');
      } else {
        Util.toast('Sem conexão e nenhum dado em cache.', 'danger');
      }
    }
  }

  function configurarEventos() {
    let debounceTimer = null;
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(aplicarFiltros, 150);
    });

    if (filtroColecaoSelect) {
      filtroColecaoSelect.addEventListener('change', () => {
        colecaoFiltro = filtroColecaoSelect.value || '';
        aplicarFiltros();
      });
    }
    if (ordemColecaoSelect) {
      ordemColecaoSelect.addEventListener('change', () => {
        ordemColecao = ordemColecaoSelect.value || 'publicacao';
        aplicarFiltros();
      });
    }

    document.querySelectorAll('#biblioteca-filtros-status .chip-filtro').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#biblioteca-filtros-status .chip-filtro').forEach(c => {
          c.classList.remove('active');
          c.setAttribute('aria-pressed', 'false');
        });
        chip.classList.add('active');
        chip.setAttribute('aria-pressed', 'true');
        statusFiltro = chip.dataset.status || '';
        aplicarFiltros();
      });
    });

    if (btnVerGrade) btnVerGrade.addEventListener('click', () => definirVisualizacao('grade'));
    if (btnVerLista) btnVerLista.addEventListener('click', () => definirVisualizacao('lista'));
    if (btnLimparFiltros) btnLimparFiltros.addEventListener('click', limparFiltros);

    // Botão flutuante de adicionar livro (canto da página Biblioteca)
    const btnFabAdicionar = document.getElementById('btn-fab-adicionar-livro');
    if (btnFabAdicionar) {
      btnFabAdicionar.addEventListener('click', () => {
        if (typeof activatePageGlobal === 'function') {
          activatePageGlobal('adicionar');
        }
      });
    }
  }

  function textoSeguro(valor) {
    return String(valor === null || valor === undefined ? '' : valor).toLowerCase();
  }

  function chaveColecao(nome) {
    return String(nome || '').trim().replace(/\s+/g, ' ').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  // Coleções do livro: primária + vínculos (Etapa 3). Livros em cache
  // antigo podem não ter Colecoes — cai para a primária.
  function colecoesDoLivro(l) {
    if (Array.isArray(l.Colecoes) && l.Colecoes.length) return l.Colecoes;
    const nome = String(l.Colecao || '').trim().replace(/\s+/g, ' ');
    return nome ? [{ nome, numero: l.ColecaoNumero || '', total: l.ColecaoTotal || '',
      ordemPublicacao: null, ordemLeitura: null, papel: 'principal', seriePai: '', primaria: true }] : [];
  }
  function entradaColecao(l, chave) {
    return colecoesDoLivro(l).find(c => chaveColecao(c.nome) === chave) || null;
  }
  function atualizarOpcoesColecao() {
    const nomes = [];
    const vistos = new Set();
    livros.forEach(l => {
      colecoesDoLivro(l).forEach(c => {
        const nome = String(c.nome || '').trim().replace(/\s+/g, ' ');
        if (!nome) return;
        const chave = chaveColecao(nome);
        if (vistos.has(chave)) return;
        vistos.add(chave);
        nomes.push(nome);
      });
    });
    nomes.sort((a, b) => a.localeCompare(b));
    if (filtroColecaoSelect) {
      const atual = colecaoFiltro;
      filtroColecaoSelect.innerHTML = '<option value="">Todas as coleções/séries</option>' +
        nomes.map(n => `<option value="${Util.escapeHTML(n)}">${Util.escapeHTML(n)}</option>`).join('');
      filtroColecaoSelect.value = nomes.includes(atual) ? atual : '';
      colecaoFiltro = filtroColecaoSelect.value;
    }
    const datalist = document.getElementById('colecoes-sugeridas');
    if (datalist) {
      datalist.innerHTML = nomes.map(n => `<option value="${Util.escapeHTML(n)}"></option>`).join('');
    }
  }

  function correspondeBusca(livro, termo) {
    if (!termo) return true;
    return textoSeguro(livro.Título).includes(termo) ||
      textoSeguro(livro.Subtítulo).includes(termo) ||
      textoSeguro(livro.Obra).includes(termo) ||
      colecoesDoLivro(livro).some(c => textoSeguro(c.nome).includes(termo) || textoSeguro(c.seriePai).includes(termo)) ||
      textoSeguro(livro.Autor).includes(termo) ||
      textoSeguro(livro.Tags).includes(termo);
  }

  function atualizarContadoresStatus(base) {
    // Semântica: os contadores respeitam a busca e a coleção/série atuais,
    // mas ignoram o chip de status selecionado. Assim cada número mostra
    // quantos livros apareceriam ao tocar naquele chip, sem mudar a busca.
    document.querySelectorAll('[data-contador-status]').forEach(el => {
      const status = el.dataset.contadorStatus || '';
      const total = status ? base.filter(l => l.Status === status).length : base.length;
      el.textContent = String(total);
      const chip = el.closest('.chip-filtro');
      if (chip) {
        const rotulo = status || 'Todos';
        chip.setAttribute('aria-label', `${rotulo}: ${total} ${total === 1 ? 'livro' : 'livros'}`);
      }
    });
  }

  function aplicarFiltros() {
    atualizarOpcoesColecao();
    let base = [...livros];

    if (colecaoFiltro) {
      const chave = chaveColecao(colecaoFiltro);
      base = base.filter(l => !!entradaColecao(l, chave));
    }
    // Seletor de ordem só aparece dentro de uma coleção com ordem de leitura.
    if (ordemColecaoSelect) {
      const chaveAtual = chaveColecao(colecaoFiltro);
      const temOrdemLeitura = !!colecaoFiltro && base.some(l => {
        const e = entradaColecao(l, chaveAtual);
        return e && e.ordemLeitura != null;
      });
      ordemColecaoSelect.classList.toggle('d-none', !temOrdemLeitura);
      if (!temOrdemLeitura && ordemColecao !== 'publicacao') {
        ordemColecao = 'publicacao';
        ordemColecaoSelect.value = 'publicacao';
      }
    }

    const termo = searchInput ? searchInput.value.trim().toLowerCase() : '';
    if (termo) base = base.filter(l => correspondeBusca(l, termo));

    atualizarContadoresStatus(base);

    let filtrados = statusFiltro ? base.filter(l => l.Status === statusFiltro) : [...base];

    if (colecaoFiltro) {
      // Dentro da coleção/série: ordem de publicação (nº) ou de leitura,
      // conforme o seletor; sem ordem/número vai para o fim.
      const chave = chaveColecao(colecaoFiltro);
      const valorOrdem = (l) => {
        const e = entradaColecao(l, chave) || {};
        if (ordemColecao === 'leitura' && e.ordemLeitura != null) return Number(e.ordemLeitura);
        if (e.ordemPublicacao != null) return Number(e.ordemPublicacao);
        return Number(e.numero) || Infinity;
      };
      filtrados.sort((a, b) => {
        const na = valorOrdem(a);
        const nb = valorOrdem(b);
        if (na !== nb) return na - nb;
        return (a.Título || '').localeCompare(b.Título || '');
      });
    } else {
      filtrados.sort((a, b) => {
        // Prioridade: Lendo = 0, outros = 1
        const statusA = (a.Status === 'Lendo') ? 0 : 1;
        const statusB = (b.Status === 'Lendo') ? 0 : 1;
        if (statusA !== statusB) return statusA - statusB;
        // Empate: ordena por título
        return (a.Título || '').localeCompare(b.Título || '');
      });
    }

    const temFiltro = !!(statusFiltro || colecaoFiltro || termo);
    if (contador) {
      if (!livros.length) contador.textContent = 'Nenhum livro cadastrado';
      else if (temFiltro) contador.textContent = `${filtrados.length} de ${livros.length} ${livros.length === 1 ? 'livro' : 'livros'}`;
      else contador.textContent = `${livros.length} ${livros.length === 1 ? 'livro' : 'livros'} na biblioteca`;
    }
    if (btnLimparFiltros) btnLimparFiltros.classList.toggle('d-none', !temFiltro);
    renderizarGrade(filtrados);
  }

  function escaparAtributo(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Estrelas em meias notas: cada metade é um botão real (toque/teclado),
  // sem abrir o modal do card. Clicar no valor atual limpa a avaliação.
  function renderizarEstrelas(nota, livroID, editavel = false) {
    return AvaliacaoLivro.html(nota, {
      editavel, compacto: true, campo: 'nota', rotulo: 'Nota geral', livroID
    });
  }

  const PROPRIEDADES_AVALIACAO = {
    nota: 'Nota', notaEscrita: 'NotaEscrita',
    notaHistoriaConteudo: 'NotaHistoriaConteudo', notaImpactoPessoal: 'NotaImpactoPessoal'
  };
  // Salvamento da avaliação: feedback otimista na hora + fila serializada
  // por livro. Antes, a estrela só mudava quando a API respondia; um
  // segundo toque impaciente no mesmo valor era lido como "limpar" e as
  // requisições disputavam entre si (além de empilhar toast verde).
  // Agora: toque repetido no mesmo valor enquanto salva é ignorado,
  // toques em valores/campos diferentes coalescem no último estado e
  // só uma requisição por livro voa de cada vez.
  const filasAvaliacao = new Map();
  function normalizarValorCampo(campo, valor) {
    const nota = AvaliacaoLivro.normalizar(valor);
    return campo === 'nota' ? (nota || 0) : nota;
  }
  function filaAvaliacao(livro) {
    const chave = String(livro.ID);
    let fila = filasAvaliacao.get(chave);
    if (!fila) {
      const confirmados = {};
      Object.keys(PROPRIEDADES_AVALIACAO).forEach((campo) => {
        confirmados[campo] = normalizarValorCampo(campo, livro[PROPRIEDADES_AVALIACAO[campo]]);
      });
      fila = {
        livroID: livro.ID, livroRef: livro, confirmados,
        pendentes: new Map(), emVoo: null, rodando: false, estado: 'salvo'
      };
      filasAvaliacao.set(chave, fila);
    }
    fila.livroRef = livro;
    return fila;
  }
  function campoOcupadoAvaliacao(fila, campo) {
    return fila.pendentes.has(campo) || !!(fila.emVoo && fila.emVoo.has(campo));
  }
  function textoEstadoAvaliacao(estado) {
    if (estado === 'salvando') return 'Salvando…';
    if (estado === 'erro') return 'Não salvou — confira a conexão e toque de novo.';
    return 'Salvo';
  }
  function atualizarIndicadorAvaliacao(livroID) {
    const painel = document.getElementById('avaliacao-ficha');
    if (!painel || String(painel.dataset.livroId) !== String(livroID)) return;
    const fila = filasAvaliacao.get(String(livroID));
    const indicador = painel.querySelector('.avaliacao-status');
    if (!fila || !indicador) return;
    indicador.textContent = textoEstadoAvaliacao(fila.estado);
    indicador.dataset.estado = fila.estado;
  }
  function livroAtualDaFila(fila) {
    return livros.find(l => String(l.ID) === String(fila.livroID)) || fila.livroRef;
  }
  async function processarFilaAvaliacao(fila) {
    if (fila.rodando) return;
    fila.rodando = true;
    try {
      while (fila.pendentes.size) {
        const lote = new Map(fila.pendentes);
        fila.pendentes.clear();
        fila.emVoo = lote;
        fila.estado = 'salvando';
        atualizarIndicadorAvaliacao(fila.livroID);
        try {
          const resposta = await API.enviar({
            acao: 'updateBook', id: fila.livroID, book: Object.fromEntries(lote)
          });
          if (resposta && resposta.erro) throw new Error(resposta.erro);
          lote.forEach((valor, campo) => { fila.confirmados[campo] = valor; });
          fila.estado = fila.pendentes.size ? 'salvando' : 'salvo';
        } catch (e) {
          // Rollback só dos campos sem toque mais novo esperando; os
          // demais critérios/nota confirmados ficam como estão.
          const livro = livroAtualDaFila(fila);
          let reverteu = false;
          lote.forEach((valor, campo) => {
            if (fila.pendentes.has(campo)) return;
            const propriedade = PROPRIEDADES_AVALIACAO[campo];
            if (livro && normalizarValorCampo(campo, livro[propriedade]) === valor) {
              livro[propriedade] = fila.confirmados[campo];
              reverteu = true;
            }
          });
          fila.estado = fila.pendentes.size ? 'salvando' : 'erro';
          Util.toast('Erro ao salvar avaliação', 'danger');
          if (reverteu) atualizarUIAvaliacao(fila.livroID);
        } finally {
          fila.emVoo = null;
          atualizarIndicadorAvaliacao(fila.livroID);
        }
      }
    } finally {
      fila.rodando = false;
      atualizarIndicadorAvaliacao(fila.livroID);
    }
  }
  // Registra um toque. Retorna true se o estado visual mudou (quem
  // chamou re-renderiza na hora); false para toque repetido no mesmo
  // valor enquanto o salvamento anterior ainda não assentou.
  function registrarAvaliacao(livro, campo, valorClicado, direto = false) {
    if (!livro || !PROPRIEDADES_AVALIACAO[campo]) return false;
    const fila = filaAvaliacao(livro);
    const propriedade = PROPRIEDADES_AVALIACAO[campo];
    const atual = normalizarValorCampo(campo, livro[propriedade]);
    const clicado = normalizarValorCampo(campo, valorClicado);
    if (campoOcupadoAvaliacao(fila, campo) && atual === clicado) return false;
    const novoValor = (!direto && atual === clicado)
      ? (campo === 'nota' ? 0 : null)
      : clicado;
    if (novoValor === atual && !campoOcupadoAvaliacao(fila, campo)) return false;
    livro[propriedade] = novoValor;
    fila.pendentes.set(campo, novoValor);
    fila.estado = 'salvando';
    processarFilaAvaliacao(fila);
    atualizarIndicadorAvaliacao(livro.ID);
    return true;
  }
  function valorAtualAvaliacao(livro, campo) {
    const propriedade = PROPRIEDADES_AVALIACAO[campo];
    return AvaliacaoLivro.normalizar(livro && propriedade ? livro[propriedade] : null);
  }
  // Re-renderiza painel (se aberto neste livro) e grade após rollback.
  function atualizarUIAvaliacao(livroID) {
    const livro = livros.find(l => String(l.ID) === String(livroID));
    const painel = document.getElementById('avaliacao-ficha');
    if (livro && painel && String(painel.dataset.livroId) === String(livroID)) {
      rerenderizarPainelAvaliacao(livro);
    }
    aplicarFiltros();
  }
  function rerenderizarPainelAvaliacao(livro) {
    const painel = document.getElementById('avaliacao-ficha');
    if (!painel) return;
    const ativo = document.activeElement;
    const foco = ativo && painel.contains(ativo) && ativo.classList.contains('avaliacao-metade')
      ? { campo: ativo.dataset.campoAvaliacao, valor: ativo.dataset.valorEstrela }
      : null;
    painel.outerHTML = painelAvaliacaoHTML(livro);
    ligarPainelAvaliacao(livro);
    if (foco) {
      document.querySelector(
        `#avaliacao-ficha .avaliacao-metade[data-campo-avaliacao="${foco.campo}"][data-valor-estrela="${foco.valor}"]`
      )?.focus({ preventScroll: true });
    }
  }

  function painelAvaliacaoHTML(livro) {
    const nota = AvaliacaoLivro.normalizar(livro.Nota);
    const criterios = AvaliacaoLivro.valoresCriterios(livro);
    const media = AvaliacaoLivro.mediaCriterios(criterios);
    const sugestao = AvaliacaoLivro.sugestaoNotaGeral(criterios);
    const fila = filasAvaliacao.get(String(livro.ID));
    const estado = fila ? fila.estado : 'salvo';
    return `
      <div class="avaliacao-painel" id="avaliacao-ficha" data-livro-id="${escaparAtributo(livro.ID)}">
        <div class="avaliacao-linha avaliacao-geral">
          <span class="avaliacao-rotulo">Nota geral</span>
          <div>${AvaliacaoLivro.html(nota, { editavel: true, campo: 'nota', rotulo: 'Nota geral', livroID: livro.ID })}</div>
          <span class="avaliacao-valor">${nota === null ? 'Sem nota' : `${AvaliacaoLivro.formatar(nota)} de 5 — ${AvaliacaoLivro.ancora(nota)}`}</span>
        </div>
        <div class="avaliacao-criterios-titulo">Critérios opcionais</div>
        ${AvaliacaoLivro.CRITERIOS.map((criterio) => {
          const valor = criterios[criterio.campo];
          return `<div class="avaliacao-linha">
            <span class="avaliacao-rotulo">${criterio.rotulo}</span>
            <div>${AvaliacaoLivro.html(valor, { editavel: true, campo: criterio.campo, rotulo: criterio.rotulo, livroID: livro.ID })}</div>
            <span class="avaliacao-valor">${valor === null ? 'Não avaliado' : `${AvaliacaoLivro.formatar(valor)} de 5 — ${AvaliacaoLivro.ancora(valor)}`}</span>
          </div>`;
        }).join('')}
        ${media !== null ? `<div class="avaliacao-sugestao">
          <span>Média dos critérios preenchidos: ${media.toFixed(1).replace('.', ',')} (sugestão: ${AvaliacaoLivro.formatar(sugestao)}). A nota geral não muda sozinha.</span>
          <button type="button" class="btn btn-sm btn-outline-primary" id="btn-usar-media-criterios-ficha">Usar média como nota geral</button>
        </div>` : '<div class="avaliacao-ajuda mt-2">Toque na metade esquerda de uma estrela para meia nota; toque de novo no mesmo valor para limpar.</div>'}
        <div class="avaliacao-status" data-estado="${estado}" role="status" aria-live="polite">${textoEstadoAvaliacao(estado)}</div>
      </div>`;
  }
  function ligarPainelAvaliacao(livro) {
    const painel = document.getElementById('avaliacao-ficha');
    if (!painel) return;
    painel.querySelectorAll('.avaliacao-metade').forEach(botao => {
      botao.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const campo = botao.dataset.campoAvaliacao;
        const valor = Number(botao.dataset.valorEstrela);
        // Feedback imediato: re-renderiza antes de qualquer resposta.
        if (registrarAvaliacao(livro, campo, valor)) {
          rerenderizarPainelAvaliacao(livro);
          if (campo === 'nota') aplicarFiltros();
        }
      });
      botao.addEventListener('keydown', e => e.stopPropagation());
    });
    painel.querySelector('#btn-usar-media-criterios-ficha')?.addEventListener('click', () => {
      const sugestao = AvaliacaoLivro.sugestaoNotaGeral(livro);
      if (sugestao === null) return;
      if (registrarAvaliacao(livro, 'nota', sugestao, true)) {
        rerenderizarPainelAvaliacao(livro);
        aplicarFiltros();
      }
    });
  }

  function volumesDaObra(livro) {
    if (!livro.Obra) return [];
    return livros.filter(l => (l.Obra || '').toLowerCase() === livro.Obra.toLowerCase())
      .sort((a, b) => (Number(a.VolumeNumero) || 0) - (Number(b.VolumeNumero) || 0));
  }
  function progressoObraTexto(livro) {
    const vols = volumesDaObra(livro);
    const fin = vols.filter(v => v.Status === 'Finalizado').length;
    const pag = vols.reduce((s, v) => s + (Number(v.NúmeroPáginas) || 0), 0);
    const lidas = vols.reduce((s, v) => s + (Number(v.PáginasLidas) || 0), 0);
    return `Obra: ${fin} de ${livro.VolumeTotal} volumes finalizados · ${lidas} de ${pag} páginas`;
  }

  function progressoLivro(livro) {
    const total = Number(livro.NúmeroPáginas) || 0;
    const lidas = Number(livro.PáginasLidas) || 0;
    if (total <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((lidas / total) * 100)));
  }

  function capaHTML(livro, classeExtra = '') {
    const titulo = livro.Título || 'Sem título';
    if (livro.URLCapa) {
      return `<div class="livro-capa ${classeExtra}"><img src="${escaparAtributo(livro.URLCapa)}" alt="Capa de ${escaparAtributo(titulo)}" loading="lazy"></div>`;
    }
    return `<div class="livro-capa livro-capa-vazia ${classeExtra}" aria-hidden="true"><i class="fas fa-book"></i><span>${Util.escapeHTML(titulo)}</span></div>`;
  }

  function seloStatusHTML(livro) {
    const status = livro.Status || 'Sem status';
    const icone = status === 'Finalizado' ? '<i class="fas fa-check" aria-hidden="true"></i> ' : '';
    return `<span class="badge livro-status ${getStatusBadgeClass(status)}">${icone}${Util.escapeHTML(status)}</span>`;
  }

  function contextoCurto(livro) {
    const partes = [];
    if (livro.Obra && Number(livro.VolumeTotal) > 1) {
      partes.push(`Vol. ${livro.VolumeNumero || '?'} de ${livro.VolumeTotal}`);
    }
    const colecoes = colecoesDoLivro(livro);
    const principal = colecoes.find(c => c.primaria) || colecoes[0];
    if (principal) partes.push(`${principal.nome}${principal.numero ? ' nº ' + principal.numero : ''}`);
    return partes.join(' · ');
  }

  function badgesCompletasHTML(livro) {
    const badges = [seloStatusHTML(livro)];
    if (livro.Obra && Number(livro.VolumeTotal) > 1) {
      badges.push(`<span class="badge livro-badge-contexto">${Util.escapeHTML(livro.Obra)} · vol. ${Util.escapeHTML(livro.VolumeNumero || '?')} de ${Util.escapeHTML(livro.VolumeTotal)}</span>`);
    }
    colecoesDoLivro(livro).forEach(c => {
      badges.push(`<span class="badge ${c.primaria ? 'livro-badge-colecao' : 'livro-badge-contexto'}">${Util.escapeHTML(c.nome)}${c.numero ? ' nº ' + Util.escapeHTML(c.numero) : ''}</span>`);
    });
    return badges.join('');
  }

  function progressoHTML(livro, compacto = false) {
    const status = livro.Status || '';
    const progresso = progressoLivro(livro);
    if (['Lendo', 'Relendo', 'Pausado'].includes(status)) {
      const total = Number(livro.NúmeroPáginas) || 0;
      const lidas = Number(livro.PáginasLidas) || 0;
      const detalhe = total > 0 ? `${lidas} de ${total} páginas` : 'Progresso ainda sem total de páginas';
      return `<div class="livro-progresso ${compacto ? 'livro-progresso-compacto' : ''}">
        <div class="livro-progresso-linha"><span>${progresso}%</span>${compacto ? '' : `<span>${detalhe}</span>`}</div>
        <div class="progress" role="progressbar" aria-label="Progresso de leitura" aria-valuenow="${progresso}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${progresso}%"></div></div>
      </div>`;
    }
    if (status === 'Finalizado') {
      return `<div class="livro-finalizado"><i class="fas fa-circle-check" aria-hidden="true"></i> Leitura concluída${progresso ? ` · ${progresso}%` : ''}</div>`;
    }
    return '';
  }

  function mostrarEstrelasNaGrade(livro) {
    return (Number(livro.Nota) || 0) > 0 || livro.Status === 'Finalizado';
  }

  function cardGradeHTML(livro) {
    const titulo = livro.Título || 'Sem título';
    const contexto = contextoCurto(livro);
    return `<article class="livro-card livro-card-grade" data-id="${escaparAtributo(livro.ID)}" tabindex="0" role="button" aria-label="Abrir detalhes de ${escaparAtributo(titulo)}">
      <div class="livro-capa-wrap">${capaHTML(livro)}<span class="livro-status-sobre-capa">${seloStatusHTML(livro)}</span></div>
      <div class="livro-card-corpo">
        <h2 class="livro-titulo" title="${escaparAtributo(titulo)}">${Util.escapeHTML(titulo)}</h2>
        <p class="livro-autor" title="${escaparAtributo(livro.Autor || 'Autor desconhecido')}">${Util.escapeHTML(livro.Autor) || 'Autor desconhecido'}</p>
        ${contexto ? `<p class="livro-contexto" title="${escaparAtributo(contexto)}">${Util.escapeHTML(contexto)}</p>` : ''}
        ${progressoHTML(livro, true)}
        ${mostrarEstrelasNaGrade(livro) ? `<div class="livro-nota">${renderizarEstrelas(livro.Nota, livro.ID, true)}</div>` : ''}
      </div>
    </article>`;
  }

  function cardListaHTML(livro) {
    const titulo = livro.Título || 'Sem título';
    return `<article class="livro-card livro-card-lista" data-id="${escaparAtributo(livro.ID)}" tabindex="0" role="button" aria-label="Abrir detalhes de ${escaparAtributo(titulo)}">
      ${capaHTML(livro)}
      <div class="livro-card-corpo">
        <h2 class="livro-titulo">${Util.escapeHTML(titulo)}</h2>
        <p class="livro-autor">${Util.escapeHTML(livro.Autor) || 'Autor desconhecido'}</p>
        <div class="livro-badges">${badgesCompletasHTML(livro)}</div>
        ${livro.Obra && Number(livro.VolumeTotal) > 1 ? `<p class="livro-obra-progresso">${Util.escapeHTML(progressoObraTexto(livro))}</p>` : ''}
        ${progressoHTML(livro, false)}
        <div class="livro-nota">${renderizarEstrelas(livro.Nota, livro.ID, true)}</div>
      </div>
      <i class="fas fa-chevron-right livro-card-seta" aria-hidden="true"></i>
    </article>`;
  }

  function renderizarGrade(livrosFiltrados) {
    aplicarVisualizacao(false);
    if (!livrosFiltrados.length) {
      const bibliotecaVazia = livros.length === 0;
      grid.innerHTML = `<div class="biblioteca-vazia" role="status">
        <span class="biblioteca-vazia-icone" aria-hidden="true"><i class="fas ${bibliotecaVazia ? 'fa-book-open' : 'fa-magnifying-glass'}"></i></span>
        <h2>${bibliotecaVazia ? 'Sua biblioteca ainda está vazia' : 'Nenhum livro com esses filtros'}</h2>
        <p>${bibliotecaVazia ? 'Quando você cadastrar o primeiro livro, ele aparece aqui na prateleira.' : 'Tente outra busca ou limpe os filtros para ver a biblioteca inteira.'}</p>
        ${bibliotecaVazia ? '' : '<button type="button" class="btn btn-primary biblioteca-vazia-limpar"><i class="fas fa-filter-circle-xmark me-1" aria-hidden="true"></i>Limpar filtros</button>'}
      </div>`;
      const btn = grid.querySelector('.biblioteca-vazia-limpar');
      if (btn) btn.addEventListener('click', limparFiltros);
      return;
    }

    grid.innerHTML = livrosFiltrados
      .map(livro => visualizacao === 'lista' ? cardListaHTML(livro) : cardGradeHTML(livro))
      .join('');

    // Estrelas: avaliar sem abrir o modal (metade esquerda = meia nota).
    grid.querySelectorAll('.avaliacao-metade').forEach(botao => {
      botao.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const livroID = botao.dataset.livro;
        const livro = livros.find(l => String(l.ID) === String(livroID));
        const valor = Number(botao.dataset.valorEstrela);
        const tinhaFoco = document.activeElement === botao;
        if (registrarAvaliacao(livro, 'nota', valor)) {
          aplicarFiltros();
          if (tinhaFoco) {
            grid.querySelector(
              `.avaliacao-metade[data-livro="${CSS.escape(String(livroID))}"][data-valor-estrela="${valor}"]`
            )?.focus({ preventScroll: true });
          }
        }
      });
      botao.addEventListener('keydown', e => e.stopPropagation());
    });

    // Card inteiro abre o modal, inclusive pelo teclado.
    grid.querySelectorAll('.livro-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.avaliacao-metade')) return;
        abrirModal(card.dataset.id);
      });
      card.addEventListener('keydown', (e) => {
        if (e.target.closest('.avaliacao-metade')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          abrirModal(card.dataset.id);
        }
      });
    });
  }

  function abrirModal(id) {
    const livro = livros.find(l => l.ID === id);
    if (!livro) return;

    document.getElementById('modal-titulo').textContent = livro.Título || 'Detalhes';
    const progresso = livro.NúmeroPáginas > 0 ? Math.round(((livro.PáginasLidas || 0) / livro.NúmeroPáginas) * 100) : 0;
    const colecoesLivro = colecoesDoLivro(livro);

    document.getElementById('modal-conteudo').innerHTML = `
      <div class="row">
        <div class="col-md-4 text-center mb-3">
          ${livro.URLCapa ? `<img src="${livro.URLCapa}" alt="Capa" loading="lazy" class="capa-detalhe img-fluid shadow">` : '<i class="fas fa-book fa-5x text-muted"></i>'}
        </div>
        <div class="col-md-8">
          <h4>${Util.escapeHTML(livro.Título)}</h4>
          <p class="text-muted">${Util.escapeHTML(livro.Autor) || 'Autor desconhecido'}</p>
          ${painelAvaliacaoHTML(livro)}
          <table class="table table-sm">
            <tr><td><strong>Status</strong></td><td><span class="badge ${getStatusBadgeClass(livro.Status)}">${Util.escapeHTML(livro.Status)}</span></td></tr>
            <tr><td><strong>Editora</strong></td><td>${Util.escapeHTML(livro.Editora) || '-'}</td></tr>
            <tr><td><strong>Ano</strong></td><td>${livro.Ano || '-'}</td></tr>
            <tr><td><strong>Páginas</strong></td><td>${livro.NúmeroPáginas || '-'}</td></tr>
            <tr><td><strong>Páginas lidas</strong></td><td>${livro.PáginasLidas || 0} (${progresso}%)</td></tr>
            ${livro.Obra && livro.VolumeTotal > 1 ? `<tr><td><strong>Obra</strong></td><td>${Util.escapeHTML(livro.Obra)} — volume ${livro.VolumeNumero || '?'} de ${livro.VolumeTotal}<br><small class="text-muted">${progressoObraTexto(livro)}. Conta como 1 livro lido só com todos os volumes finalizados.</small></td></tr>` : ''}
            ${colecoesLivro.length ? `<tr><td><strong>Coleções/séries</strong></td><td>${colecoesLivro.map(c => `${Util.escapeHTML(c.nome)}${c.numero ? ' nº ' + c.numero : ''}${c.total ? ' de ' + c.total : ''}${colecoesLivro.length > 1 && c.primaria ? ' <span class="badge bg-info text-dark">primária</span>' : ''}`).join('<br>')}</td></tr>` : ''}
            <tr><td><strong>Formato</strong></td><td>${Util.escapeHTML(livro.Formato) || '-'}</td></tr>
            <tr><td><strong>Início</strong></td><td>${formatarData(livro.DataInício)}</td></tr>
            <tr><td><strong>Término</strong></td><td>${formatarData(livro.DataTérmino)}</td></tr>
            <tr><td><strong>Gênero</strong></td><td>${Util.escapeHTML(livro.Gênero) || '-'}</td></tr>
            <tr><td><strong>Subgênero</strong></td><td>${Util.escapeHTML(livro.Subgênero) || '-'}</td></tr>
            <tr><td><strong>Tags</strong></td><td>${Util.escapeHTML(livro.Tags) || '-'}</td></tr>
            <tr><td><strong>ISBN</strong></td><td>${Util.escapeHTML(livro.ISBN) || '-'}</td></tr>
            <tr><td><strong>Cadastro</strong></td><td>${Util.formatDate(livro.DataCadastro)}</td></tr>
          </table>
          ${livro.Obra && livro.VolumeTotal > 1 ? `<div class="d-flex gap-2 flex-wrap mb-2">${volumesDaObra(livro).map(v => `<div class="text-center" style="width:64px">${v.URLCapa ? `<img src="${v.URLCapa}" alt="Capa do volume ${v.VolumeNumero}" class="img-fluid rounded shadow-sm">` : '<i class="fas fa-book fa-2x text-muted"></i>'}<div class="small text-muted">vol. ${v.VolumeNumero || '?'}<br>${Util.escapeHTML(v.Status || '')}</div></div>`).join('')}</div>` : ''}
          ${livro.Observacoes ? `<p><strong>Observações:</strong> ${Util.escapeHTML(livro.Observacoes)}</p>` : ''}
          <div class="mt-3 d-flex gap-2 flex-wrap">
            <button class="btn btn-outline-primary btn-editar-livro" data-id="${livro.ID}">Editar</button>
            <button class="btn btn-outline-secondary btn-jornada-livro" data-id="${livro.ID}"><i class="fas fa-timeline me-1"></i>Jornada</button>
            <button class="btn btn-outline-danger btn-excluir-livro" data-id="${livro.ID}">Excluir</button>
          </div>
        </div>
      </div>
      <div id="painel-catalogacao"><div class="text-muted small mt-3">Carregando catalogação…</div></div>`;

    const modal = new bootstrap.Modal(document.getElementById('livro-modal'));
    modal.show();
    carregarPainelCatalogacao(livro);

    ligarPainelAvaliacao(livro);

    document.querySelector('.btn-editar-livro').addEventListener('click', () => {
      modal.hide();
      if (typeof Livros !== 'undefined' && Livros.editarLivro) {
        Livros.editarLivro(livro);
      }
    });

    document.querySelector('.btn-jornada-livro').addEventListener('click', () => {
      modal.hide();
      if (typeof Jornada !== 'undefined' && Jornada.abrirJornadaLivro) {
        Jornada.abrirJornadaLivro(livro.ID, livro.Título);
      }
    });

    document.querySelector('.btn-excluir-livro').addEventListener('click', async () => {
      const confirmouExcluirLivro = await Util.confirmar('Tem certeza que deseja excluir este livro e todos os seus registros?', { titulo: 'Excluir livro', variante: 'danger', confirmarTexto: 'Excluir tudo' });
      if (confirmouExcluirLivro) {
        if (!navigator.onLine) {
          Util.toast('Você está offline. Conecte-se para excluir.', 'warning');
          return;
        }
        try {
          await API.enviar({ acao: 'deleteBook', id: livro.ID });
          modal.hide();
          await carregarLivros();
          Util.toast('Livro excluído', 'info');
        } catch (e) {
          Util.toast('Erro ao excluir: ' + e.message, 'danger');
        }
      }
    });
  }
  // ========== PAINEL OBRA · EDIÇÃO · EXEMPLAR · LEITURA (Etapa 1) ==========
  const escCat = (v) => Util.escapeHTML(v === null || v === undefined ? '' : String(v));
  function linhaCat(rotulo, valor) {
    return (valor === null || valor === undefined || valor === '')
      ? '' : `<div><strong>${rotulo}:</strong> ${escCat(valor)}</div>`;
  }
  function notaTexto(valor) {
    const nota = AvaliacaoLivro.normalizar(valor);
    return nota === null ? '' : `${AvaliacaoLivro.textoEstrelas(nota)} ${AvaliacaoLivro.formatar(nota)} de 5 — ${AvaliacaoLivro.ancora(nota)}`;
  }
  function criteriosTexto(registro) {
    return AvaliacaoLivro.resumoCriterios(registro || {});
  }
  function camposCriterios(prefixo, registro) {
    const valores = AvaliacaoLivro.valoresCriterios(registro || {});
    return AvaliacaoLivro.CRITERIOS.map((criterio) => `
      <div class="col-6 col-md-4"><label class="form-label small">${criterio.rotulo} (opcional)</label>
        <input type="number" min="0.5" max="5" step="0.5" class="form-control form-control-sm ${prefixo}-${criterio.campo}"
          value="${valores[criterio.campo] === null ? '' : valores[criterio.campo]}" placeholder="0,5–5"></div>`).join('');
  }
  function lerCriterios(raiz, prefixo, somentePreenchidos = false) {
    const criterios = {};
    AvaliacaoLivro.CRITERIOS.forEach((criterio) => {
      const el = raiz ? raiz.querySelector(`.${prefixo}-${criterio.campo}`) : null;
      const valor = el ? el.value : '';
      if (!somentePreenchidos || valor !== '') criterios[criterio.campo] = valor;
    });
    return criterios;
  }

  function coautoresTexto(coautores) {
    if (!Array.isArray(coautores) || !coautores.length) return '';
    return coautores.map(c => c.funcao ? `${c.nome} (${c.funcao})` : c.nome).join('; ');
  }
  function opcoesOrigem(atual) {
    return ['', 'compra', 'presente', 'sebo', 'empréstimo', 'biblioteca', 'outro']
      .map(o => `<option value="${o}"${o === (atual || '') ? ' selected' : ''}>${o || 'Não informado'}</option>`).join('');
  }
  function opcoesConservacao(atual) {
    return ['', 'novo', 'bom', 'regular', 'danificado', 'em restauração']
      .map(o => `<option value="${o}"${o === (atual || '') ? ' selected' : ''}>${o || 'Não informado'}</option>`).join('');
  }
  function camposExemplar(x) {
    x = x || {};
    return `
      <div class="row g-2">
        <div class="col-6"><label class="form-label small">Origem</label>
          <select class="form-select form-select-sm mc-origem">${opcoesOrigem(x.origem)}</select></div>
        <div class="col-6"><label class="form-label small">De quem / onde veio</label>
          <input class="form-control form-control-sm mc-origem-de-quem" value="${escCat(x.origem_de_quem)}"></div>
        <div class="col-6"><label class="form-label small">Data de aquisição</label>
          <input type="date" class="form-control form-control-sm mc-data-aquisicao" value="${escCat(x.data_aquisicao)}"></div>
        <div class="col-6"><label class="form-label small">Conservação</label>
          <select class="form-select form-select-sm mc-conservacao">${opcoesConservacao(x.conservacao)}</select></div>
        <div class="col-12"><label class="form-label small">Localização</label>
          <input class="form-control form-control-sm mc-localizacao" value="${escCat(x.localizacao)}" placeholder="Ex.: estante da sala, prateleira 2"></div>
        <div class="col-6"><label class="form-label small">Preço (R$)</label>
          <input type="number" step="0.01" min="0" class="form-control form-control-sm mc-preco" value="${escCat(x.preco)}"></div>
        <div class="col-6"><label class="form-label small">Local de compra</label>
          <input class="form-control form-control-sm mc-local-compra" value="${escCat(x.local_compra)}"></div>
        <div class="col-12"><label class="form-label small">Observações do exemplar</label>
          <input class="form-control form-control-sm mc-observacoes" value="${escCat(x.observacoes)}"></div>
      </div>`;
  }
  function lerCamposExemplar(raiz) {
    const v = (sel) => { const el = raiz.querySelector(sel); return el ? el.value : ''; };
    return {
      origem: v('.mc-origem'), origemDeQuem: v('.mc-origem-de-quem'),
      dataAquisicao: v('.mc-data-aquisicao'), conservacao: v('.mc-conservacao'),
      localizacao: v('.mc-localizacao'), preco: v('.mc-preco'),
      localCompra: v('.mc-local-compra'), observacoes: v('.mc-observacoes')
    };
  }
  const ROTULOS_EVENTO = {
    inicio: 'Início', pausa: 'Pausa', retomada: 'Retomada',
    abandono: 'Abandono', termino: 'Término', releitura: 'Releitura iniciada'
  };
  function formatarMinutosAudio(min) {
    const n = Number(min);
    if (!Number.isFinite(n) || n <= 0) return '';
    const h = Math.floor(n / 60);
    const m = Math.round(n % 60);
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
  }
  function hojeISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  // Progresso fiel de um ciclo: página dentro do miolo real (pela última
  // sessão, no ciclo atual), capítulo x/y, percentual e minuto/duração —
  // só o que estiver preenchido, sem inventar.
  function progressoFielTexto(livro, cat, leitura, edicao) {
    const partes = [];
    const sessao = cat.ultimaSessao;
    const ehAtual = leitura.livro_id === livro.ID;
    const paginaAtual = ehAtual && sessao && Number(sessao.pagina_final) > 0
      ? Number(sessao.pagina_final) : null;
    if (edicao && edicao.pagina_inicial_real != null && edicao.pagina_final_real != null
        && Number(edicao.pagina_final_real) >= Number(edicao.pagina_inicial_real)) {
      const ini = Number(edicao.pagina_inicial_real);
      const fim = Number(edicao.pagina_final_real);
      const totalMiolo = fim - ini + 1;
      if (paginaAtual != null) {
        const dentro = Math.min(totalMiolo, Math.max(0, paginaAtual - ini + 1));
        partes.push(`página ${paginaAtual} · miolo ${ini}–${fim}: ${dentro} de ${totalMiolo} (${Math.round(dentro * 100 / totalMiolo)}%)`);
      } else {
        partes.push(`miolo real: páginas ${ini}–${fim} (${totalMiolo} págs)`);
      }
    } else if (paginaAtual != null) {
      partes.push(`última página da sessão: ${paginaAtual}`);
    }
    const capitulo = leitura.capitulo_atual != null ? leitura.capitulo_atual
      : (ehAtual && sessao ? sessao.capitulo_final : null);
    if (capitulo != null) {
      partes.push(`capítulo ${capitulo}${edicao && edicao.total_capitulos ? ' de ' + edicao.total_capitulos : ''}`);
    }
    const percentual = leitura.percentual_atual != null ? leitura.percentual_atual
      : (ehAtual && sessao ? sessao.percentual_final : null);
    if (percentual != null) partes.push(`${Number(percentual)}%`);
    const minuto = leitura.audio_minuto_atual != null ? leitura.audio_minuto_atual
      : (ehAtual && sessao ? sessao.audio_minuto_final : null);
    if (minuto != null) {
      partes.push(`áudio ${formatarMinutosAudio(minuto)}${edicao && edicao.duracao_audio_min ? ' de ' + formatarMinutosAudio(edicao.duracao_audio_min) : ''}`);
    }
    return partes.join(' · ');
  }
  function camposProgressoEdicao(e) {
    e = e || {};
    return `
      <div class="col-6 col-md-3"><label class="form-label small">Página inicial do miolo</label>
        <input type="number" min="0" class="form-control form-control-sm mc-ed-pagina-inicial-real" value="${escCat(e.pagina_inicial_real)}" placeholder="Ex.: 15"></div>
      <div class="col-6 col-md-3"><label class="form-label small">Página final do miolo</label>
        <input type="number" min="0" class="form-control form-control-sm mc-ed-pagina-final-real" value="${escCat(e.pagina_final_real)}" placeholder="Ex.: 380"></div>
      <div class="col-6 col-md-3"><label class="form-label small">Total de capítulos</label>
        <input type="number" min="0" class="form-control form-control-sm mc-ed-total-capitulos" value="${escCat(e.total_capitulos)}"></div>
      <div class="col-6 col-md-3"><label class="form-label small">Duração do audiobook (min)</label>
        <input type="number" min="0" step="1" class="form-control form-control-sm mc-ed-duracao-audio" value="${escCat(e.duracao_audio_min)}" placeholder="Ex.: 720"></div>`;
  }
  function lerProgressoEdicao(raiz) {
    const v = (sel) => { const el = raiz.querySelector(sel); return el ? el.value : ''; };
    return {
      paginaInicialReal: v('.mc-ed-pagina-inicial-real'),
      paginaFinalReal: v('.mc-ed-pagina-final-real'),
      totalCapitulos: v('.mc-ed-total-capitulos'),
      duracaoAudioMin: v('.mc-ed-duracao-audio')
    };
  }
  function camposConteudo(c) {
    c = c || {};
    return `
      <div class="row g-2">
        <div class="col-12"><label class="form-label small">Título do texto *</label>
          <input class="form-control form-control-sm mc-ct-titulo" value="${escCat(c.titulo)}" placeholder="Ex.: O alienista"></div>
        <div class="col-6"><label class="form-label small">Autor(a) do texto</label>
          <input class="form-control form-control-sm mc-ct-autor" value="${escCat(c.autor)}"></div>
        <div class="col-6"><label class="form-label small">Ordem no volume</label>
          <input type="number" min="0" class="form-control form-control-sm mc-ct-ordem" value="${escCat(c.ordem)}"></div>
        <div class="col-6"><label class="form-label small">Página inicial</label>
          <input type="number" min="0" class="form-control form-control-sm mc-ct-pagina-inicial" value="${escCat(c.pagina_inicial)}"></div>
        <div class="col-6"><label class="form-label small">Página final</label>
          <input type="number" min="0" class="form-control form-control-sm mc-ct-pagina-final" value="${escCat(c.pagina_final)}"></div>
        <div class="col-6"><label class="form-label small">Data de leitura</label>
          <input type="date" class="form-control form-control-sm mc-ct-data" value="${escCat(c.data_leitura)}"></div>
        <div class="col-6"><label class="form-label small">Nota (0–5)</label>
          <input type="number" min="0" max="5" step="0.5" class="form-control form-control-sm mc-ct-nota" value="${escCat(c.nota)}"></div>
        <div class="col-12"><label class="form-label small">Observação</label>
          <input class="form-control form-control-sm mc-ct-observacao" value="${escCat(c.observacao)}"></div>
        <div class="col-12"><div class="form-check">
          <input type="checkbox" class="form-check-input mc-ct-lido" ${c.lido ? 'checked' : ''}>
          <label class="form-check-label small">Já li este texto</label></div></div>
      </div>`;
  }
  function lerCamposConteudo(raiz) {
    const v = (sel) => { const el = raiz.querySelector(sel); return el ? el.value : ''; };
    const lidoEl = raiz.querySelector('.mc-ct-lido');
    return {
      titulo: v('.mc-ct-titulo'), autor: v('.mc-ct-autor'), ordem: v('.mc-ct-ordem'),
      paginaInicial: v('.mc-ct-pagina-inicial'), paginaFinal: v('.mc-ct-pagina-final'),
      dataLeitura: v('.mc-ct-data'), nota: v('.mc-ct-nota'),
      observacao: v('.mc-ct-observacao'), lido: !!(lidoEl && lidoEl.checked)
    };
  }

  // ========== COLEÇÕES/SÉRIES + RELAÇÕES (Etapa 3) ==========
  const PAPEIS_COLECAO_UI = ['principal', 'prequela', 'sequela', 'spin-off', 'subsérie', 'companheiro', 'outro'];
  const TIPOS_RELACAO_UI = ['sequela', 'prequela', 'adaptação', 'comentário', 'mesmo universo',
    'li por causa deste', 'inspirado em', 'resposta a', 'outro'];
  // Rótulo da relação vista do outro lado (relação de entrada):
  // "X é sequela desta" aparece aqui como "X — prequela (inversa)".
  const ROTULO_INVERSO_RELACAO = {
    'sequela': 'prequela', 'prequela': 'sequela',
    'adaptação': 'foi adaptada em', 'comentário': 'comentada em',
    'mesmo universo': 'mesmo universo', 'li por causa deste': 'levou à leitura de',
    'inspirado em': 'inspirou', 'resposta a': 'respondida em', 'outro': 'outro'
  };
  function camposColecaoLivro(c, sugeridas) {
    c = c || {};
    return `
      <div class="row g-2">
        <div class="col-12"><label class="form-label small">Coleção/série *</label>
          <input class="form-control form-control-sm mc-col-nome" list="mc-colecoes-sugeridas" autocomplete="off"
            value="${escCat(c.nome)}" placeholder="Ex.: Harry Potter"></div>
        <div class="col-4"><label class="form-label small">Nº na coleção</label>
          <input type="number" min="0" step="1" class="form-control form-control-sm mc-col-numero" value="${escCat(c.numero)}"></div>
        <div class="col-4"><label class="form-label small">Total da coleção</label>
          <input type="number" min="0" step="1" class="form-control form-control-sm mc-col-total" value="${escCat(c.total)}"></div>
        <div class="col-4"><label class="form-label small">Papel</label>
          <select class="form-select form-select-sm mc-col-papel">
            ${PAPEIS_COLECAO_UI.map(pp => `<option value="${pp}"${pp === (c.papel || 'principal') ? ' selected' : ''}>${pp}</option>`).join('')}
          </select></div>
        <div class="col-4"><label class="form-label small">Ordem de publicação</label>
          <input type="number" min="0" step="0.1" class="form-control form-control-sm mc-col-ordem-publicacao" value="${escCat(c.ordem_publicacao)}" placeholder="Ex.: 1"></div>
        <div class="col-4"><label class="form-label small">Ordem de leitura</label>
          <input type="number" min="0" step="0.1" class="form-control form-control-sm mc-col-ordem-leitura" value="${escCat(c.ordem_leitura)}" placeholder="Ex.: 2.5"></div>
        <div class="col-4"><label class="form-label small">Série pai</label>
          <input class="form-control form-control-sm mc-col-serie-pai" list="mc-colecoes-sugeridas" autocomplete="off"
            value="${escCat(c.serie_pai)}" placeholder="Ex.: Universo X"></div>
        <div class="col-12"><label class="form-label small">Observação</label>
          <input class="form-control form-control-sm mc-col-observacao" value="${escCat(c.observacao)}"></div>
      </div>`;
  }
  function lerCamposColecaoLivro(raiz) {
    const v = (sel) => { const el = raiz.querySelector(sel); return el ? el.value : ''; };
    return {
      nome: v('.mc-col-nome'), numero: v('.mc-col-numero'), total: v('.mc-col-total'),
      papel: v('.mc-col-papel'), ordemPublicacao: v('.mc-col-ordem-publicacao'),
      ordemLeitura: v('.mc-col-ordem-leitura'), seriePai: v('.mc-col-serie-pai'),
      observacao: v('.mc-col-observacao')
    };
  }
  function renderColecoesRelacoes(livro, cat) {
    const colecoes = cat.colecoes || [];
    const relacoes = cat.relacoes || [];
    const outrasObras = cat.outrasObras || [];
    const sugeridas = cat.colecoesSugeridas || [];
    const detalheColecao = (c) => [
      c.numero != null && c.numero !== '' ? `nº ${c.numero}${c.total ? ' de ' + c.total : ''}` : '',
      c.papel && c.papel !== 'principal' ? c.papel : '',
      c.serie_pai ? 'série pai: ' + c.serie_pai : '',
      c.ordem_publicacao != null ? 'publicação: ' + Number(c.ordem_publicacao) : '',
      c.ordem_leitura != null ? 'leitura: ' + Number(c.ordem_leitura) : '',
      c.observacao || ''
    ].filter(Boolean).join(' · ');
    return `
        <h6 class="fw-bold mt-3">Coleções e séries (${colecoes.length})</h6>
        <datalist id="mc-colecoes-sugeridas">${sugeridas.map(n => `<option value="${escCat(n)}"></option>`).join('')}</datalist>
        ${colecoes.length ? '' : '<div class="text-muted mb-2">Este livro não está em nenhuma coleção/série.</div>'}
        ${colecoes.map(c => `
          <div class="border rounded p-2 mb-2 mc-colecao-livro" data-colecao-id="${escCat(c.id || '')}">
            <div><strong>${escCat(c.nome)}</strong>
              ${colecoes.length > 1 && c.primaria ? '<span class="badge bg-info text-dark ms-1">primária</span>' : ''}</div>
            ${detalheColecao(c) ? `<div class="text-muted">${escCat(detalheColecao(c))}</div>` : ''}
            ${c.id ? `<details class="mt-1"><summary class="text-primary" style="cursor:pointer">Editar vínculo</summary>
              <div class="mt-2">${camposColecaoLivro(c, sugeridas)}</div>
              ${c.primaria ? '<div class="text-muted mt-1">É a coleção primária: nome/número/total também atualizam a ficha (Editar livro).</div>' : ''}
              <div class="d-flex gap-2 mt-2 flex-wrap">
                <button type="button" class="btn btn-sm btn-outline-primary mc-btn-salvar-colecao">Salvar vínculo</button>
                <button type="button" class="btn btn-sm btn-outline-danger mc-btn-excluir-colecao">Excluir vínculo</button>
              </div>
            </details>` : '<div class="text-muted">Vínculo primário ainda sincronizando — reabra o livro para editar.</div>'}
          </div>`).join('')}
        <details class="mb-2"><summary class="text-primary" style="cursor:pointer">Adicionar a outra coleção/série</summary>
          <div class="border rounded p-2 mt-2" id="mc-nova-colecao">
            ${camposColecaoLivro({}, sugeridas)}
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-add-colecao">Salvar vínculo</button>
            <div class="text-muted mt-1">Um livro pode estar em várias coleções/séries ao mesmo tempo (série principal, subsérie, coleção da editora…). A primária é a do formulário Editar livro.</div>
          </div>
        </details>

        <h6 class="fw-bold mt-3">Relações com outras obras (${relacoes.length})</h6>
        ${relacoes.length ? '' : '<div class="text-muted mb-2">Nenhuma relação registrada (sequela, adaptação, mesmo universo…).</div>'}
        ${relacoes.map(r => `
          <div class="border rounded p-2 mb-2 mc-relacao" data-relacao-id="${escCat(r.id)}">
            <div class="d-flex justify-content-between align-items-start gap-2">
              <span>${r.direcao === 'saida'
                ? `Esta obra é <strong>${escCat(r.tipo)}</strong> de `
                : `<strong>${escCat(ROTULO_INVERSO_RELACAO[r.tipo] || r.tipo)}</strong> — `}
                <button type="button" class="btn btn-link btn-sm p-0 align-baseline mc-btn-abrir-relacao"
                  data-livro-id="${escCat(r.outroLivroID || '')}">${escCat(r.outroTitulo)}</button>${r.outroAutor ? ` <span class="text-muted">(${escCat(r.outroAutor)})</span>` : ''}
                ${r.direcao === 'entrada' ? '<span class="badge bg-light text-dark border ms-1">relação inversa</span>' : ''}
              </span>
              <button type="button" class="btn btn-sm btn-link text-danger p-0 mc-btn-excluir-relacao" title="Excluir relação">×</button>
            </div>
            ${r.observacao ? `<div class="text-muted">${escCat(r.observacao)}</div>` : ''}
          </div>`).join('')}
        <details class="mb-2"><summary class="text-primary" style="cursor:pointer">Adicionar relação com outra obra do acervo</summary>
          <div class="border rounded p-2 mt-2" id="mc-nova-relacao">
            <div class="row g-2">
              <div class="col-12"><label class="form-label small">Buscar no acervo</label>
                <input class="form-control form-control-sm mc-rel-busca" placeholder="Digite parte do título ou do autor"></div>
              <div class="col-12"><label class="form-label small">Outra obra *</label>
                <select class="form-select form-select-sm mc-rel-destino">
                  <option value="">Escolha…</option>
                  ${outrasObras.map(o => `<option value="${escCat(o.livroID)}">${escCat(o.titulo)}${o.autor ? ' — ' + escCat(o.autor) : ''}</option>`).join('')}
                </select></div>
              <div class="col-6"><label class="form-label small">Esta obra é…</label>
                <select class="form-select form-select-sm mc-rel-tipo">
                  ${TIPOS_RELACAO_UI.map(t => `<option value="${escCat(t)}">${escCat(t)}</option>`).join('')}
                </select></div>
              <div class="col-6"><label class="form-label small">Observação</label>
                <input class="form-control form-control-sm mc-rel-observacao"></div>
            </div>
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-add-relacao">Salvar relação</button>
            <div class="text-muted mt-1">Ex.: esta obra é “sequela” da outra; “li por causa deste” = li esta por causa da outra. A relação aparece dos dois lados.</div>
          </div>
        </details>`;
  }
  function renderCatalogacao(livro, cat) {
    const obra = cat.obra || {};
    const edicoes = cat.edicoes || [];
    const exemplares = cat.exemplares || [];
    const leituras = cat.leituras || [];
    const conteudos = cat.conteudos || [];
    const eventos = cat.eventos || [];
    const emprestimos = cat.emprestimosAtivos || [];
    const rotuloEdicao = (e) => [e.editora, e.ano, e.edicao].filter(Boolean).join(' · ') || 'Edição sem dados';
    const emprestadoHtml = emprestimos.length
      ? `<div class="alert alert-warning py-2 small mb-2"><i class="fas fa-hand-holding me-1"></i><strong>Emprestado</strong> para ${escCat(emprestimos[0].para_quem || '?')} desde ${formatarData(emprestimos[0].data_emprestimo)}${emprestimos[0].previsao_devolucao ? ' · previsão de devolução ' + formatarData(emprestimos[0].previsao_devolucao) : ''}.</div>`
      : '';
    const leituraAtual = leituras.find(l => l.livro_id === livro.ID) || leituras[leituras.length - 1] || null;
    const statusAtual = leituraAtual ? (leituraAtual.status || livro.Status || '') : (livro.Status || '');
    const botoesTransicao = [];
    if (statusAtual === 'Quero ler') botoesTransicao.push(['iniciar', 'Começar a ler', 'btn-outline-primary']);
    if (statusAtual === 'Lendo' || statusAtual === 'Relendo') {
      botoesTransicao.push(['pausar', 'Pausar', 'btn-outline-warning']);
      botoesTransicao.push(['concluir', 'Concluir', 'btn-outline-success']);
      botoesTransicao.push(['abandonar', 'Abandonar', 'btn-outline-danger']);
    }
    if (statusAtual === 'Pausado') {
      botoesTransicao.push(['retomar', 'Retomar', 'btn-outline-primary']);
      botoesTransicao.push(['concluir', 'Concluir', 'btn-outline-success']);
      botoesTransicao.push(['abandonar', 'Abandonar', 'btn-outline-danger']);
    }
    if (statusAtual === 'Abandonado') {
      botoesTransicao.push(['retomar', 'Retomar', 'btn-outline-primary']);
      botoesTransicao.push(['recomecar', 'Recomeçar (novo ciclo)', 'btn-outline-primary']);
    }
    if (statusAtual === 'Finalizado') {
      botoesTransicao.push(['recomecar', 'Recomeçar (releitura)', 'btn-outline-primary']);
    }
    const conteudosLidos = conteudos.filter(c => c.lido).length;
    const conteudosPct = conteudos.length ? Math.round(conteudosLidos * 100 / conteudos.length) : 0;
    return `
    <div class="card mt-3" id="card-catalogacao">
      <div class="card-header fw-bold">Obra · Edição · Exemplar · Leitura</div>
      <div class="card-body small">
        ${emprestadoHtml}
        <h6 class="fw-bold">Obra</h6>
        ${linhaCat('Título original', obra.titulo_original)}
        ${linhaCat('1ª publicação', obra.ano_primeira_publicacao)}
        ${linhaCat('Idioma original', obra.idioma_original)}
        ${linhaCat('Gênero', [obra.genero, obra.subgenero].filter(Boolean).join(' / '))}
        ${linhaCat('Nacionalidade do autor', obra.nacionalidade_autor)}
        ${obra.classico ? '<div><span class="badge bg-secondary">Clássico</span></div>' : ''}
        ${(!obra.titulo_original && !obra.ano_primeira_publicacao && !obra.idioma_original)
          ? '<div class="text-muted">Identidade da obra ainda não catalogada — preencha em Editar › Catalogação.</div>' : ''}

        ${renderColecoesRelacoes(livro, cat)}

        <h6 class="fw-bold mt-3">Edições (${edicoes.length})</h6>
        ${edicoes.map(e => `
          <div class="border rounded p-2 mb-2 mc-edicao" data-edicao-id="${e.id}">
            <div><strong>${escCat(rotuloEdicao(e))}</strong>
              ${e.livro_id === livro.ID ? '<span class="badge bg-primary ms-1">desta ficha</span>' : ''}</div>
            ${linhaCat('ISBN', e.isbn)}${linhaCat('Idioma', e.idioma)}
            ${linhaCat('Tradutor(a)', e.tradutor)}${linhaCat('Ilustrador(a)', e.ilustrador)}
            ${linhaCat('Organizador(a)', e.organizador)}
            ${linhaCat('Coautores/funções', coautoresTexto(e.coautores))}
            ${linhaCat('Páginas', e.numero_paginas)}${linhaCat('Formato', e.formato)}
            ${linhaCat('Miolo real', e.pagina_inicial_real != null && e.pagina_final_real != null
              ? `páginas ${e.pagina_inicial_real}–${e.pagina_final_real}` : '')}
            ${linhaCat('Capítulos', e.total_capitulos)}
            ${linhaCat('Duração do audiobook', e.duracao_audio_min ? formatarMinutosAudio(e.duracao_audio_min) : '')}
            <details class="mt-1"><summary class="text-primary" style="cursor:pointer">Progresso fiel desta edição (miolo/capítulos/áudio)</summary>
              <div class="row g-2 mt-1">${camposProgressoEdicao(e)}</div>
              <button type="button" class="btn btn-sm btn-outline-primary mt-2 mc-btn-salvar-progresso-edicao">Salvar progresso da edição</button>
            </details>
          </div>`).join('')}
        <details class="mb-2"><summary class="text-primary" style="cursor:pointer">Adicionar outra edição desta obra</summary>
          <div class="border rounded p-2 mt-2" id="mc-nova-edicao">
            <div class="row g-2">
              <div class="col-6"><label class="form-label small">Editora</label><input class="form-control form-control-sm mc-ed-editora"></div>
              <div class="col-3"><label class="form-label small">Ano</label><input class="form-control form-control-sm mc-ed-ano"></div>
              <div class="col-3"><label class="form-label small">Edição</label><input class="form-control form-control-sm mc-ed-edicao"></div>
              <div class="col-6"><label class="form-label small">ISBN</label><input class="form-control form-control-sm mc-ed-isbn"></div>
              <div class="col-6"><label class="form-label small">Idioma</label><input class="form-control form-control-sm mc-ed-idioma"></div>
              <div class="col-6"><label class="form-label small">Tradutor(a)</label><input class="form-control form-control-sm mc-ed-tradutor"></div>
              <div class="col-6"><label class="form-label small">Ilustrador(a)</label><input class="form-control form-control-sm mc-ed-ilustrador"></div>
              <div class="col-6"><label class="form-label small">Organizador(a)</label><input class="form-control form-control-sm mc-ed-organizador"></div>
              <div class="col-6"><label class="form-label small">Coautores/funções</label><input class="form-control form-control-sm mc-ed-coautores" placeholder="Nome (função); ..."></div>
              <div class="col-6"><label class="form-label small">Páginas</label><input type="number" min="0" class="form-control form-control-sm mc-ed-paginas"></div>
              <div class="col-6"><label class="form-label small">Formato</label>
                <select class="form-select form-select-sm mc-ed-formato">
                  <option value="">Não informado</option><option>Físico</option><option>Kindle</option><option>PDF</option><option>Audiobook</option>
                </select></div>
              ${camposProgressoEdicao({})}
            </div>
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-add-edicao">Salvar edição</button>
          </div>
        </details>

        <h6 class="fw-bold mt-3">Exemplares (${exemplares.length})</h6>
        ${exemplares.map(x => {
          const ed = edicoes.find(e => e.id === x.edicao_id);
          return `
          <div class="border rounded p-2 mb-2 mc-exemplar" data-exemplar-id="${x.id}">
            <div><strong>Exemplar</strong> <span class="text-muted">(${escCat(ed ? rotuloEdicao(ed) : 'edição')})</span>
              ${x.livro_id === livro.ID ? '<span class="badge bg-primary ms-1">desta ficha</span>' : ''}
              ${x.livro_id === livro.ID && emprestimos.length ? '<span class="badge bg-warning text-dark ms-1">emprestado</span>' : ''}</div>
            ${linhaCat('Origem', x.origem)}${linhaCat('De quem / onde veio', x.origem_de_quem)}
            ${linhaCat('Aquisição', x.data_aquisicao ? formatarData(x.data_aquisicao) : '')}
            ${linhaCat('Localização', x.localizacao)}${linhaCat('Conservação', x.conservacao)}
            ${linhaCat('Preço', x.preco != null && x.preco !== '' ? 'R$ ' + Number(x.preco).toFixed(2).replace('.', ',') : '')}
            ${linhaCat('Local de compra', x.local_compra)}${linhaCat('Observações', x.observacoes)}
            ${(!x.origem && !x.localizacao && !x.conservacao) ? '<div class="text-muted">Procedência/localização ainda não registradas.</div>' : ''}
            <button type="button" class="btn btn-sm btn-outline-secondary mt-2 mc-btn-editar-exemplar">Editar procedência/localização</button>
            <div class="mc-form-exemplar d-none mt-2">${camposExemplar(x)}
              <button type="button" class="btn btn-sm btn-primary mt-2 mc-btn-salvar-exemplar">Salvar exemplar</button>
            </div>
          </div>`;
        }).join('')}
        <details class="mb-2"><summary class="text-primary" style="cursor:pointer">Adicionar outro exemplar</summary>
          <div class="border rounded p-2 mt-2" id="mc-novo-exemplar">
            <label class="form-label small">De qual edição?</label>
            <select class="form-select form-select-sm mb-2 mc-ex-edicao">
              ${edicoes.map(e => `<option value="${e.id}">${escCat(rotuloEdicao(e))}</option>`).join('')}
            </select>
            ${camposExemplar({})}
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-add-exemplar">Salvar exemplar</button>
          </div>
        </details>

        <h6 class="fw-bold mt-3">Conteúdos da obra — coletânea/obras completas (${conteudos.length})</h6>
        ${conteudos.length ? `
          <div class="mb-2"><strong>${conteudosLidos} de ${conteudos.length} textos lidos</strong> (${conteudosPct}%)
            <div class="progress mt-1" style="height:6px"><div class="progress-bar" role="progressbar" style="width:${conteudosPct}%" aria-valuenow="${conteudosPct}" aria-valuemin="0" aria-valuemax="100"></div></div>
            <div class="text-muted">Marcar um texto como lido não muda o status nem as páginas do livro — é leitura parcial registrada à parte.</div>
          </div>` : '<div class="text-muted mb-2">Nenhum conteúdo cadastrado. Use para coletâneas, antologias e obras completas: cada texto com sua leitura.</div>'}
        ${conteudos.map(c => `
          <div class="border rounded p-2 mb-2 mc-conteudo" data-conteudo-id="${c.id}">
            <div class="d-flex align-items-start gap-2">
              <input type="checkbox" class="form-check-input mt-1 mc-ct-lido-check" ${c.lido ? 'checked' : ''} title="Marcar como lido/não lido">
              <div class="flex-grow-1">
                <strong>${c.ordem != null ? escCat(c.ordem) + '. ' : ''}${escCat(c.titulo)}</strong>
                ${c.autor ? `<span class="text-muted">— ${escCat(c.autor)}</span>` : ''}
                ${c.lido ? '<span class="badge bg-success ms-1">lido</span>' : ''}
                <div class="text-muted">
                  ${c.pagina_inicial != null || c.pagina_final != null ? `págs. ${escCat(c.pagina_inicial ?? '?')}–${escCat(c.pagina_final ?? '?')} · ` : ''}
                  ${c.data_leitura ? 'lido em ' + formatarData(c.data_leitura) + ' · ' : ''}
                  ${c.nota != null && Number(c.nota) > 0 ? 'nota ' + escCat(notaTexto(c.nota)) + ' · ' : ''}
                  ${escCat(c.observacao || '')}
                </div>
              </div>
            </div>
            <details class="mt-1"><summary class="text-primary" style="cursor:pointer">Editar conteúdo</summary>
              <div class="mt-2">${camposConteudo(c)}</div>
              <div class="d-flex gap-2 mt-2 flex-wrap">
                <button type="button" class="btn btn-sm btn-outline-primary mc-btn-salvar-conteudo">Salvar conteúdo</button>
                <button type="button" class="btn btn-sm btn-outline-danger mc-btn-excluir-conteudo">Excluir conteúdo</button>
              </div>
            </details>
          </div>`).join('')}
        <details class="mb-2"><summary class="text-primary" style="cursor:pointer">Adicionar conteúdo (texto da coletânea)</summary>
          <div class="border rounded p-2 mt-2" id="mc-novo-conteudo">
            ${camposConteudo({ ordem: conteudos.length + 1 })}
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-add-conteudo">Salvar conteúdo</button>
          </div>
        </details>

        <h6 class="fw-bold mt-3">Ciclos de leitura (${leituras.length})</h6>
        ${leituras.map(l => {
          const ed = edicoes.find(e => e.id === l.edicao_id) || edicoes.find(e => e.livro_id === livro.ID);
          const fiel = progressoFielTexto(livro, cat, l, ed);
          const evs = eventos.filter(ev => ev.leitura_id === l.id);
          return `
          <div class="border rounded p-2 mb-2 mc-leitura" data-leitura-id="${l.id}">
            <div><strong>Ciclo ${escCat(l.ciclo_numero)}</strong> — ${escCat(l.status || '')}
              ${l.livro_id === livro.ID ? '<span class="badge bg-primary ms-1">ciclo atual</span>' : ''}</div>
            ${linhaCat('Início', l.data_inicio ? formatarData(l.data_inicio) : '')}
            ${linhaCat('Término', l.data_termino ? formatarData(l.data_termino) : '')}
            ${linhaCat('Páginas lidas no ciclo', l.paginas_lidas)}
            ${linhaCat('Nota geral', notaTexto(l.nota))}${linhaCat('Critérios', criteriosTexto(l))}${linhaCat('Avaliação', l.avaliacao)}
            ${fiel ? `<div><strong>Progresso fiel:</strong> ${escCat(fiel)}</div>` : ''}
            ${evs.length ? `<div class="mt-2"><strong>Linha do tempo</strong>
              <ul class="list-unstyled mb-0 mt-1">
              ${evs.map(ev => `<li class="d-flex justify-content-between align-items-start gap-2 border-top py-1">
                <span>${ev.data ? formatarData(ev.data) : 'sem data'} — <strong>${escCat(ROTULOS_EVENTO[ev.tipo] || ev.tipo)}</strong>${ev.motivo ? ' · motivo: ' + escCat(ev.motivo) : ''}${ev.nota != null && Number(ev.nota) > 0 ? ' · nota ' + escCat(notaTexto(ev.nota)) : ''}${ev.observacao ? ' · ' + escCat(ev.observacao) : ''}</span>
                <button type="button" class="btn btn-sm btn-link text-danger p-0 mc-btn-excluir-evento" data-evento-id="${ev.id}" title="Excluir evento">×</button>
              </li>`).join('')}
              </ul></div>` : '<div class="text-muted mt-1">Sem eventos registrados neste ciclo.</div>'}
          </div>`;
        }).join('')}

        <div class="border rounded p-2 mb-2" id="mc-transicao">
          <div class="fw-bold mb-1">Estado do ciclo atual: ${escCat(statusAtual || '—')}</div>
          <div class="row g-2">
            <div class="col-6 col-md-3"><label class="form-label small">Data</label>
              <input type="date" class="form-control form-control-sm mc-tr-data" value="${hojeISO()}"></div>
            <div class="col-6 col-md-3"><label class="form-label small">Nota ao concluir (0–5)</label>
              <input type="number" min="0" max="5" step="0.5" class="form-control form-control-sm mc-tr-nota"></div>
            <div class="col-12 col-md-6"><label class="form-label small">Motivo (obrigatório ao abandonar)</label>
              <input class="form-control form-control-sm mc-tr-motivo" placeholder="Ex.: ritmo lento, retomar depois"></div>
            <div class="col-12"><label class="form-label small">Observação</label>
              <input class="form-control form-control-sm mc-tr-observacao"></div>
            ${camposCriterios('mc-tr', leituraAtual)}
          </div>
          <div class="text-muted mt-1">Critérios são opcionais e só são aplicados ao concluir; deixe em branco para não mexer nos já registrados na ficha.</div>
          <div class="d-flex gap-2 flex-wrap mt-2">
            ${botoesTransicao.map(([tipo, rotulo, classe]) =>
              `<button type="button" class="btn btn-sm ${classe} mc-btn-transicao" data-transicao="${tipo}">${rotulo}</button>`).join('')}
          </div>
          <div class="text-muted mt-1">Recomeçar cria um novo ciclo e preserva o anterior (status, datas e nota) no histórico e nas estatísticas do ano dele.</div>
        </div>

        <details class="mb-2"><summary class="text-primary" style="cursor:pointer">Progresso fiel do ciclo atual (capítulo/percentual/áudio)</summary>
          <div class="border rounded p-2 mt-2" id="mc-progresso-atual">
            <div class="row g-2">
              <div class="col-4"><label class="form-label small">Capítulo atual</label>
                <input type="number" min="0" class="form-control form-control-sm mc-pr-capitulo" value="${escCat(leituraAtual ? leituraAtual.capitulo_atual : '')}"></div>
              <div class="col-4"><label class="form-label small">Percentual atual (%)</label>
                <input type="number" min="0" max="100" step="0.1" class="form-control form-control-sm mc-pr-percentual" value="${escCat(leituraAtual ? leituraAtual.percentual_atual : '')}"></div>
              <div class="col-4"><label class="form-label small">Minuto do audiobook</label>
                <input type="number" min="0" step="1" class="form-control form-control-sm mc-pr-audio" value="${escCat(leituraAtual ? leituraAtual.audio_minuto_atual : '')}"></div>
            </div>
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-salvar-progresso">Salvar progresso</button>
            <div class="text-muted mt-1">As sessões de leitura também atualizam estes campos quando informados nelas.</div>
          </div>
        </details>

        <details class="mb-2"><summary class="text-primary" style="cursor:pointer">Registrar evento no histórico (com data)</summary>
          <div class="border rounded p-2 mt-2" id="mc-novo-evento">
            <div class="row g-2">
              <div class="col-6"><label class="form-label small">Ciclo</label>
                <select class="form-select form-select-sm mc-ev-ciclo">
                  ${leituras.map(l => `<option value="${l.id}"${l.livro_id === livro.ID ? ' selected' : ''}>Ciclo ${escCat(l.ciclo_numero)} — ${escCat(l.status || '')}</option>`).join('')}
                </select></div>
              <div class="col-6"><label class="form-label small">Tipo</label>
                <select class="form-select form-select-sm mc-ev-tipo">
                  <option value="inicio">Início</option><option value="pausa">Pausa</option>
                  <option value="retomada">Retomada</option><option value="abandono">Abandono</option>
                  <option value="termino">Término</option><option value="releitura">Releitura iniciada</option>
                </select></div>
              <div class="col-6"><label class="form-label small">Data</label>
                <input type="date" class="form-control form-control-sm mc-ev-data" value="${hojeISO()}"></div>
              <div class="col-6"><label class="form-label small">Nota (0–5)</label>
                <input type="number" min="0" max="5" step="0.5" class="form-control form-control-sm mc-ev-nota"></div>
              <div class="col-12"><label class="form-label small">Motivo</label>
                <input class="form-control form-control-sm mc-ev-motivo"></div>
              <div class="col-12"><label class="form-label small">Observação</label>
                <input class="form-control form-control-sm mc-ev-observacao"></div>
            </div>
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-add-evento">Registrar evento</button>
            <div class="text-muted mt-1">Evento manual entra na linha do tempo e completa datas que faltarem, mas não muda o status atual — para mudar de estado, use os botões acima.</div>
          </div>
        </details>

        <details><summary class="text-primary" style="cursor:pointer">Adicionar outra leitura (ciclo manual)</summary>
          <div class="border rounded p-2 mt-2" id="mc-nova-leitura">
            <div class="row g-2">
              <div class="col-6"><label class="form-label small">Status</label>
                <select class="form-select form-select-sm mc-le-status">
                  <option>Quero ler</option><option>Lendo</option><option>Finalizado</option><option>Abandonado</option><option>Relendo</option><option>Pausado</option>
                </select></div>
              <div class="col-6"><label class="form-label small">Páginas lidas</label>
                <input type="number" min="0" class="form-control form-control-sm mc-le-paginas" value="0"></div>
              <div class="col-6"><label class="form-label small">Início</label>
                <input type="date" class="form-control form-control-sm mc-le-inicio"></div>
              <div class="col-6"><label class="form-label small">Término</label>
                <input type="date" class="form-control form-control-sm mc-le-termino"></div>
              <div class="col-6"><label class="form-label small">Nota geral (0–5)</label>
                <input type="number" min="0" max="5" step="0.5" class="form-control form-control-sm mc-le-nota"></div>
              ${camposCriterios('mc-le', {})}
            </div>
            <button type="button" class="btn btn-sm btn-outline-primary mt-2" id="mc-btn-add-leitura">Salvar leitura</button>
          </div>
        </details>
      </div>
    </div>`;
  }
  async function carregarPainelCatalogacao(livro) {
    const painel = document.getElementById('painel-catalogacao');
    if (!painel) return;
    painel.dataset.livroId = livro.ID;
    try {
      const cat = await API.enviar({ acao: 'catalogacaoDoLivro', livroID: livro.ID });
      const atual = document.getElementById('painel-catalogacao');
      if (!atual || atual.dataset.livroId !== livro.ID) return;
      if (!cat || cat.erro) throw new Error((cat && cat.erro) || 'sem resposta');
      atual.innerHTML = renderCatalogacao(livro, cat);
      ligarEventosCatalogacao(livro);
    } catch (e) {
      const atual = document.getElementById('painel-catalogacao');
      if (atual && atual.dataset.livroId === livro.ID) {
        atual.innerHTML = `<div class="alert alert-secondary small mt-3">Catalogação indisponível agora (${escCat(e.message)}).</div>`;
      }
    }
  }
  function ligarEventosCatalogacao(livro) {
    const painel = document.getElementById('painel-catalogacao');
    if (!painel) return;
    const recarregar = async (msg) => { Util.toast(msg, 'success'); await carregarPainelCatalogacao(livro); };
    const falhar = (e) => Util.toast('Erro: ' + (e.message || e), 'danger');
    const v = (raiz, sel) => { const el = raiz.querySelector(sel); return el ? el.value : ''; };
    const enviar = async (dados) => {
      const r = await API.enviar(dados);
      if (r && r.erro) throw new Error(r.erro);
      return r;
    };

    painel.querySelector('#mc-btn-add-edicao')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-nova-edicao');
      try {
        await enviar({ acao: 'adicionarEdicao', livroID: livro.ID, edicao: {
          editora: v(raiz, '.mc-ed-editora'), ano: v(raiz, '.mc-ed-ano'), edicao: v(raiz, '.mc-ed-edicao'),
          isbn: v(raiz, '.mc-ed-isbn'), idioma: v(raiz, '.mc-ed-idioma'), tradutor: v(raiz, '.mc-ed-tradutor'),
          ilustrador: v(raiz, '.mc-ed-ilustrador'), organizador: v(raiz, '.mc-ed-organizador'),
          coautores: v(raiz, '.mc-ed-coautores'), numeroPaginas: v(raiz, '.mc-ed-paginas'),
          formato: v(raiz, '.mc-ed-formato'), ...lerProgressoEdicao(raiz)
        }});
        await recarregar('Edição adicionada!');
      } catch (e) { falhar(e); }
    });
    painel.querySelectorAll('.mc-edicao').forEach(bloco => {
      bloco.querySelector('.mc-btn-salvar-progresso-edicao')?.addEventListener('click', async () => {
        try {
          await enviar({ acao: 'atualizarEdicao', livroID: livro.ID, id: bloco.dataset.edicaoId,
            edicao: lerProgressoEdicao(bloco) });
          await recarregar('Progresso da edição salvo!');
        } catch (e) { falhar(e); }
      });
    });
    painel.querySelector('#mc-btn-add-exemplar')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-novo-exemplar');
      try {
        await enviar({ acao: 'adicionarExemplar', livroID: livro.ID,
          exemplar: { edicaoID: v(raiz, '.mc-ex-edicao'), ...lerCamposExemplar(raiz) } });
        await recarregar('Exemplar adicionado!');
      } catch (e) { falhar(e); }
    });
    painel.querySelector('#mc-btn-add-leitura')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-nova-leitura');
      try {
        await enviar({ acao: 'adicionarLeitura', livroID: livro.ID, leitura: {
          status: v(raiz, '.mc-le-status'), paginasLidas: v(raiz, '.mc-le-paginas'),
          dataInicio: v(raiz, '.mc-le-inicio'), dataTermino: v(raiz, '.mc-le-termino'),
          nota: v(raiz, '.mc-le-nota'), ...lerCriterios(raiz, 'mc-le')
        }});
        await recarregar('Leitura adicionada!');
      } catch (e) { falhar(e); }
    });
    painel.querySelectorAll('.mc-exemplar').forEach(bloco => {
      bloco.querySelector('.mc-btn-editar-exemplar')?.addEventListener('click', () => {
        bloco.querySelector('.mc-form-exemplar')?.classList.toggle('d-none');
      });
      bloco.querySelector('.mc-btn-salvar-exemplar')?.addEventListener('click', async () => {
        try {
          await enviar({ acao: 'atualizarExemplar', id: bloco.dataset.exemplarId,
            exemplar: lerCamposExemplar(bloco) });
          await recarregar('Exemplar atualizado!');
        } catch (e) { falhar(e); }
      });
    });

    // Conteúdos (coletânea/obras completas)
    painel.querySelector('#mc-btn-add-conteudo')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-novo-conteudo');
      try {
        await enviar({ acao: 'adicionarConteudo', livroID: livro.ID, conteudo: lerCamposConteudo(raiz) });
        await recarregar('Conteúdo adicionado!');
      } catch (e) { falhar(e); }
    });
    painel.querySelectorAll('.mc-conteudo').forEach(bloco => {
      bloco.querySelector('.mc-ct-lido-check')?.addEventListener('change', async (ev) => {
        try {
          await enviar({ acao: 'atualizarConteudo', livroID: livro.ID, id: bloco.dataset.conteudoId,
            conteudo: { lido: ev.target.checked } });
          await recarregar(ev.target.checked ? 'Texto marcado como lido!' : 'Texto desmarcado.');
        } catch (e) { falhar(e); await carregarPainelCatalogacao(livro); }
      });
      bloco.querySelector('.mc-btn-salvar-conteudo')?.addEventListener('click', async () => {
        try {
          await enviar({ acao: 'atualizarConteudo', livroID: livro.ID, id: bloco.dataset.conteudoId,
            conteudo: lerCamposConteudo(bloco) });
          await recarregar('Conteúdo atualizado!');
        } catch (e) { falhar(e); }
      });
      bloco.querySelector('.mc-btn-excluir-conteudo')?.addEventListener('click', async () => {
        const ok = await Util.confirmar('Excluir este conteúdo da obra?', { titulo: 'Excluir conteúdo', variante: 'danger', confirmarTexto: 'Excluir' });
        if (!ok) return;
        try {
          await enviar({ acao: 'excluirConteudo', livroID: livro.ID, id: bloco.dataset.conteudoId });
          await recarregar('Conteúdo excluído.');
        } catch (e) { falhar(e); }
      });
    });

    // Transições do ciclo atual (pausar/retomar/abandonar/concluir/recomeçar)
    painel.querySelectorAll('.mc-btn-transicao').forEach(btn => {
      btn.addEventListener('click', async () => {
        const raiz = painel.querySelector('#mc-transicao');
        const tipo = btn.dataset.transicao;
        const motivo = v(raiz, '.mc-tr-motivo').trim();
        if (tipo === 'abandonar' && !motivo) {
          Util.toast('Informe o motivo do abandono.', 'warning');
          raiz.querySelector('.mc-tr-motivo')?.focus();
          return;
        }
        const rotulos = { iniciar: 'Começar a ler', pausar: 'Pausar', retomar: 'Retomar',
          abandonar: 'Abandonar', concluir: 'Concluir', recomecar: 'Recomeçar (novo ciclo)' };
        const ok = await Util.confirmar(
          `${rotulos[tipo] || tipo} — confirma para "${livro.Título}"?`,
          { titulo: 'Ciclo de leitura', confirmarTexto: rotulos[tipo] || 'Confirmar' });
        if (!ok) return;
        try {
          const r = await enviar({ acao: 'transicaoLeitura', livroID: livro.ID, tipo,
            data: v(raiz, '.mc-tr-data'), motivo,
            nota: v(raiz, '.mc-tr-nota'), criterios: lerCriterios(raiz, 'mc-tr', true),
            observacao: v(raiz, '.mc-tr-observacao') });
          // Atualiza a ficha local e reabre o modal já com o novo estado.
          if (r.livroStatus) livro.Status = r.livroStatus;
          if (r.leitura) {
            livro.DataInício = r.leitura.data_inicio || '';
            livro.DataTérmino = r.leitura.data_termino || '';
            livro.Nota = r.leitura.nota ?? '';
            livro.NotaEscrita = r.leitura.nota_escrita ?? null;
            livro.NotaHistoriaConteudo = r.leitura.nota_historia_conteudo ?? null;
            livro.NotaImpactoPessoal = r.leitura.nota_impacto_pessoal ?? null;
          }
          Util.toast('Ciclo atualizado: ' + (r.livroStatus || ''), 'success');
          aplicarFiltros();
          abrirModal(livro.ID);
        } catch (e) { falhar(e); }
      });
    });

    // Progresso fiel do ciclo atual
    painel.querySelector('#mc-btn-salvar-progresso')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-progresso-atual');
      try {
        await enviar({ acao: 'atualizarProgressoLeitura', livroID: livro.ID, progresso: {
          capituloAtual: v(raiz, '.mc-pr-capitulo'),
          percentualAtual: v(raiz, '.mc-pr-percentual'),
          audioMinutoAtual: v(raiz, '.mc-pr-audio')
        }});
        await recarregar('Progresso fiel salvo!');
      } catch (e) { falhar(e); }
    });

    // Evento manual + exclusão de evento
    painel.querySelector('#mc-btn-add-evento')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-novo-evento');
      try {
        await enviar({ acao: 'registrarEventoLeitura', livroID: livro.ID,
          leituraID: v(raiz, '.mc-ev-ciclo'), tipoEvento: v(raiz, '.mc-ev-tipo'),
          data: v(raiz, '.mc-ev-data'), motivo: v(raiz, '.mc-ev-motivo'),
          nota: v(raiz, '.mc-ev-nota'), observacao: v(raiz, '.mc-ev-observacao') });
        await recarregar('Evento registrado!');
      } catch (e) { falhar(e); }
    });
    painel.querySelectorAll('.mc-btn-excluir-evento').forEach(btn => {
      btn.addEventListener('click', async () => {
        const ok = await Util.confirmar('Excluir este evento da linha do tempo?', { titulo: 'Excluir evento', variante: 'danger', confirmarTexto: 'Excluir' });
        if (!ok) return;
        try {
          await enviar({ acao: 'excluirEventoLeitura', id: btn.dataset.eventoId });
          await recarregar('Evento excluído.');
        } catch (e) { falhar(e); }
      });
    });

    // Coleções/séries múltiplas (Etapa 3): após mudar, recarrega a
    // Biblioteca (filtro/badges) e reabre o modal com a ficha atual.
    const recarregarAposColecao = async (msg) => {
      Util.toast(msg, 'success');
      await carregarLivros();
      abrirModal(livro.ID);
    };
    painel.querySelector('#mc-btn-add-colecao')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-nova-colecao');
      const colecao = lerCamposColecaoLivro(raiz);
      if (!colecao.nome.trim()) { Util.toast('Informe o nome da coleção/série.', 'warning'); return; }
      try {
        await enviar({ acao: 'adicionarColecaoLivro', livroID: livro.ID, colecao });
        await recarregarAposColecao('Vínculo de coleção adicionado!');
      } catch (e) { falhar(e); }
    });
    painel.querySelectorAll('.mc-colecao-livro').forEach(bloco => {
      bloco.querySelector('.mc-btn-salvar-colecao')?.addEventListener('click', async () => {
        const colecao = lerCamposColecaoLivro(bloco);
        if (!colecao.nome.trim()) { Util.toast('Informe o nome da coleção/série.', 'warning'); return; }
        try {
          await enviar({ acao: 'atualizarColecaoLivro', livroID: livro.ID,
            id: bloco.dataset.colecaoId, colecao });
          await recarregarAposColecao('Vínculo de coleção atualizado!');
        } catch (e) { falhar(e); }
      });
      bloco.querySelector('.mc-btn-excluir-colecao')?.addEventListener('click', async () => {
        const ok = await Util.confirmar('Excluir este vínculo de coleção/série? O livro continua na biblioteca.',
          { titulo: 'Excluir vínculo', variante: 'danger', confirmarTexto: 'Excluir' });
        if (!ok) return;
        try {
          await enviar({ acao: 'excluirColecaoLivro', livroID: livro.ID, id: bloco.dataset.colecaoId });
          await recarregarAposColecao('Vínculo de coleção excluído.');
        } catch (e) { falhar(e); }
      });
    });

    // Relações entre obras (Etapa 3)
    const buscaRelacao = painel.querySelector('.mc-rel-busca');
    const selectRelacao = painel.querySelector('.mc-rel-destino');
    if (buscaRelacao && selectRelacao) {
      const opcoesOriginais = Array.from(selectRelacao.options).map(o => ({ value: o.value, text: o.textContent }));
      buscaRelacao.addEventListener('input', () => {
        const termo = buscaRelacao.value.toLowerCase();
        const atual = selectRelacao.value;
        selectRelacao.innerHTML = opcoesOriginais
          .filter(o => !o.value || o.text.toLowerCase().includes(termo))
          .map(o => `<option value="${escCat(o.value)}">${escCat(o.text)}</option>`).join('');
        selectRelacao.value = atual;
      });
    }
    painel.querySelector('#mc-btn-add-relacao')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-nova-relacao');
      const livroDestinoID = v(raiz, '.mc-rel-destino');
      if (!livroDestinoID) { Util.toast('Escolha a outra obra.', 'warning'); return; }
      try {
        await enviar({ acao: 'adicionarRelacaoObra', livroID: livro.ID, relacao: {
          livroDestinoID, tipo: v(raiz, '.mc-rel-tipo'),
          observacao: v(raiz, '.mc-rel-observacao')
        }});
        await recarregar('Relação adicionada!');
      } catch (e) { falhar(e); }
    });
    painel.querySelectorAll('.mc-relacao').forEach(bloco => {
      bloco.querySelector('.mc-btn-excluir-relacao')?.addEventListener('click', async () => {
        const ok = await Util.confirmar('Excluir esta relação entre as obras?',
          { titulo: 'Excluir relação', variante: 'danger', confirmarTexto: 'Excluir' });
        if (!ok) return;
        try {
          await enviar({ acao: 'excluirRelacaoObra', livroID: livro.ID, id: bloco.dataset.relacaoId });
          await recarregar('Relação excluída.');
        } catch (e) { falhar(e); }
      });
      bloco.querySelector('.mc-btn-abrir-relacao')?.addEventListener('click', async (ev) => {
        const outroID = ev.currentTarget.dataset.livroId;
        if (!outroID) return;
        if (!livros.some(l => l.ID === outroID)) await carregarLivros();
        abrirModal(outroID);
      });
    });
  }

  function getStatusBadgeClass(status) {
    const normalized = (status || '').toLowerCase().trim();
    const map = {
      'lendo': 'badge-status-lendo',
      'quero ler': 'badge-status-quero-ler',
      'finalizado': 'badge-status-finalizado',
      'abandonado': 'badge-status-abandonado',
      'relendo': 'badge-status-relendo',
      'pausado': 'bg-warning text-dark'
    };
    return map[normalized] || 'bg-primary';
  }
  function formatarData(dataISO) {
    if (!dataISO) return '-';
    try {
      const data = new Date(dataISO);
      const dia = data.getUTCDate().toString().padStart(2, '0');
      const mes = (data.getUTCMonth() + 1).toString().padStart(2, '0');
      const ano = data.getUTCFullYear();
      return `${dia}/${mes}/${ano}`;
    } catch (e) {
      return dataISO;
    }
  }

  // Abre o modal de detalhes a partir de qualquer tela (ex.: clique na capa).
  async function abrirDetalhesPorId(id) {
    if (!id) return;
    if (!livros.some(l => l.ID === id)) await carregarLivros();
    abrirModal(id);
  }

  // Abre o formulário de edição já no registro (ex.: auditoria, Etapa 4).
  async function editarPorId(id) {
    if (!id) return;
    if (!livros.some(l => l.ID === id)) await carregarLivros();
    const livro = livros.find(l => l.ID === id);
    if (livro && typeof Livros !== 'undefined' && Livros.editarLivro) {
      Livros.editarLivro(livro);
    }
  }

  return { init, abrirDetalhes: abrirDetalhesPorId, editarPorId };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', Biblioteca.init);
} else {
  Biblioteca.init();
}
