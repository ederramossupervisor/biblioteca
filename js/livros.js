const Livros = (() => {
  const form = document.getElementById('book-form');
  const coverPreview = document.getElementById('cover-preview');
  const urlCapa = document.getElementById('urlCapa');
  const loadCoverBtn = document.getElementById('load-cover-btn');

  let editandoLivroID = null;
  // Só envia a catalogação na edição se ela foi carregada do banco; senão
  // os campos em branco apagariam procedência já registrada no painel.
  let catalogacaoCarregada = false;
  let notaSelecionada = 0; // nota geral manual: 0 = sem nota; 0,5–5 em meias estrelas
  let criteriosSelecionados = { notaEscrita: null, notaHistoriaConteudo: null, notaImpactoPessoal: null };

  function init() {
    if (!form) {
      console.warn('⚠️ Formulário de livro não encontrado no DOM.');
      return;
    }

    prepararEstrelasFormulario();
    Classificacao.iniciar();

    loadCoverBtn.addEventListener('click', () => {
      const urlConvertida = Util.converterLinkDrive(urlCapa.value);
      mostrarCapa(urlConvertida);
    });

    urlCapa.addEventListener('change', () => {
      const urlConvertida = Util.converterLinkDrive(urlCapa.value);
      mostrarCapa(urlConvertida);
    });

    form.addEventListener('submit', salvarLivro);
    document.getElementById('clear-form-btn')?.addEventListener('click', limparFormulario);

    criarBotaoCancelarEdicao();
    console.log('✅ Módulo Livros pronto.');
  }

  /* ========== AVALIAÇÃO NO FORMULÁRIO ========== */
  const CONTAINERS_CRITERIOS = {
    notaEscrita: 'nota-escrita-container',
    notaHistoriaConteudo: 'nota-historia-conteudo-container',
    notaImpactoPessoal: 'nota-impacto-pessoal-container'
  };

  function prepararEstrelasFormulario() {
    const painel = document.getElementById('avaliacao-formulario');
    if (!painel) return;
    painel.addEventListener('click', (e) => {
      const botao = e.target.closest('.avaliacao-metade');
      if (!botao) return;
      e.preventDefault();
      const campo = botao.dataset.campoAvaliacao;
      const valor = Number(botao.dataset.valorEstrela);
      if (campo === 'nota') {
        notaSelecionada = notaSelecionada === valor ? 0 : valor;
      } else if (Object.prototype.hasOwnProperty.call(criteriosSelecionados, campo)) {
        criteriosSelecionados[campo] = criteriosSelecionados[campo] === valor ? null : valor;
      }
      const tinhaFoco = document.activeElement === botao;
      atualizarAvaliacaoFormulario();
      if (tinhaFoco) {
        painel.querySelector(
          `.avaliacao-metade[data-campo-avaliacao="${campo}"][data-valor-estrela="${valor}"]`
        )?.focus({ preventScroll: true });
      }
    });
    document.getElementById('btn-usar-media-criterios')?.addEventListener('click', () => {
      const sugestao = AvaliacaoLivro.sugestaoNotaGeral(criteriosSelecionados);
      if (sugestao !== null) {
        notaSelecionada = sugestao;
        atualizarAvaliacaoFormulario();
      }
    });
    atualizarAvaliacaoFormulario();
  }

  function atualizarAvaliacaoFormulario() {
    const containerNota = document.getElementById('nota-estrelas-container');
    if (containerNota) {
      containerNota.innerHTML = AvaliacaoLivro.html(notaSelecionada || null, {
        editavel: true, campo: 'nota', rotulo: 'Nota geral'
      });
    }
    const hidden = document.getElementById('nota-hidden');
    if (hidden) hidden.value = notaSelecionada;
    const ancora = document.getElementById('nota-ancora');
    if (ancora) {
      ancora.textContent = notaSelecionada
        ? `${AvaliacaoLivro.formatar(notaSelecionada)} de 5 — ${AvaliacaoLivro.ancora(notaSelecionada)}`
        : 'Sem nota';
    }
    AvaliacaoLivro.CRITERIOS.forEach((criterio) => {
      const container = document.getElementById(CONTAINERS_CRITERIOS[criterio.campo]);
      const valor = criteriosSelecionados[criterio.campo];
      if (container) {
        container.innerHTML = AvaliacaoLivro.html(valor, {
          editavel: true, campo: criterio.campo, rotulo: criterio.rotulo
        });
      }
      const texto = document.querySelector(`[data-criterio-valor="${criterio.campo}"]`);
      if (texto) {
        texto.textContent = valor === null
          ? 'Não avaliado'
          : `${AvaliacaoLivro.formatar(valor)} de 5 — ${AvaliacaoLivro.ancora(valor)}`;
      }
    });
    const media = AvaliacaoLivro.mediaCriterios(criteriosSelecionados);
    const sugestaoBox = document.getElementById('avaliacao-sugestao');
    const sugestaoTexto = document.getElementById('avaliacao-sugestao-texto');
    if (sugestaoBox && sugestaoTexto) {
      sugestaoBox.hidden = media === null;
      if (media !== null) {
        const sugestao = AvaliacaoLivro.sugestaoNotaGeral(criteriosSelecionados);
        sugestaoTexto.textContent = `Média dos critérios preenchidos: ${media.toFixed(1).replace('.', ',')} (sugestão: ${AvaliacaoLivro.formatar(sugestao)}). A nota geral não muda sozinha.`;
      }
    }
  }

  /* ========== PREENCHIMENTO DO FORMULÁRIO ========== */
  function preencherFormularioCompleto(livro) {
    document.getElementById('titulo').value = livro.Título || '';
    document.getElementById('subtitulo').value = livro.Subtítulo || '';
    document.getElementById('autor').value = livro.Autor || '';
    document.getElementById('editora').value = livro.Editora || '';
    document.getElementById('ano').value = livro.Ano || '';
    document.getElementById('edicao').value = livro.Edição || '';
    // ISBN removido, campos de idioma e nacionalidade mantidos
    document.getElementById('idioma').value = livro.Idioma || '';
    document.getElementById('classico').checked = livro.Clássico === 'true' || livro.Clássico === true;
    document.getElementById('nacionalidadeAutor').value = livro.NacionalidadeAutor || '';
    document.getElementById('numeroPaginas').value = livro.NúmeroPáginas || '';
    document.getElementById('formato').value = livro.Formato || 'Físico';
    Classificacao.definir(livro.Gênero, livro.Subgênero);
    document.getElementById('status').value = livro.Status || 'Quero ler';
    // A nota já é guardada em estrelas (0 a 5). Só valores acima de 5 (formato antigo, 0-10)
    // são convertidos; antes toda nota era dividida por 2, o que reduzia a nota a cada edição.
    const notaOriginal = Number(livro.Nota) || 0;
    // Legado 0–10 (>5) converte para a meia estrela correspondente
    // (9 -> 4,5); nota atual 0–5 preserva a meia estrela.
    notaSelecionada = notaOriginal > 5
      ? (AvaliacaoLivro.normalizar(notaOriginal / 2) || 0)
      : (AvaliacaoLivro.normalizar(notaOriginal) || 0);
    criteriosSelecionados = AvaliacaoLivro.valoresCriterios(livro);
    atualizarAvaliacaoFormulario();
    // Preço e Tags removidos
    document.getElementById('observacoes').value = livro.Observações || '';
    document.getElementById('urlCapa').value = livro.URLCapa || livro.ImagemCapa || '';
    document.getElementById('paginasLidas').value = livro.PáginasLidas || 0;
    document.getElementById('paginasAnosAnteriores').value = livro.PaginasAnosAnteriores || 0;
    document.getElementById('paginasExtra').value = livro.PaginasExtra || 0;
    document.getElementById('paginasExtraAno').value = livro.PaginasExtraAno || '';
    document.getElementById('favorito').checked = livro.Favorito === 'true' || livro.Favorito === true;
    if (livro.URLCapa || livro.ImagemCapa) {
      mostrarCapa(livro.URLCapa || livro.ImagemCapa);
    }
    document.getElementById('obra').value = livro.Obra || '';
    document.getElementById('volumeNumero').value = livro.VolumeNumero || '';
    document.getElementById('volumeTotal').value = livro.VolumeTotal || '';
    document.getElementById('colecao').value = livro.Colecao || '';
    document.getElementById('colecaoNumero').value = livro.ColecaoNumero || '';
    document.getElementById('colecaoTotal').value = livro.ColecaoTotal || '';
    document.getElementById('data-inicio').value = livro.DataInício || '';
    document.getElementById('data-termino').value = livro.DataTérmino || '';
    document.getElementById('cat-isbn').value = livro.ISBN || '';
    ['cat-titulo-original','cat-ano-primeira','cat-idioma-original','cat-tradutor',
     'cat-ilustrador','cat-organizador','cat-coautores','cat-origem',
     'cat-origem-de-quem','cat-data-aquisicao','cat-localizacao','cat-conservacao',
     'cat-pagina-inicial-real','cat-pagina-final-real','cat-total-capitulos','cat-duracao-audio']
      .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    catalogacaoCarregada = false;
  }

  function formatarCoautores(coautores) {
    if (!Array.isArray(coautores)) return '';
    return coautores.map(c => c.funcao ? `${c.nome} (${c.funcao})` : c.nome).join('; ');
  }
  async function carregarCatalogacao(livroID) {
    try {
      const cat = await API.enviar({ acao: 'catalogacaoDoLivro', livroID });
      if (!cat || cat.erro || editandoLivroID !== livroID) return;
      const obra = cat.obra || {};
      const edicao = (cat.edicoes || []).find(e => e.livro_id === livroID) || (cat.edicoes || [])[0] || {};
      const exemplar = (cat.exemplares || []).find(x => x.livro_id === livroID) || (cat.exemplares || [])[0] || {};
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
      set('cat-titulo-original', obra.titulo_original);
      set('cat-ano-primeira', obra.ano_primeira_publicacao);
      set('cat-idioma-original', obra.idioma_original);
      if (edicao.isbn) set('cat-isbn', edicao.isbn);
      set('cat-tradutor', edicao.tradutor);
      set('cat-ilustrador', edicao.ilustrador);
      set('cat-organizador', edicao.organizador);
      set('cat-coautores', formatarCoautores(edicao.coautores));
      set('cat-origem', exemplar.origem);
      set('cat-origem-de-quem', exemplar.origem_de_quem);
      set('cat-data-aquisicao', exemplar.data_aquisicao);
      set('cat-localizacao', exemplar.localizacao);
      set('cat-conservacao', exemplar.conservacao);
      set('cat-pagina-inicial-real', edicao.pagina_inicial_real);
      set('cat-pagina-final-real', edicao.pagina_final_real);
      set('cat-total-capitulos', edicao.total_capitulos);
      set('cat-duracao-audio', edicao.duracao_audio_min);
      catalogacaoCarregada = true;
    } catch (e) {
      console.warn('Catalogação não carregada (campos preservados ao salvar):', e);
    }
  }

  function mostrarCapa(url) {
    coverPreview.innerHTML = url
      ? `<img src="${url}" alt="Capa do livro" class="img-fluid" onerror="this.parentElement.innerHTML='<span class=\'text-danger\'>Imagem inválida</span>'">`
      : '<span class="text-muted">Pré-visualização</span>';
  }

  // Se o nome digitado for o mesmo de uma coleção/série já usada (mudando
  // só caixa, acentos ou espaços), salva com a grafia já existente.
  function canonicalizarColecao(valor) {
    const limpo = String(valor || '').trim().replace(/\s+/g, ' ');
    if (!limpo) return '';
    const chave = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const opcoes = document.querySelectorAll('#colecoes-sugeridas option');
    for (const op of opcoes) {
      if (chave(op.value) === chave(limpo)) return op.value;
    }
    return limpo;
  }

  /* ========== SALVAR / EDITAR / EXCLUIR ========== */
  async function salvarLivro(e) {
    e.preventDefault();

    if (!form.checkValidity()) {
      form.classList.add('was-validated');
      Util.toast('Preencha os campos obrigatórios (Título e Autor).', 'warning');
      return;
    }

    const book = {
      titulo: document.getElementById('titulo').value,
      subtitulo: document.getElementById('subtitulo').value,
      autor: document.getElementById('autor').value,
      editora: document.getElementById('editora').value,
      classico: document.getElementById('classico').checked,
      ano: document.getElementById('ano').value,
      edicao: document.getElementById('edicao').value,
      idioma: document.getElementById('idioma').value,
      nacionalidadeAutor: document.getElementById('nacionalidadeAutor').value,
      numeroPaginas: document.getElementById('numeroPaginas').value,
      formato: document.getElementById('formato').value,
      genero: document.getElementById('genero').value,
      subgenero: document.getElementById('subgenero').value,
      status: document.getElementById('status').value,
      nota: notaSelecionada,   // nota geral manual: 0 = sem nota; 0,5–5
      notaEscrita: criteriosSelecionados.notaEscrita,
      notaHistoriaConteudo: criteriosSelecionados.notaHistoriaConteudo,
      notaImpactoPessoal: criteriosSelecionados.notaImpactoPessoal,
      favorito: document.getElementById('favorito').checked,
      observacoes: document.getElementById('observacoes').value,
      urlCapa: Util.converterLinkDrive(urlCapa.value),
      // "paginasLidas" não é mais enviado: o backend calcula sozinho a
      // partir de paginasAnosAnteriores + paginasExtra + soma das sessões.
      dataInicio: document.getElementById('data-inicio').value,
      paginasAnosAnteriores: Number(document.getElementById('paginasAnosAnteriores').value) || 0,
      paginasExtra: Number(document.getElementById('paginasExtra').value) || 0,
      paginasExtraAno: document.getElementById('paginasExtraAno').value
        ? Number(document.getElementById('paginasExtraAno').value)
        : '',
      dataTermino: document.getElementById('data-termino').value,
      obra: document.getElementById('obra').value,
      volumeNumero: document.getElementById('volumeNumero').value,
      volumeTotal: document.getElementById('volumeTotal').value,
      colecao: canonicalizarColecao(document.getElementById('colecao').value),
      colecaoNumero: document.getElementById('colecaoNumero').value,
      colecaoTotal: document.getElementById('colecaoTotal').value,
      isbn: document.getElementById('cat-isbn').value
    };
    if (!editandoLivroID || catalogacaoCarregada) {
      book.catalogacao = {
        tituloOriginal: document.getElementById('cat-titulo-original').value,
        anoPrimeiraPublicacao: document.getElementById('cat-ano-primeira').value,
        idiomaOriginal: document.getElementById('cat-idioma-original').value,
        tradutor: document.getElementById('cat-tradutor').value,
        ilustrador: document.getElementById('cat-ilustrador').value,
        organizador: document.getElementById('cat-organizador').value,
        coautores: document.getElementById('cat-coautores').value,
        origem: document.getElementById('cat-origem').value,
        origemDeQuem: document.getElementById('cat-origem-de-quem').value,
        dataAquisicao: document.getElementById('cat-data-aquisicao').value,
        localizacao: document.getElementById('cat-localizacao').value,
        conservacao: document.getElementById('cat-conservacao').value,
        paginaInicialReal: document.getElementById('cat-pagina-inicial-real').value,
        paginaFinalReal: document.getElementById('cat-pagina-final-real').value,
        totalCapitulos: document.getElementById('cat-total-capitulos').value,
        duracaoAudioMin: document.getElementById('cat-duracao-audio').value
      };
    }

    const btnSubmit = form.querySelector('button[type="submit"]');
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Salvando...';

    try {
      const isEdicao = !!editandoLivroID;
      let resposta;
      if (editandoLivroID) {
        resposta = await API.enviar({ acao: 'updateBook', id: editandoLivroID, book });
      } else {
        resposta = await API.enviar({ acao: 'addBook', book });
      }

      if (resposta && resposta.status === 'ok') {
        Util.toast(isEdicao ? 'Livro atualizado!' : 'Livro adicionado!', 'success');
        if (resposta.avisoCatalogacao) {
          Util.toast('Livro salvo, mas a catalogação não sincronizou: ' + resposta.avisoCatalogacao, 'warning');
        }
        limparFormulario();
        cancelarEdicao();
        if (isEdicao) voltarParaBiblioteca();
      } else {
        throw new Error(resposta?.mensagem || resposta?.erro || 'Falha no servidor');
      }
    } catch (erro) {
      Util.toast('Erro ao salvar: ' + erro.message, 'danger');
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = editandoLivroID
        ? '<i class="fas fa-save me-1"></i> Atualizar Livro'
        : '<i class="fas fa-save me-1"></i> Salvar Livro';
    }
  }

  function limparFormulario() {
    catalogacaoCarregada = false;
    form.reset();
    form.classList.remove('was-validated');
    coverPreview.innerHTML = '<span class="text-muted">Pré-visualização</span>';
    notaSelecionada = 0;
    criteriosSelecionados = { notaEscrita: null, notaHistoriaConteudo: null, notaImpactoPessoal: null };
    atualizarAvaliacaoFormulario();
  }

  function cancelarEdicao() {
    editandoLivroID = null;
    const cancelBtn = document.getElementById('cancel-edit-btn');
    if (cancelBtn) cancelBtn.classList.add('d-none');
    const btnSubmit = form.querySelector('button[type="submit"]');
    if (btnSubmit) btnSubmit.innerHTML = '<i class="fas fa-save me-1"></i> Salvar Livro';
    limparFormulario();
  }

  function voltarParaBiblioteca() {
    const link = document.querySelector('.nav-link[data-page="biblioteca"]');
    if (link) link.click();
    else {
      document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
      const pageBiblioteca = document.getElementById('page-biblioteca');
      if (pageBiblioteca) {
        pageBiblioteca.classList.add('active');
        if (typeof Biblioteca !== 'undefined' && Biblioteca.init) Biblioteca.init();
      }
    }
  }

  function editarLivro(livro) {
    const formEl = document.getElementById('book-form');
    if (!formEl) {
      Util.toast('Erro: formulário de livro não encontrado.', 'danger');
      return;
    }
    if (!document.getElementById('cancel-edit-btn')) {
      criarBotaoCancelarEdicao();
    }
    preencherFormularioCompleto(livro);
    editandoLivroID = livro.ID;
    carregarCatalogacao(livro.ID);
    const btnSubmit = formEl.querySelector('button[type="submit"]');
    if (btnSubmit) btnSubmit.innerHTML = '<i class="fas fa-save me-1"></i> Atualizar Livro';
    const cancelBtn = document.getElementById('cancel-edit-btn');
    if (cancelBtn) cancelBtn.classList.remove('d-none');
    document.querySelectorAll('.nav-link[data-page="adicionar"]').forEach(l => l.click());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function criarBotaoCancelarEdicao() {
    if (!document.getElementById('cancel-edit-btn')) {
      const btnCancel = document.createElement('button');
      btnCancel.type = 'button';
      btnCancel.id = 'cancel-edit-btn';
      btnCancel.className = 'btn btn-outline-warning ms-2 d-none';
      btnCancel.textContent = 'Cancelar Edição';
      btnCancel.addEventListener('click', cancelarEdicao);
      const botoesDiv = document.querySelector('#book-form .d-flex');
      if (botoesDiv) {
        botoesDiv.prepend(btnCancel);
      }
    }
  }

  // Inicialização
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, editarLivro, cancelarEdicao };
})();
