const Biblioteca = (() => {
  let livros = [];
  let statusFiltro = '';
  let colecaoFiltro = '';
  const filtroColecaoSelect = document.getElementById('biblioteca-filtro-colecao');
  const grid = document.getElementById('biblioteca-grid');
  const searchInput = document.getElementById('biblioteca-search');
  const contador = document.getElementById('biblioteca-contador');

  async function init() {
    if (!grid) return;
    await carregarLivros();
    configurarEventos();
    console.log('✅ Módulo Biblioteca pronto.');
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

    document.querySelectorAll('#biblioteca-filtros-status .chip-filtro').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#biblioteca-filtros-status .chip-filtro').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        statusFiltro = chip.dataset.status || '';
        aplicarFiltros();
      });
    });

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
  function atualizarOpcoesColecao() {
    const nomes = [];
    const vistos = new Set();
    livros.forEach(l => {
      const nome = String(l.Colecao || '').trim().replace(/\s+/g, ' ');
      if (!nome) return;
      const chave = chaveColecao(nome);
      if (vistos.has(chave)) return;
      vistos.add(chave);
      nomes.push(nome);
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

  function aplicarFiltros() {
    atualizarOpcoesColecao();
    let filtrados = [...livros];

    if (colecaoFiltro) {
      const chave = chaveColecao(colecaoFiltro);
      filtrados = filtrados.filter(l => chaveColecao(l.Colecao) === chave);
    }

    if (statusFiltro) {
      filtrados = filtrados.filter(l => l.Status === statusFiltro);
    }

    const termo = searchInput.value.toLowerCase();
    if (termo) {
      filtrados = filtrados.filter(l =>
        textoSeguro(l.Título).includes(termo) ||
        textoSeguro(l.Subtítulo).includes(termo) ||
        textoSeguro(l.Obra).includes(termo) ||
        textoSeguro(l.Colecao).includes(termo) ||
        textoSeguro(l.Autor).includes(termo) ||
        textoSeguro(l.Tags).includes(termo)
      );
    }

    if (colecaoFiltro) {
      // Dentro da coleção/série, a ordem é a da sequência (nº), sem número no fim.
      filtrados.sort((a, b) => {
        const na = Number(a.ColecaoNumero) || Infinity;
        const nb = Number(b.ColecaoNumero) || Infinity;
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

    contador.textContent = `${filtrados.length} livro(s) encontrado(s)`;
    renderizarGrade(filtrados);
  }

  // Renderiza estrelas (1 a 5) como ícones Font Awesome
  function renderizarEstrelas(nota, livroID, editavel = false) {
    const notaNum = Math.round(Number(nota)) || 0; // garante inteiro 0-5
    const maxEstrelas = 5;
    let html = '<span class="estrelas-container" style="display:inline-flex; gap:2px; align-items:center;">';
    for (let i = 1; i <= maxEstrelas; i++) {
      const classe = i <= notaNum ? 'fas fa-star' : 'far fa-star';
      if (editavel) {
        html += `<i class="${classe} estrela-editavel" data-estrela="${i}" data-livro="${livroID}" style="cursor:pointer; color:#f59e0b; font-size:1rem;" title="${i} estrela(s)"></i>`;
      } else {
        html += `<i class="${classe}" style="color:#f59e0b; font-size:0.9rem;"></i>`;
      }
    }
    html += '</span>';
    return html;
  }

  async function atualizarNota(livroID, novaNota) {
    try {
      await API.enviar({ acao: 'updateBook', id: livroID, book: { nota: novaNota } });
      // Atualiza o cache local
      const livro = livros.find(l => l.ID === livroID);
      if (livro) livro.Nota = novaNota;
      Util.toast('Nota atualizada!', 'success');
    } catch (e) {
      Util.toast('Erro ao salvar nota', 'danger');
    }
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

  function renderizarGrade(livrosFiltrados) {
  grid.innerHTML = '';
  if (livrosFiltrados.length === 0) {
    grid.innerHTML = '<div class="col-12 text-center text-muted py-5">Nenhum livro encontrado</div>';
    return;
  }

  livrosFiltrados.forEach(livro => {
    const col = document.createElement('div');
    col.className = 'col-12'; // sempre um por linha

    const progresso = livro.NúmeroPáginas > 0 ? Math.round(((livro.PáginasLidas || 0) / livro.NúmeroPáginas) * 100) : 0;
    const statusClass = livro.Status === 'Finalizado' ? 'bg-success' : '';

    col.innerHTML = `
      <div class="livro-card livro-card-horizontal" data-id="${livro.ID}">
        <div class="d-flex align-items-start p-3">
          <!-- Informações à esquerda -->
          <div class="flex-grow-1 me-3">
            <div class="titulo fw-bold mb-1">${Util.escapeHTML(livro.Título) || 'Sem título'}</div>
            <div class="autor text-muted small mb-2">${Util.escapeHTML(livro.Autor) || 'Desconhecido'}</div>
            <span class="badge ${getStatusBadgeClass(livro.Status)} me-1">${livro.Status}</span>
            ${livro.Obra && livro.VolumeTotal > 1 ? `<span class="badge bg-secondary me-1">${Util.escapeHTML(livro.Obra)} · vol. ${livro.VolumeNumero || '?'} de ${livro.VolumeTotal}</span>` : ''}
            ${livro.Colecao ? `<span class="badge bg-info text-dark me-1">${Util.escapeHTML(livro.Colecao)}${livro.ColecaoNumero ? ' nº ' + livro.ColecaoNumero : ''}</span>` : ''}
            ${livro.Obra && livro.VolumeTotal > 1 ? `<div class="small text-muted mt-1">${progressoObraTexto(livro)}</div>` : ''}
            <div class="mt-2">${renderizarEstrelas(livro.Nota, livro.ID, true)}</div>
          </div>
          <!-- Capa à direita -->
          <div class="capa-wrapper-horizontal flex-shrink-0" style="width:70px; height:100px; background:var(--bg-secondary); border-radius:4px; overflow:hidden;">
            ${livro.URLCapa ? `<img src="${livro.URLCapa}" alt="Capa" loading="lazy" style="width:100%; height:100%; object-fit:cover;">` : '<i class="fas fa-book fa-2x text-muted d-flex align-items-center justify-content-center h-100"></i>'}
          </div>
        </div>
        <!-- Barra de progresso -->
        <div class="px-3 pb-2">
          <div class="progress" style="height:6px;" title="${progresso}% concluído">
            <div class="progress-bar ${statusClass}" role="progressbar" style="width:${progresso}%" aria-valuenow="${progresso}" aria-valuemin="0" aria-valuemax="100"></div>
          </div>
          <small class="text-muted">${progresso}% concluído</small>
        </div>
      </div>`;
    grid.appendChild(col);
  });

  // Eventos das estrelas
  grid.querySelectorAll('.estrela-editavel').forEach(estrela => {
    estrela.addEventListener('click', async (e) => {
      e.stopPropagation();
      const livroID = estrela.dataset.livro;
      const estrelaClicada = parseInt(estrela.dataset.estrela);
      const livro = livros.find(l => l.ID === livroID);
      const notaAtual = Math.round(Number(livro?.Nota)) || 0;
      const novaNota = (estrelaClicada === notaAtual) ? 0 : estrelaClicada;
      await atualizarNota(livroID, novaNota);
      aplicarFiltros();
    });
  });

  // Clique no card (exceto nas estrelas) abre o modal
  grid.querySelectorAll('.livro-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.classList.contains('estrela-editavel')) return;
      abrirModal(card.dataset.id);
    });
  });
}
  function abrirModal(id) {
    const livro = livros.find(l => l.ID === id);
    if (!livro) return;

    document.getElementById('modal-titulo').textContent = livro.Título || 'Detalhes';
    const progresso = livro.NúmeroPáginas > 0 ? Math.round(((livro.PáginasLidas || 0) / livro.NúmeroPáginas) * 100) : 0;

    document.getElementById('modal-conteudo').innerHTML = `
      <div class="row">
        <div class="col-md-4 text-center mb-3">
          ${livro.URLCapa ? `<img src="${livro.URLCapa}" alt="Capa" loading="lazy" class="capa-detalhe img-fluid shadow">` : '<i class="fas fa-book fa-5x text-muted"></i>'}
        </div>
        <div class="col-md-8">
          <h4>${Util.escapeHTML(livro.Título)}</h4>
          <p class="text-muted">${Util.escapeHTML(livro.Autor) || 'Autor desconhecido'}</p>
          <div class="mb-2">${renderizarEstrelas(livro.Nota, livro.ID, true)}</div>
          <table class="table table-sm">
            <tr><td><strong>Status</strong></td><td><span class="badge ${getStatusBadgeClass(livro.Status)}">${Util.escapeHTML(livro.Status)}</span></td></tr>
            <tr><td><strong>Editora</strong></td><td>${Util.escapeHTML(livro.Editora) || '-'}</td></tr>
            <tr><td><strong>Ano</strong></td><td>${livro.Ano || '-'}</td></tr>
            <tr><td><strong>Páginas</strong></td><td>${livro.NúmeroPáginas || '-'}</td></tr>
            <tr><td><strong>Páginas lidas</strong></td><td>${livro.PáginasLidas || 0} (${progresso}%)</td></tr>
            ${livro.Obra && livro.VolumeTotal > 1 ? `<tr><td><strong>Obra</strong></td><td>${Util.escapeHTML(livro.Obra)} — volume ${livro.VolumeNumero || '?'} de ${livro.VolumeTotal}<br><small class="text-muted">${progressoObraTexto(livro)}. Conta como 1 livro lido só com todos os volumes finalizados.</small></td></tr>` : ''}
            ${livro.Colecao ? `<tr><td><strong>Coleção</strong></td><td>${Util.escapeHTML(livro.Colecao)}${livro.ColecaoNumero ? ' nº ' + livro.ColecaoNumero : ''}${livro.ColecaoTotal ? ' de ' + livro.ColecaoTotal : ''}</td></tr>` : ''}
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

    // Eventos das estrelas no modal
    document.querySelectorAll('#modal-conteudo .estrela-editavel').forEach(estrela => {
      estrela.addEventListener('click', async (e) => {
        const livroID = estrela.dataset.livro;
        const estrelaClicada = parseInt(estrela.dataset.estrela);
        const livro = livros.find(l => l.ID === livroID);
        const notaAtual = Math.round(Number(livro?.Nota)) || 0;
        const novaNota = (estrelaClicada === notaAtual) ? 0 : estrelaClicada;
        await atualizarNota(livroID, novaNota);
        // Atualiza a exibição no modal sem fechá-lo
        abrirModal(livroID);
      });
    });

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
  function renderCatalogacao(livro, cat) {
    const obra = cat.obra || {};
    const edicoes = cat.edicoes || [];
    const exemplares = cat.exemplares || [];
    const leituras = cat.leituras || [];
    const emprestimos = cat.emprestimosAtivos || [];
    const rotuloEdicao = (e) => [e.editora, e.ano, e.edicao].filter(Boolean).join(' · ') || 'Edição sem dados';
    const emprestadoHtml = emprestimos.length
      ? `<div class="alert alert-warning py-2 small mb-2"><i class="fas fa-hand-holding me-1"></i><strong>Emprestado</strong> para ${escCat(emprestimos[0].para_quem || '?')} desde ${formatarData(emprestimos[0].data_emprestimo)}${emprestimos[0].previsao_devolucao ? ' · previsão de devolução ' + formatarData(emprestimos[0].previsao_devolucao) : ''}.</div>`
      : '';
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

        <h6 class="fw-bold mt-3">Edições (${edicoes.length})</h6>
        ${edicoes.map(e => `
          <div class="border rounded p-2 mb-2">
            <div><strong>${escCat(rotuloEdicao(e))}</strong>
              ${e.livro_id === livro.ID ? '<span class="badge bg-primary ms-1">desta ficha</span>' : ''}</div>
            ${linhaCat('ISBN', e.isbn)}${linhaCat('Idioma', e.idioma)}
            ${linhaCat('Tradutor(a)', e.tradutor)}${linhaCat('Ilustrador(a)', e.ilustrador)}
            ${linhaCat('Organizador(a)', e.organizador)}
            ${linhaCat('Coautores/funções', coautoresTexto(e.coautores))}
            ${linhaCat('Páginas', e.numero_paginas)}${linhaCat('Formato', e.formato)}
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

        <h6 class="fw-bold mt-3">Leituras (${leituras.length})</h6>
        ${leituras.map(l => `
          <div class="border rounded p-2 mb-2">
            <div><strong>Ciclo ${escCat(l.ciclo_numero)}</strong> — ${escCat(l.status || '')}
              ${l.livro_id === livro.ID ? '<span class="badge bg-primary ms-1">desta ficha</span>' : ''}</div>
            ${linhaCat('Início', l.data_inicio ? formatarData(l.data_inicio) : '')}
            ${linhaCat('Término', l.data_termino ? formatarData(l.data_termino) : '')}
            ${linhaCat('Páginas lidas', l.paginas_lidas)}
            ${linhaCat('Nota', l.nota)}${linhaCat('Avaliação', l.avaliacao)}
          </div>`).join('')}
        <details><summary class="text-primary" style="cursor:pointer">Adicionar outra leitura (novo ciclo)</summary>
          <div class="border rounded p-2 mt-2" id="mc-nova-leitura">
            <div class="row g-2">
              <div class="col-6"><label class="form-label small">Status</label>
                <select class="form-select form-select-sm mc-le-status">
                  <option>Quero ler</option><option>Lendo</option><option>Finalizado</option><option>Abandonado</option><option>Relendo</option>
                </select></div>
              <div class="col-6"><label class="form-label small">Páginas lidas</label>
                <input type="number" min="0" class="form-control form-control-sm mc-le-paginas" value="0"></div>
              <div class="col-6"><label class="form-label small">Início</label>
                <input type="date" class="form-control form-control-sm mc-le-inicio"></div>
              <div class="col-6"><label class="form-label small">Término</label>
                <input type="date" class="form-control form-control-sm mc-le-termino"></div>
              <div class="col-6"><label class="form-label small">Nota (0–5)</label>
                <input type="number" min="0" max="5" step="0.5" class="form-control form-control-sm mc-le-nota"></div>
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

    painel.querySelector('#mc-btn-add-edicao')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-nova-edicao');
      try {
        const r = await API.enviar({ acao: 'adicionarEdicao', livroID: livro.ID, edicao: {
          editora: v(raiz, '.mc-ed-editora'), ano: v(raiz, '.mc-ed-ano'), edicao: v(raiz, '.mc-ed-edicao'),
          isbn: v(raiz, '.mc-ed-isbn'), idioma: v(raiz, '.mc-ed-idioma'), tradutor: v(raiz, '.mc-ed-tradutor'),
          ilustrador: v(raiz, '.mc-ed-ilustrador'), organizador: v(raiz, '.mc-ed-organizador'),
          coautores: v(raiz, '.mc-ed-coautores'), numeroPaginas: v(raiz, '.mc-ed-paginas'),
          formato: v(raiz, '.mc-ed-formato')
        }});
        if (r && r.erro) throw new Error(r.erro);
        await recarregar('Edição adicionada!');
      } catch (e) { falhar(e); }
    });
    painel.querySelector('#mc-btn-add-exemplar')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-novo-exemplar');
      try {
        const r = await API.enviar({ acao: 'adicionarExemplar', livroID: livro.ID,
          exemplar: { edicaoID: v(raiz, '.mc-ex-edicao'), ...lerCamposExemplar(raiz) } });
        if (r && r.erro) throw new Error(r.erro);
        await recarregar('Exemplar adicionado!');
      } catch (e) { falhar(e); }
    });
    painel.querySelector('#mc-btn-add-leitura')?.addEventListener('click', async () => {
      const raiz = painel.querySelector('#mc-nova-leitura');
      try {
        const r = await API.enviar({ acao: 'adicionarLeitura', livroID: livro.ID, leitura: {
          status: v(raiz, '.mc-le-status'), paginasLidas: v(raiz, '.mc-le-paginas'),
          dataInicio: v(raiz, '.mc-le-inicio'), dataTermino: v(raiz, '.mc-le-termino'),
          nota: v(raiz, '.mc-le-nota')
        }});
        if (r && r.erro) throw new Error(r.erro);
        await recarregar('Leitura adicionada!');
      } catch (e) { falhar(e); }
    });
    painel.querySelectorAll('.mc-exemplar').forEach(bloco => {
      bloco.querySelector('.mc-btn-editar-exemplar')?.addEventListener('click', () => {
        bloco.querySelector('.mc-form-exemplar')?.classList.toggle('d-none');
      });
      bloco.querySelector('.mc-btn-salvar-exemplar')?.addEventListener('click', async () => {
        try {
          const r = await API.enviar({ acao: 'atualizarExemplar', id: bloco.dataset.exemplarId,
            exemplar: lerCamposExemplar(bloco) });
          if (r && r.erro) throw new Error(r.erro);
          await recarregar('Exemplar atualizado!');
        } catch (e) { falhar(e); }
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
      'relendo': 'badge-status-relendo'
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

  return { init, abrirDetalhes: abrirDetalhesPorId };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', Biblioteca.init);
} else {
  Biblioteca.init();
}
