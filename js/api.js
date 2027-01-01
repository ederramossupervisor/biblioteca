const API = (() => {
  const SUPABASE_URL = SupabaseApp.URL;
  const SUPABASE_KEY = SupabaseApp.KEY;
  const sb = SupabaseApp.client;

  // Edge Function usada só pelas 2 ações que precisam rodar no servidor
  // (evitar CORS): proxyImage e buscarPalavra. Ver supabase/functions/leituras-utils.
  const EDGE_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/leituras-utils`;

  // Id do usuário logado (a sessão fica no próprio aparelho, sem ir à rede).
  async function uidAtual() {
    const { data } = await sb.auth.getSession();
    return data && data.session && data.session.user ? data.session.user.id : null;
  }

  const ACOES_CACHEAVEIS = new Set([
    'getConfigs', 'listAllBooks', 'listBooks', 'listarLocais', 'sessoesDosLocais', 'listNotes',
    'listQuotes', 'listWishes', 'listLoans', 'dashboard', 'timelineAtividades', 'buscarPalavra',
    'bingoEstado', 'auditoriaCatalogacao'
  ]);
  const CACHE_TTL_MS = 45000;
  const cache = new Map();
  let pendentes = 0;

  function despacharStatus(status) {
    window.dispatchEvent(new CustomEvent('api:status', { detail: { status } }));
  }
  function chaveCache(dados) { return JSON.stringify(dados); }

  async function todos(tabela, colunas) {
    const { data, error } = await sb.from(tabela).select(colunas || '*');
    if (error) throw new Error(error.message);
    return data || [];
  }

  // ========== MAPEAMENTOS (linha do Supabase <-> objeto no formato antigo) ==========
  // A taxonomia oficial junta conto e crônica numa categoria só. Registros
  // antigos/importados podem trazer só "Conto", só "Crônica" ou plural;
  // canonicaliza na leitura, na gravação e nas contagens para a distribuição
  // nunca separar a mesma categoria em duas fatias.
  const _ALIASES_CONTO_CRONICA = new Set([
    'conto', 'contos', 'cronica', 'cronicas',
    'conto e cronica', 'contos e cronicas'
  ]);
  function _normalizarGenero(valor) {
    const texto = (valor || '').toString().trim().replace(/\s+/g, ' ');
    if (!texto) return '';
    const chave = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return _ALIASES_CONTO_CRONICA.has(chave) ? 'Conto e crônica' : texto;
  }

  // Avaliação: nota geral manual em meias estrelas + critérios opcionais.
  // Critério vazio é null (não avaliado), nunca zero; edição parcial só
  // altera os critérios que vieram no objeto.
  const _CRITERIOS_AVALIACAO = [
    { campo: 'notaEscrita', coluna: 'nota_escrita', rotulo: 'Escrita' },
    { campo: 'notaHistoriaConteudo', coluna: 'nota_historia_conteudo', rotulo: 'História ou conteúdo' },
    { campo: 'notaImpactoPessoal', coluna: 'nota_impacto_pessoal', rotulo: 'Impacto pessoal' }
  ];
  function _numCriterio(valor) {
    if (valor === '' || valor === null || valor === undefined) return null;
    const n = Number(String(valor).replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.max(0.5, Math.min(5, Math.round(n * 2) / 2));
  }
  function _numNotaGeral(valor) {
    if (valor === '' || valor === null || valor === undefined) return null;
    const n = Number(String(valor).replace(',', '.'));
    if (!Number.isFinite(n)) return null;
    if (n <= 0) return 0;
    // Valor legado >5 (escala antiga 0–10) não é truncado aqui; a
    // conversão para meias estrelas acontece no formulário.
    if (n > 5) return n;
    return Math.max(0.5, Math.min(5, Math.round(n * 2) / 2));
  }
  function _criteriosDaLinha(linha) {
    const criterios = {};
    _CRITERIOS_AVALIACAO.forEach((c) => { criterios[c.campo] = _numCriterio(linha ? linha[c.coluna] : null); });
    return criterios;
  }
  function _aplicarCriterios(origem, destino) {
    if (!origem || !destino) return destino;
    _CRITERIOS_AVALIACAO.forEach((c) => {
      if (Object.prototype.hasOwnProperty.call(origem, c.campo)) {
        destino[c.coluna] = _numCriterio(origem[c.campo]);
      } else if (Object.prototype.hasOwnProperty.call(origem, c.coluna)) {
        destino[c.coluna] = _numCriterio(origem[c.coluna]);
      }
    });
    return destino;
  }
  function _mediaValores(valores) {
    const validos = (valores || []).map(_numCriterio).filter((v) => v !== null);
    return validos.length
      ? Math.round((validos.reduce((soma, v) => soma + v, 0) / validos.length) * 10) / 10
      : null;
  }

  function mapLivroFull(r) {
    return {
      ID: r.id, Título: r.titulo || '', Subtítulo: r.subtitulo || '', Autor: r.autor || '',
      Editora: r.editora || '', Ano: r.ano || '', Edição: r.edicao || '', ISBN: r.isbn || '',
      Idioma: r.idioma || '', NacionalidadeAutor: r.nacionalidade_autor || '',
      NúmeroPáginas: r.numero_paginas || '', Formato: r.formato || '', Gênero: _normalizarGenero(r.genero),
      Subgênero: r.subgenero || '', Status: r.status || '', DataInício: r.data_inicio || '',
      DataTérmino: r.data_termino || '', Nota: r.nota ?? '',
      NotaEscrita: r.nota_escrita ?? null, NotaHistoriaConteudo: r.nota_historia_conteudo ?? null,
      NotaImpactoPessoal: r.nota_impacto_pessoal ?? null, Avaliação: r.avaliacao || '',
      Favorito: !!r.favorito, Clássico: !!r.classico, Preço: r.preco ?? '',
      LocalCompra: r.local_compra || '', Tags: r.tags || '', Observações: r.observacoes || '',
      ImagemCapa: r.imagem_capa || '', URLCapa: r.url_capa || '', DataCadastro: r.data_cadastro || '',
      ÚltimaAtualização: r.ultima_atualizacao || '', PáginasLidas: r.paginas_lidas || 0,
      PaginasAnosAnteriores: r.paginas_anos_anteriores || 0, PaginasExtra: r.paginas_extra || 0,
      PaginasExtraAno: r.paginas_extra_ano || '', Obra: r.obra || '', VolumeNumero: r.volume_numero || '',
      VolumeTotal: r.volume_total || '', Colecao: r.colecao || '', ColecaoNumero: r.colecao_numero || '',
      ColecaoTotal: r.colecao_total || ''
    };
  }
  function mapLivroResumo(r) {
    return {
      ID: r.id, Título: r.titulo || '', Autor: r.autor || '', NúmeroPáginas: r.numero_paginas || '',
      Status: r.status || '', Nota: r.nota ?? '', NotaEscrita: r.nota_escrita ?? null,
      NotaHistoriaConteudo: r.nota_historia_conteudo ?? null, NotaImpactoPessoal: r.nota_impacto_pessoal ?? null,
      PáginasLidasAcumuladas: r.paginas_lidas || 0,
      URLCapa: r.url_capa || r.imagem_capa || '', ImagemCapa: r.imagem_capa || r.url_capa || '',
      Obra: r.obra || '', VolumeNumero: r.volume_numero || '', VolumeTotal: r.volume_total || '',
      Colecao: r.colecao || '', ColecaoNumero: r.colecao_numero || '', ColecaoTotal: r.colecao_total || ''
    };
  }
  function mapLivroInput(book) {
    return {
      titulo: book.titulo || '', subtitulo: book.subtitulo || '', autor: book.autor || '',
      editora: book.editora || '', ano: book.ano || '', edicao: book.edicao || '', isbn: book.isbn || '',
      idioma: book.idioma || '', nacionalidade_autor: book.nacionalidadeAutor || '',
      numero_paginas: Number(book.numeroPaginas) || 0, formato: book.formato || 'Físico',
      genero: _normalizarGenero(book.genero), subgenero: book.subgenero || '', status: book.status || 'Quero ler',
      data_inicio: book.dataInicio || null, data_termino: book.dataTermino || null,
      nota: _numNotaGeral(book.nota),
      nota_escrita: _numCriterio(book.notaEscrita),
      nota_historia_conteudo: _numCriterio(book.notaHistoriaConteudo),
      nota_impacto_pessoal: _numCriterio(book.notaImpactoPessoal),
      avaliacao: book.avaliacao || '', favorito: !!book.favorito, classico: !!book.classico,
      preco: (book.preco !== undefined && book.preco !== '') ? Number(book.preco) : null,
      local_compra: book.localCompra || '', tags: book.tags || '', observacoes: book.observacoes || '',
      imagem_capa: book.imagemCapa || '', url_capa: book.urlCapa || '',
      paginas_anos_anteriores: Number(book.paginasAnosAnteriores) || 0,
      paginas_extra: Number(book.paginasExtra) || 0,
      paginas_extra_ano: book.paginasExtraAno || null,
      obra: (book.obra || '').trim() || null,
      volume_numero: Number(book.volumeNumero) || null,
      volume_total: Number(book.volumeTotal) || null,
      colecao: _normalizarNomeColecao(book.colecao) || null,
      colecao_numero: Number(book.colecaoNumero) || null,
      colecao_total: Number(book.colecaoTotal) || null
    };
  }
  // Humor é escolhido por botões, mas registros antigos/importados podem
  // trazer erro de digitação (ex.: "Feiz"). Normaliza na leitura e na
  // gravação para o erro nunca virar categoria própria nos gráficos.
  const _HUMORES_CANONICOS = ['Feliz', 'Neutro', 'Triste', 'Cansado', 'Empolgado',
    'Relaxado', 'Reflexivo', 'Irritado', 'Emocionado', 'Confiante', 'Ansioso', 'Entediado'];
  const _CORRECOES_HUMOR = { feiz: 'Feliz' };
  function _normalizarHumor(valor) {
    const texto = (valor || '').toString().trim().replace(/\s+/g, ' ');
    if (!texto) return '';
    const chave = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (_CORRECOES_HUMOR[chave]) return _CORRECOES_HUMOR[chave];
    const canonico = _HUMORES_CANONICOS.find(
      (h) => h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === chave);
    return canonico || texto;
  }
  function mapSessaoFull(r) {
    return {
      ID: r.id, LivroID: r.livro_id, Data: r.data, 'HoraInício': r.hora_inicio || '',
      HoraFim: r.hora_fim || '', Tempo: r.tempo || 0, 'PáginaInicial': r.pagina_inicial || 0,
      'PáginaFinal': r.pagina_final || 0, 'PáginasLidas': r.paginas_lidas || 0, Local: r.local || '',
      Humor: _normalizarHumor(r.humor), Clima: r.clima || '', 'Distrações': r.distracoes || '',
      Observações: r.observacoes || '',
      CapituloInicial: r.capitulo_inicial ?? '', CapituloFinal: r.capitulo_final ?? '',
      PercentualInicial: r.percentual_inicial ?? '', PercentualFinal: r.percentual_final ?? '',
      AudioMinutoInicial: r.audio_minuto_inicial ?? '', AudioMinutoFinal: r.audio_minuto_final ?? ''
    };
  }
  function _paraMinutosDoDia(valor) {
    if (!valor) return 0;
    const partes = String(valor).split(':').map(Number);
    if (partes.length >= 2 && !isNaN(partes[0]) && !isNaN(partes[1])) return partes[0] * 60 + partes[1];
    return 0;
  }

  // Datas "YYYY-MM-DD" vindas do Supabase (colunas DATE, sem hora/fuso) são
  // interpretadas pelo JS como meia-noite EM UTC se usarmos `new Date(str)`
  // direto — o que desloca o dia em fusos negativos como o do Brasil
  // (vira o dia anterior à noite). parseDataLocal cria a data à meia-noite
  // no fuso LOCAL do navegador, e formatDataLocal faz o caminho inverso.
  function parseDataLocal(valor) {
    if (!valor) return null;
    const s = String(valor);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }
  function formatDataLocal(d) {
    if (!(d instanceof Date) || isNaN(d.getTime())) return null;
    const y = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${mm}-${dd}`;
  }


  // Normaliza nome de coleção/série ao salvar: apara e colapsa espaços,
  // para "Harry  Potter " e "Harry Potter" não virarem coleções distintas.
  // (A caixa canônica de um nome já usado é resolvida no formulário, a
  // partir das sugestões; o agrupamento abaixo ignora caixa e acentos.)
  function _normalizarNomeColecao(nome) {
    return (nome || '').toString().trim().replace(/\s+/g, ' ');
  }
  function _chaveColecao(nome) {
    return _normalizarNomeColecao(nome).toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // ========== OBRA EM VOLUMES / COLEÇÃO ==========
  // Volume: registro próprio (capa/páginas/status), ligado pela `obra`.
  // A obra só conta como 1 livro lido quando TODOS os volumes finalizam;
  // páginas contam sempre, volume a volume. Coleção: cada livro conta
  // sozinho; a coleção só ganha estatística própria (x de y).
  function _ehVolume(l) {
    return !!((l.obra || '').toString().trim()) && (Number(l.volume_total) || 0) > 1;
  }
  function _chaveObra(l) { return (l.obra || '').toString().trim().toLowerCase(); }
  // Lista de "livros concluídos" já colapsada (Etapa 2: por CICLO).
  // Regra: conta cada ciclo finalizado no ano do seu data_termino; obra em
  // volumes conta 1 por ciclo completo (todos os volumes finalizados
  // naquele ciclo, data = término do último volume). Assim, começar uma
  // releitura NÃO apaga a conclusão anterior das estatísticas do ano dela,
  // e concluir a releitura conta no ano da nova conclusão — sem duplicar o
  // ciclo atual, porque a fonte é `leituras`, não o status de `livros`.
  // Sem ciclos carregados (ciclosPorLivro nulo) ou livro sem leitura
  // registrada, cai na regra antiga (status/data_termino de `livros`).
  // Com 1 ciclo por livro (dados atuais), o resultado é idêntico ao de antes.
  function _ciclosConcluidosDoLivro(l, ciclosPorLivro) {
    if (ciclosPorLivro && l.id && Object.prototype.hasOwnProperty.call(ciclosPorLivro, l.id)) {
      return (ciclosPorLivro[l.id] || []).filter((c) => c.status === 'Finalizado');
    }
    return l.status === 'Finalizado'
      ? [{ ciclo_numero: 1, status: 'Finalizado', data_termino: l.data_termino || null,
           nota: l.nota ?? null, nota_escrita: l.nota_escrita ?? null,
           nota_historia_conteudo: l.nota_historia_conteudo ?? null,
           nota_impacto_pessoal: l.nota_impacto_pessoal ?? null }]
      : [];
  }
  function _concluidosColapsados(livrosRaw, ciclosPorLivro) {
    const concluidos = [];
    const obras = {};
    (livrosRaw || []).forEach((l) => {
      if (_ehVolume(l)) {
        const chave = _chaveObra(l);
        if (!obras[chave]) obras[chave] = [];
        obras[chave].push(l);
        return;
      }
      _ciclosConcluidosDoLivro(l, ciclosPorLivro).forEach((ciclo) => {
        const capa = l.url_capa || l.imagem_capa || '';
        concluidos.push({
          id: l.id || null, ids: l.id ? [l.id] : [],
          titulo: l.titulo || '', autor: l.autor || '', editora: l.editora || '',
          genero: _normalizarGenero(l.genero), subgenero: (l.subgenero || '').toString().trim(),
          numPag: Number(l.numero_paginas) || 0,
          capa, capas: capa ? [{ titulo: l.titulo || '', capa }] : [],
          nota: _numNotaGeral(ciclo.nota ?? l.nota) || null,
          ..._criteriosDaLinha({ nota_escrita: ciclo.nota_escrita ?? l.nota_escrita, nota_historia_conteudo: ciclo.nota_historia_conteudo ?? l.nota_historia_conteudo, nota_impacto_pessoal: ciclo.nota_impacto_pessoal ?? l.nota_impacto_pessoal }),
          favorito: !!l.favorito,
          dataInicio: l.data_inicio ? parseDataLocal(l.data_inicio) : null,
          dataTermino: ciclo.data_termino ? parseDataLocal(ciclo.data_termino) : null
        });
      });
    });
    Object.values(obras).forEach((volumes) => {
      const total = Math.max(...volumes.map((v) => Number(v.volume_total) || 0));
      const numeros = new Set(volumes.map((v) => Number(v.volume_numero) || 0));
      if (!(total > 1 && numeros.size >= total)) return;
      const ciclosPorVolume = volumes.map((v) => _ciclosConcluidosDoLivro(v, ciclosPorLivro));
      const numerosCiclo = new Set();
      ciclosPorVolume.forEach((ciclos) => ciclos.forEach((c) => numerosCiclo.add(Number(c.ciclo_numero) || 1)));
      numerosCiclo.forEach((numeroCiclo) => {
        const doCiclo = ciclosPorVolume.map((ciclos) =>
          ciclos.find((c) => (Number(c.ciclo_numero) || 1) === numeroCiclo));
        if (doCiclo.some((c) => !c)) return; // ciclo incompleto: não conta
        const datas = doCiclo.map((c) => c.data_termino ? parseDataLocal(c.data_termino) : null);
        const dataTermino = datas.every((d) => d && !isNaN(d.getTime()))
          ? new Date(Math.max(...datas.map((d) => d.getTime()))) : null;
        const ordenados = volumes.slice().sort((a, b) => (Number(a.volume_numero) || 0) - (Number(b.volume_numero) || 0));
        const ultimo = ordenados[ordenados.length - 1];
        const notas = volumes.map((v, indice) => _numNotaGeral((doCiclo[indice] && doCiclo[indice].nota) ?? v.nota))
          .filter((n) => n !== null && n > 0);
        const criteriosObra = {};
        _CRITERIOS_AVALIACAO.forEach((c) => {
          criteriosObra[c.campo] = _mediaValores(volumes.map((v, indice) =>
            (doCiclo[indice] && doCiclo[indice][c.coluna]) ?? v[c.coluna]));
        });
        const inicios = volumes.map((v) => v.data_inicio ? parseDataLocal(v.data_inicio) : null)
          .filter((d) => d && !isNaN(d.getTime()));
        concluidos.push({
          id: ultimo.id || null,
          ids: volumes.map((v) => v.id).filter(Boolean),
          titulo: (ultimo.obra || ultimo.titulo || '').toString().trim(),
          autor: ultimo.autor || '', editora: ultimo.editora || '',
          genero: _normalizarGenero(ultimo.genero), subgenero: (ultimo.subgenero || '').toString().trim(),
          numPag: volumes.reduce((soma, v) => soma + (Number(v.numero_paginas) || 0), 0),
          capa: ultimo.url_capa || ultimo.imagem_capa || (ordenados[0].url_capa || ordenados[0].imagem_capa || ''),
          capas: ordenados.map((v) => ({ titulo: v.titulo || '', capa: v.url_capa || v.imagem_capa || '' })),
          nota: notas.length ? Math.round((notas.reduce((s, n) => s + n, 0) / notas.length) * 10) / 10 : null,
          ...criteriosObra,
          favorito: volumes.some((v) => !!v.favorito),
          dataInicio: inicios.length ? new Date(Math.min(...inicios.map((d) => d.getTime()))) : null,
          dataTermino
        });
      });
    });
    return concluidos;
  }
  // Mapa livro_id -> ciclos (leituras), ligando ciclos antigos pela obra.
  // Se a leitura falhar, devolve null e as estatísticas usam a regra antiga.
  async function _ciclosPorLivro() {
    try {
      const [obrasR, leiturasR] = await Promise.all([
        sb.from('obras').select('id,livro_origem_id'),
        sb.from('leituras').select('obra_id,livro_id,ciclo_numero,status,data_termino,nota,nota_escrita,nota_historia_conteudo,nota_impacto_pessoal')
      ]);
      if (obrasR.error || leiturasR.error) return null;
      const livroDaObra = {};
      (obrasR.data || []).forEach((o) => { livroDaObra[o.id] = o.livro_origem_id; });
      const mapa = {};
      (leiturasR.data || []).forEach((le) => {
        const livroID = le.livro_id || livroDaObra[le.obra_id];
        if (!livroID) return;
        if (!mapa[livroID]) mapa[livroID] = [];
        mapa[livroID].push(le);
      });
      return mapa;
    } catch (e) {
      console.warn('Ciclos de leitura não carregados p/ estatísticas:', e);
      return null;
    }
  }
  // Conta concluídos num ano (e mês, se dado). Sem data de término conta no
  // ano corrente, como o app já fazia. ano=null conta todos os tempos.
  function _contarConcluidos(livrosRaw, ano, mes, ciclosPorLivro) {
    const anoCorrente = new Date().getFullYear();
    return _concluidosColapsados(livrosRaw, ciclosPorLivro).filter((c) => {
      if (ano === null || ano === undefined) return true;
      if (!c.dataTermino || isNaN(c.dataTermino.getTime())) {
        return ano === anoCorrente && (mes === null || mes === undefined);
      }
      if (c.dataTermino.getFullYear() !== ano) return false;
      return mes === null || mes === undefined || c.dataTermino.getMonth() === mes;
    }).length;
  }
  // Coleções/séries (Etapa 3): união da coleção PRIMÁRIA
  // (livros.colecao*) com os vínculos de `colecoes_livros`, sem duplicar
  // o mesmo livro na mesma coleção (o vínculo, mais rico, prevalece nos
  // campos que tiver; o que faltar nele cai para a primária). Sem
  // vínculos carregados, o resultado é idêntico ao de antes.
  function _entradasColecoes(livrosRaw, vinculos) {
    const porLivro = {};
    (livrosRaw || []).forEach((l) => { if (l.id) porLivro[l.id] = l; });
    const entradas = {}; // chaveColecao -> { nome, porLivro: {livroID: entrada} }
    const garantir = (nome) => {
      const chave = _chaveColecao(nome);
      if (!entradas[chave]) entradas[chave] = { nome: _normalizarNomeColecao(nome), porLivro: {} };
      return entradas[chave];
    };
    (livrosRaw || []).forEach((l) => {
      const nome = _normalizarNomeColecao(l.colecao);
      if (!nome || !l.id) return;
      garantir(nome).porLivro[l.id] = {
        livro: l, numero: Number(l.colecao_numero) || 0,
        total: Number(l.colecao_total) || 0,
        ordemPublicacao: null, ordemLeitura: null,
        papel: 'principal', seriePai: '', primaria: true
      };
    });
    (vinculos || []).forEach((v) => {
      const l = porLivro[v.livro_id];
      const nome = _normalizarNomeColecao(v.nome);
      if (!l || !nome) return;
      const colecao = garantir(nome);
      const anterior = colecao.porLivro[l.id];
      colecao.porLivro[l.id] = {
        livro: l,
        numero: v.numero != null ? Number(v.numero) || 0 : (anterior ? anterior.numero : 0),
        total: v.total != null ? Number(v.total) || 0 : (anterior ? anterior.total : 0),
        ordemPublicacao: v.ordem_publicacao != null ? Number(v.ordem_publicacao) : null,
        ordemLeitura: v.ordem_leitura != null ? Number(v.ordem_leitura) : null,
        papel: v.papel || 'principal', seriePai: v.serie_pai || '',
        primaria: !!(anterior && anterior.primaria)
      };
    });
    return Object.values(entradas);
  }
  function _ordenarEntradasColecao(entradas, modo) {
    const valor = (e) => {
      if (modo === 'leitura' && e.ordemLeitura != null) return e.ordemLeitura;
      if (e.ordemPublicacao != null) return e.ordemPublicacao;
      return e.numero || Infinity;
    };
    return entradas.slice().sort((a, b) => {
      const va = valor(a), vb = valor(b);
      if (va !== vb) return va - vb;
      return (a.livro.titulo || '').localeCompare(b.livro.titulo || '');
    });
  }
  function _estatisticasColecoes(livrosRaw, vinculos) {
    return _entradasColecoes(livrosRaw, vinculos).map((c) => {
      const entradas = Object.values(c.porLivro);
      const ordenadas = _ordenarEntradasColecao(entradas, 'publicacao');
      const temOrdemLeitura = entradas.some((e) => e.ordemLeitura != null);
      // Próximo/atual: pela ordem de leitura quando ela existe; senão,
      // pela numeração, como antes.
      const fila = temOrdemLeitura ? _ordenarEntradasColecao(entradas, 'leitura') : ordenadas;
      const totalInformado = Math.max(0, ...entradas.map((e) => e.total || 0));
      const total = totalInformado || entradas.length;
      const lidos = entradas.filter((e) => e.livro.status === 'Finalizado').length;
      const atual = fila.find((e) => e.livro.status === 'Lendo' || e.livro.status === 'Relendo') || null;
      const proximo = atual || fila.find((e) => e.livro.status !== 'Finalizado') || null;
      let faltantes = [];
      if (totalInformado > 0) {
        const presentes = new Set(entradas.map((e) => e.numero || 0));
        for (let n = 1; n <= totalInformado; n++) if (!presentes.has(n)) faltantes.push(n);
      }
      const resumo = (e) => e ? {
        numero: e.numero || 0, titulo: e.livro.titulo || '', status: e.livro.status || ''
      } : null;
      return {
        nome: c.nome, registrados: entradas.length, lidos,
        lendo: entradas.filter((e) => e.livro.status === 'Lendo' || e.livro.status === 'Relendo').length,
        total, totalInformado,
        paginas: entradas.reduce((soma, e) => soma + (Number(e.livro.numero_paginas) || 0), 0),
        paginasLidas: entradas.reduce((soma, e) => soma + (Number(e.livro.paginas_lidas) || 0), 0),
        atual: resumo(atual), proximo: resumo(proximo), faltantes, temOrdemLeitura,
        livros: ordenadas.map((e) => ({
          livroID: e.livro.id, numero: e.numero || 0, titulo: e.livro.titulo || '',
          subtitulo: e.livro.subtitulo || '', status: e.livro.status || '',
          paginas: Number(e.livro.numero_paginas) || 0,
          paginasLidas: Number(e.livro.paginas_lidas) || 0,
          urlCapa: e.livro.url_capa || e.livro.imagem_capa || '',
          ordemPublicacao: e.ordemPublicacao, ordemLeitura: e.ordemLeitura,
          papel: e.papel, seriePai: e.seriePai, primaria: e.primaria
        }))
      };
    }).sort((a, b) => a.nome.localeCompare(b.nome));
  }
  // Vínculos de coleção do usuário (RLS). Se a tabela ainda não existir
  // ou a leitura falhar, devolve [] e tudo segue só com a primária.
  async function _vinculosColecoes() {
    try {
      const { data, error } = await sb.from('colecoes_livros').select('*');
      if (error) return [];
      return data || [];
    } catch (e) {
      console.warn('Vínculos de coleção não carregados:', e);
      return [];
    }
  }
  // Coleções de um livro (primária + vínculos, sem duplicar), no formato
  // usado pela Biblioteca (filtro, busca, badges).
  function _colecoesDoLivroRaw(livroRaw, vinculosDoLivro) {
    const mapa = {};
    const nomePrimaria = _normalizarNomeColecao(livroRaw.colecao);
    if (nomePrimaria) {
      mapa[_chaveColecao(nomePrimaria)] = {
        nome: nomePrimaria, numero: Number(livroRaw.colecao_numero) || '',
        total: Number(livroRaw.colecao_total) || '', ordemPublicacao: null,
        ordemLeitura: null, papel: 'principal', seriePai: '', primaria: true
      };
    }
    (vinculosDoLivro || []).forEach((v) => {
      const nome = _normalizarNomeColecao(v.nome);
      if (!nome) return;
      const chave = _chaveColecao(nome);
      const anterior = mapa[chave];
      mapa[chave] = {
        nome, numero: v.numero != null ? v.numero : (anterior ? anterior.numero : ''),
        total: v.total != null ? v.total : (anterior ? anterior.total : ''),
        ordemPublicacao: v.ordem_publicacao != null ? Number(v.ordem_publicacao) : null,
        ordemLeitura: v.ordem_leitura != null ? Number(v.ordem_leitura) : null,
        papel: v.papel || 'principal', seriePai: v.serie_pai || '',
        primaria: !!(anterior && anterior.primaria)
      };
    });
    return Object.values(mapa).sort((a, b) =>
      (b.primaria - a.primaria) || a.nome.localeCompare(b.nome));
  }
  function _progressoObras(livrosRaw) {
    const mapa = {};
    (livrosRaw || []).forEach((l) => {
      if (!_ehVolume(l)) return;
      const chave = _chaveObra(l);
      if (!mapa[chave]) mapa[chave] = { nome: (l.obra || '').toString().trim(), volumes: [] };
      mapa[chave].volumes.push(l);
    });
    return Object.values(mapa).map((o) => {
      const volumes = o.volumes.slice().sort((a, b) => (Number(a.volume_numero) || 0) - (Number(b.volume_numero) || 0));
      const total = Math.max(...volumes.map((v) => Number(v.volume_total) || 0));
      return {
        nome: o.nome, total, registrados: volumes.length,
        finalizados: volumes.filter((v) => v.status === 'Finalizado').length,
        paginas: volumes.reduce((s, v) => s + (Number(v.numero_paginas) || 0), 0),
        paginasLidas: volumes.reduce((s, v) => s + (Number(v.paginas_lidas) || 0), 0),
        volumes: volumes.map((v) => ({
          numero: Number(v.volume_numero) || 0, titulo: v.titulo || '', subtitulo: v.subtitulo || '',
          status: v.status || '', paginas: Number(v.numero_paginas) || 0,
          paginasLidas: Number(v.paginas_lidas) || 0, urlCapa: v.url_capa || v.imagem_capa || ''
        }))
      };
    }).sort((a, b) => a.nome.localeCompare(b.nome));
  }

  // ========== LIVROS ==========
  async function adicionarLivro(book) {
    const row = mapLivroInput(book);
    row.paginas_lidas = (row.paginas_anos_anteriores || 0) + (row.paginas_extra || 0);
    const { data, error } = await sb.from('livros').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    // Camadas obra/edição/exemplar/leitura (Etapa 1). Se a sincronização
    // falhar, o livro já existe: não reportar erro (evita duplicar ao
    // tentar de novo); as camadas são criadas ao abrir a catalogação.
    try {
      await _sincronizarCatalogacao(data.id, book);
      return { status: 'ok', id: data.id };
    } catch (e) {
      console.warn('Catalogação não sincronizada ao adicionar:', e);
      return { status: 'ok', id: data.id, avisoCatalogacao: e.message };
    }
  }
  async function _comColecoes(livrosRaw, mapFn) {
    const vinculos = await _vinculosColecoes();
    const porLivro = {};
    vinculos.forEach((v) => {
      if (!porLivro[v.livro_id]) porLivro[v.livro_id] = [];
      porLivro[v.livro_id].push(v);
    });
    return livrosRaw.map((r) => {
      const livro = mapFn(r);
      livro.Colecoes = _colecoesDoLivroRaw(r, porLivro[r.id] || []);
      return livro;
    });
  }
  async function listarLivros() { return _comColecoes(await todos('livros'), mapLivroResumo); }
  async function listarLivrosCompleto() { return _comColecoes(await todos('livros'), mapLivroFull); }
  // PATCH de verdade: só entram no UPDATE os campos que vieram em
  // `novosDados`. Antes disso usava mapLivroInput (pensada pra INSERT, com
  // valor padrão pra tudo que não vier preenchido) — então uma chamada
  // parcial, como { nota: 5 } ao clicar nas estrelas, sobrescrevia a linha
  // inteira no Supabase e apagava Título, Status, Datas etc. de volta para
  // os valores padrão (ex.: Status virava "Quero ler" de novo).
  function mapLivroPartial(book) {
    const row = {};
    const tem = (chave) => Object.prototype.hasOwnProperty.call(book || {}, chave);

    if (tem('titulo')) row.titulo = book.titulo || '';
    if (tem('subtitulo')) row.subtitulo = book.subtitulo || '';
    if (tem('autor')) row.autor = book.autor || '';
    if (tem('editora')) row.editora = book.editora || '';
    if (tem('ano')) row.ano = book.ano || '';
    if (tem('edicao')) row.edicao = book.edicao || '';
    if (tem('isbn')) row.isbn = book.isbn || '';
    if (tem('idioma')) row.idioma = book.idioma || '';
    if (tem('nacionalidadeAutor')) row.nacionalidade_autor = book.nacionalidadeAutor || '';
    if (tem('numeroPaginas')) row.numero_paginas = Number(book.numeroPaginas) || 0;
    if (tem('formato')) row.formato = book.formato || 'Físico';
    if (tem('genero')) row.genero = _normalizarGenero(book.genero);
    if (tem('subgenero')) row.subgenero = book.subgenero || '';
    if (tem('status')) row.status = book.status || 'Quero ler';
    if (tem('dataInicio')) row.data_inicio = book.dataInicio || null;
    if (tem('dataTermino')) row.data_termino = book.dataTermino || null;
    if (tem('nota')) row.nota = _numNotaGeral(book.nota);
    _aplicarCriterios(book, row);
    if (tem('avaliacao')) row.avaliacao = book.avaliacao || '';
    if (tem('favorito')) row.favorito = !!book.favorito;
    if (tem('classico')) row.classico = !!book.classico;
    if (tem('preco')) row.preco = (book.preco !== undefined && book.preco !== '') ? Number(book.preco) : null;
    if (tem('localCompra')) row.local_compra = book.localCompra || '';
    if (tem('tags')) row.tags = book.tags || '';
    if (tem('observacoes')) row.observacoes = book.observacoes || '';
    if (tem('imagemCapa')) row.imagem_capa = book.imagemCapa || '';
    if (tem('urlCapa')) row.url_capa = book.urlCapa || '';
    if (tem('paginasAnosAnteriores')) row.paginas_anos_anteriores = Number(book.paginasAnosAnteriores) || 0;
    if (tem('paginasExtra')) row.paginas_extra = Number(book.paginasExtra) || 0;
    if (tem('paginasExtraAno')) row.paginas_extra_ano = book.paginasExtraAno || null;
    if (tem('obra')) row.obra = (book.obra || '').trim() || null;
    if (tem('volumeNumero')) row.volume_numero = Number(book.volumeNumero) || null;
    if (tem('volumeTotal')) row.volume_total = Number(book.volumeTotal) || null;
    if (tem('colecao')) row.colecao = _normalizarNomeColecao(book.colecao) || null;
    if (tem('colecaoNumero')) row.colecao_numero = Number(book.colecaoNumero) || null;
    if (tem('colecaoTotal')) row.colecao_total = Number(book.colecaoTotal) || null;

    return row;
  }
  async function atualizarLivro(id, novosDados) {
    const row = mapLivroPartial(novosDados);
    row.ultima_atualizacao = new Date().toISOString();

    // Livros antigos (cadastrados antes das sessões) guardam as páginas lidas só em
    // `paginas_lidas`, com "anos anteriores" e "extra" zerados. Se esta edição NÃO está
    // mexendo nesses dois campos, o recálculo não pode zerar essas páginas.
    let preservarPaginasLegadas = true;
    if ('paginas_anos_anteriores' in row || 'paginas_extra' in row) {
      const { data: atual } = await sb.from('livros')
        .select('paginas_anos_anteriores,paginas_extra').eq('id', id).single();
      if (atual) {
        const mudouAnos = 'paginas_anos_anteriores' in row
          && (Number(row.paginas_anos_anteriores) || 0) !== (Number(atual.paginas_anos_anteriores) || 0);
        const mudouExtra = 'paginas_extra' in row
          && (Number(row.paginas_extra) || 0) !== (Number(atual.paginas_extra) || 0);
        preservarPaginasLegadas = !(mudouAnos || mudouExtra);
      }
    }

    // Coleção primária anterior: se o formulário renomear/limpar a
    // primária, o vínculo correspondente em colecoes_livros acompanha.
    let colecaoAnterior = null;
    if ('colecao' in row || 'colecao_numero' in row || 'colecao_total' in row) {
      const { data: antes } = await sb.from('livros')
        .select('colecao,colecao_numero,colecao_total').eq('id', id).single();
      if (antes) colecaoAnterior = antes;
    }
    const { error } = await sb.from('livros').update(row).eq('id', id);
    if (error) throw new Error(error.message);
    await _recalcularProgressoLivro(id, { preservarPaginasLegadas });
    try {
      await _sincronizarCatalogacao(id, novosDados, colecaoAnterior);
      return { status: 'ok' };
    } catch (e) {
      console.warn('Catalogação não sincronizada ao atualizar:', e);
      return { status: 'ok', avisoCatalogacao: e.message };
    }
  }
  async function excluirLivro(id) {
    // FKs em cascata apagam obra/edições/exemplares/leituras ligados.
    const { error } = await sb.from('livros').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  // ========== CATALOGAÇÃO: OBRA · EDIÇÃO · EXEMPLAR · LEITURA (Etapa 1) ==========
  // `livros` segue como projeção de compatibilidade; estas camadas guardam
  // a identidade bibliográfica completa e a procedência do exemplar.
  // Campos de catalogação só são sobrescritos quando vêm em
  // `book.catalogacao` (edição parcial, ex.: nota pelas estrelas, preserva).
  // Número opcional do progresso fiel: ''/null/ inválido -> null (nunca 0
  // inventado); percentual é limitado a 0–100.
  function _numOuNull(valor, opcoes = {}) {
    if (valor === '' || valor === null || valor === undefined) return null;
    const n = Number(valor);
    if (!Number.isFinite(n) || n < 0) return null;
    if (opcoes.percentual) return Math.min(100, n);
    return opcoes.inteiro ? Math.round(n) : n;
  }
  function _parseCoautores(valor) {
    if (Array.isArray(valor)) {
      return valor.filter(c => c && (c.nome || '').toString().trim())
        .map(c => ({ nome: String(c.nome).trim(), funcao: String(c.funcao || '').trim() }));
    }
    return String(valor || '').split(/[;\n]/).map(s => s.trim()).filter(Boolean).map(parte => {
      const m = parte.match(/^(.*?)\s*\(([^)]*)\)\s*$/) || parte.match(/^(.*?)\s+[—–]\s+(.*)$/);
      return m ? { nome: m[1].trim(), funcao: m[2].trim() } : { nome: parte, funcao: '' };
    });
  }
  async function _inserirOuBuscar(tabela, row, colunaBusca, valorBusca) {
    const { data, error } = await sb.from(tabela).insert(row).select('*').single();
    if (!error) return data;
    // Corrida/duplicidade do registro primário: busca o que já existe.
    const { data: existente } = await sb.from(tabela).select('*').eq(colunaBusca, valorBusca).maybeSingle();
    if (existente) return existente;
    throw new Error(error.message);
  }
  async function _garantirCamadas(livro) {
    let { data: obra } = await sb.from('obras').select('*').eq('livro_origem_id', livro.id).maybeSingle();
    if (!obra) {
      obra = await _inserirOuBuscar('obras', {
        livro_origem_id: livro.id, titulo: livro.titulo, subtitulo: livro.subtitulo,
        autor: livro.autor, genero: _normalizarGenero(livro.genero), subgenero: livro.subgenero,
        nacionalidade_autor: livro.nacionalidade_autor, classico: !!livro.classico
      }, 'livro_origem_id', livro.id);
    }
    let { data: edicao } = await sb.from('edicoes').select('*').eq('livro_id', livro.id).maybeSingle();
    if (!edicao) {
      edicao = await _inserirOuBuscar('edicoes', {
        obra_id: obra.id, livro_id: livro.id, editora: livro.editora, ano: livro.ano,
        edicao: livro.edicao, isbn: livro.isbn, idioma: livro.idioma,
        numero_paginas: livro.numero_paginas, formato: livro.formato,
        url_capa: livro.url_capa, imagem_capa: livro.imagem_capa
      }, 'livro_id', livro.id);
    }
    let { data: exemplar } = await sb.from('exemplares').select('*').eq('livro_id', livro.id).maybeSingle();
    if (!exemplar) {
      exemplar = await _inserirOuBuscar('exemplares', {
        edicao_id: edicao.id, livro_id: livro.id,
        preco: livro.preco, local_compra: livro.local_compra
      }, 'livro_id', livro.id);
    }
    let { data: leitura } = await sb.from('leituras').select('*').eq('livro_id', livro.id).maybeSingle();
    if (!leitura) {
      const { data: ciclosExistentes } = await sb.from('leituras')
        .select('ciclo_numero').eq('obra_id', obra.id);
      const proximoCiclo = Math.max(0, ...(ciclosExistentes || []).map(r => Number(r.ciclo_numero) || 0)) + 1;
      leitura = await _inserirOuBuscar('leituras', {
        obra_id: obra.id, edicao_id: edicao.id, exemplar_id: exemplar.id,
        livro_id: livro.id, ciclo_numero: proximoCiclo, status: livro.status,
        data_inicio: livro.data_inicio, data_termino: livro.data_termino,
        nota: livro.nota, nota_escrita: livro.nota_escrita ?? null,
        nota_historia_conteudo: livro.nota_historia_conteudo ?? null,
        nota_impacto_pessoal: livro.nota_impacto_pessoal ?? null,
        avaliacao: livro.avaliacao, paginas_lidas: livro.paginas_lidas || 0
      }, 'livro_id', livro.id);
      try {
        if (leitura.data_inicio) await _registrarEventoSeNovo(leitura.id, livro.id, 'inicio', leitura.data_inicio);
        if (leitura.status === 'Finalizado' && leitura.data_termino) {
          await _registrarEventoSeNovo(leitura.id, livro.id, 'termino', leitura.data_termino, { nota: leitura.nota });
        }
        if (leitura.status === 'Abandonado') {
          await _registrarEventoSeNovo(leitura.id, livro.id, 'abandono', leitura.data_termino || formatDataLocal(new Date()));
        }
      } catch (e) { console.warn('Eventos iniciais não registrados:', e); }
    }
    return { obra, edicao, exemplar, leitura };
  }
  async function _sincronizarCatalogacao(livroID, book, colecaoAnterior) {
    const { data: livro, error } = await sb.from('livros').select('*').eq('id', livroID).single();
    if (error || !livro) throw new Error(error ? error.message : 'Livro não encontrado');
    const camadas = await _garantirCamadas(livro);
    const cat = (book && book.catalogacao) || null;
    const tem = (k) => !!cat && Object.prototype.hasOwnProperty.call(cat, k);
    const agora = new Date().toISOString();

    const obraPatch = {
      titulo: livro.titulo, subtitulo: livro.subtitulo, autor: livro.autor,
      genero: _normalizarGenero(livro.genero), subgenero: livro.subgenero,
      nacionalidade_autor: livro.nacionalidade_autor, classico: !!livro.classico,
      updated_at: agora
    };
    if (tem('tituloOriginal')) obraPatch.titulo_original = cat.tituloOriginal || null;
    if (tem('anoPrimeiraPublicacao')) obraPatch.ano_primeira_publicacao = Number(cat.anoPrimeiraPublicacao) || null;
    if (tem('idiomaOriginal')) obraPatch.idioma_original = cat.idiomaOriginal || null;
    let r = await sb.from('obras').update(obraPatch).eq('id', camadas.obra.id);
    if (r.error) throw new Error(r.error.message);

    const edicaoPatch = {
      editora: livro.editora, ano: livro.ano, edicao: livro.edicao, isbn: livro.isbn,
      idioma: livro.idioma, numero_paginas: livro.numero_paginas, formato: livro.formato,
      url_capa: livro.url_capa, imagem_capa: livro.imagem_capa, updated_at: agora
    };
    if (tem('tradutor')) edicaoPatch.tradutor = cat.tradutor || null;
    if (tem('ilustrador')) edicaoPatch.ilustrador = cat.ilustrador || null;
    if (tem('organizador')) edicaoPatch.organizador = cat.organizador || null;
    if (tem('coautores')) edicaoPatch.coautores = _parseCoautores(cat.coautores);
    if (tem('paginaInicialReal')) edicaoPatch.pagina_inicial_real = _numOuNull(cat.paginaInicialReal, { inteiro: true });
    if (tem('paginaFinalReal')) edicaoPatch.pagina_final_real = _numOuNull(cat.paginaFinalReal, { inteiro: true });
    if (tem('totalCapitulos')) edicaoPatch.total_capitulos = _numOuNull(cat.totalCapitulos, { inteiro: true });
    if (tem('duracaoAudioMin')) edicaoPatch.duracao_audio_min = _numOuNull(cat.duracaoAudioMin);
    r = await sb.from('edicoes').update(edicaoPatch).eq('id', camadas.edicao.id);
    if (r.error) throw new Error(r.error.message);

    const exemplarPatch = { updated_at: agora };
    // Preço/local só quando vieram no salvamento (o formulário atual não os
    // tem; assim uma edição comum não apaga o que foi registrado no painel).
    if (book && Object.prototype.hasOwnProperty.call(book, 'preco')) {
      exemplarPatch.preco = (book.preco !== '' && book.preco != null) ? Number(book.preco) : null;
    }
    if (book && Object.prototype.hasOwnProperty.call(book, 'localCompra')) {
      exemplarPatch.local_compra = book.localCompra || null;
    }
    if (tem('origem')) exemplarPatch.origem = cat.origem || null;
    if (tem('origemDeQuem')) exemplarPatch.origem_de_quem = cat.origemDeQuem || null;
    if (tem('dataAquisicao')) exemplarPatch.data_aquisicao = cat.dataAquisicao || null;
    if (tem('localizacao')) exemplarPatch.localizacao = cat.localizacao || null;
    if (tem('conservacao')) exemplarPatch.conservacao = cat.conservacao || null;
    r = await sb.from('exemplares').update(exemplarPatch).eq('id', camadas.exemplar.id);
    if (r.error) throw new Error(r.error.message);

    const leituraAntes = camadas.leitura;
    const leituraPatch = {
      status: livro.status, data_inicio: livro.data_inicio, data_termino: livro.data_termino,
      nota: livro.nota, nota_escrita: livro.nota_escrita ?? null,
      nota_historia_conteudo: livro.nota_historia_conteudo ?? null,
      nota_impacto_pessoal: livro.nota_impacto_pessoal ?? null,
      avaliacao: livro.avaliacao, updated_at: agora
    };
    // Páginas de `livros` são acumuladas de todos os ciclos; só o ciclo 1
    // as espelha. Ciclos de releitura têm páginas próprias (ver sessões).
    if ((Number(leituraAntes.ciclo_numero) || 1) <= 1) {
      leituraPatch.paginas_lidas = livro.paginas_lidas || 0;
    }
    if (tem('capituloAtual')) leituraPatch.capitulo_atual = _numOuNull(cat.capituloAtual, { inteiro: true });
    if (tem('percentualAtual')) leituraPatch.percentual_atual = _numOuNull(cat.percentualAtual, { percentual: true });
    if (tem('audioMinutoAtual')) leituraPatch.audio_minuto_atual = _numOuNull(cat.audioMinutoAtual);
    r = await sb.from('leituras').update(leituraPatch).eq('id', leituraAntes.id);
    if (r.error) throw new Error(r.error.message);
    // Mudança de status vinda do formulário também vira evento do ciclo
    // (os botões do painel criam o evento na própria transição).
    if (leituraAntes.status !== livro.status) {
      const tipoEvento = { 'Lendo': leituraAntes.status === 'Pausado' || leituraAntes.status === 'Abandonado' ? 'retomada' : 'inicio',
        'Relendo': 'releitura', 'Pausado': 'pausa', 'Abandonado': 'abandono', 'Finalizado': 'termino' }[livro.status];
      if (tipoEvento) {
        const dataEvento = (tipoEvento === 'termino' || tipoEvento === 'abandono')
          ? (livro.data_termino || formatDataLocal(new Date()))
          : (livro.data_inicio || formatDataLocal(new Date()));
        await _registrarEventoSeNovo(leituraAntes.id, livroID, tipoEvento, dataEvento,
          { nota: tipoEvento === 'termino' ? livro.nota : null });
      }
    }
    // Coleção primária (livros.colecao*) espelhada em colecoes_livros.
    // Falha aqui não derruba a catalogação: o vínculo é refeito na
    // próxima sincronização e a união já considera a primária.
    try {
      await _sincronizarColecaoPrimaria(livro, camadas.obra, colecaoAnterior);
    } catch (e) {
      console.warn('Coleção primária não sincronizada:', e);
    }
    return camadas;
  }
  async function _sincronizarColecaoPrimaria(livro, obra, colecaoAnterior) {
    const nomeNovo = _normalizarNomeColecao(livro.colecao);
    const chaveNova = nomeNovo ? _chaveColecao(nomeNovo) : '';
    const nomeAnterior = colecaoAnterior ? _normalizarNomeColecao(colecaoAnterior.colecao) : '';
    const chaveAnterior = nomeAnterior ? _chaveColecao(nomeAnterior) : '';
    const { data: vinculos, error } = await sb.from('colecoes_livros')
      .select('*').eq('livro_id', livro.id);
    if (error) throw new Error(error.message);
    const porChave = {};
    (vinculos || []).forEach((v) => { porChave[v.nome_chave] = v; });
    const agora = new Date().toISOString();
    if (!nomeNovo) {
      // Primária limpa no formulário: remove o vínculo dela (os demais
      // vínculos do livro ficam).
      const alvo = chaveAnterior ? porChave[chaveAnterior] : null;
      if (alvo) {
        const r = await sb.from('colecoes_livros').delete().eq('id', alvo.id);
        if (r.error) throw new Error(r.error.message);
      }
      return;
    }
    const camposPrimaria = {
      nome: nomeNovo, nome_chave: chaveNova,
      numero: livro.colecao_numero != null ? Number(livro.colecao_numero) || null : null,
      total: livro.colecao_total != null ? Number(livro.colecao_total) || null : null,
      obra_id: obra.id, updated_at: agora
    };
    const existenteNovo = porChave[chaveNova];
    const existenteAnterior = chaveAnterior && chaveAnterior !== chaveNova
      ? porChave[chaveAnterior] : null;
    if (existenteNovo) {
      // Atualiza número/total da primária preservando ordens/papel/etc.
      const r = await sb.from('colecoes_livros').update(camposPrimaria).eq('id', existenteNovo.id);
      if (r.error) throw new Error(r.error.message);
      if (existenteAnterior) {
        const r2 = await sb.from('colecoes_livros').delete().eq('id', existenteAnterior.id);
        if (r2.error) throw new Error(r2.error.message);
      }
    } else if (existenteAnterior) {
      // Renomeou a primária: o vínculo acompanha (preserva ordens etc.).
      const r = await sb.from('colecoes_livros').update(camposPrimaria).eq('id', existenteAnterior.id);
      if (r.error) throw new Error(r.error.message);
    } else {
      const r = await sb.from('colecoes_livros').insert({
        livro_id: livro.id, papel: 'principal', ...camposPrimaria
      });
      if (r.error) throw new Error(r.error.message);
    }
  }
  async function _obraDoLivro(livroID) {
    const { data: livro, error } = await sb.from('livros').select('*').eq('id', livroID).single();
    if (error || !livro) throw new Error(error ? error.message : 'Livro não encontrado');
    const camadas = await _garantirCamadas(livro);
    return { livro, ...camadas };
  }
  async function _registrarEventoSeNovo(leituraID, livroID, tipo, data, extras = {}) {
    // Pausa/retomada podem se repetir no mesmo dia: sempre registram.
    if (tipo === 'pausa' || tipo === 'retomada') extras = { ...extras, sempre: true };
    const { data: existentes } = extras.sempre ? { data: [] } : await sb.from('eventos_leitura')
      .select('id').eq('leitura_id', leituraID).eq('tipo', tipo)
      .eq('data', data || formatDataLocal(new Date()));
    if (existentes && existentes.length) return existentes[0];
    const { data: evento, error } = await sb.from('eventos_leitura').insert({
      leitura_id: leituraID, livro_id: livroID, tipo,
      data: data || formatDataLocal(new Date()),
      motivo: extras.motivo || null,
      nota: (extras.nota !== '' && extras.nota != null) ? Number(extras.nota) : null,
      observacao: extras.observacao || null
    }).select('*').single();
    if (error) throw new Error(error.message);
    return evento;
  }
  async function catalogacaoDoLivro(livroID) {
    const { livro, obra } = await _obraDoLivro(livroID);
    await _sincronizarCatalogacao(livroID, {});
    const [edicoesR, leiturasR, emprestimosR, conteudosR, eventosR, sessaoR] = await Promise.all([
      sb.from('edicoes').select('*').eq('obra_id', obra.id).order('created_at'),
      sb.from('leituras').select('*').eq('obra_id', obra.id).order('ciclo_numero'),
      sb.from('emprestimos').select('*').eq('livro_id', livroID).neq('status', 'Devolvido'),
      sb.from('conteudos').select('*').eq('obra_id', obra.id),
      sb.from('eventos_leitura').select('*').eq('livro_id', livroID),
      sb.from('sessoes').select('*').eq('livro_id', livroID)
        .order('data', { ascending: false }).order('hora_inicio', { ascending: false }).limit(1)
    ]);
    if (edicoesR.error) throw new Error(edicoesR.error.message);
    if (leiturasR.error) throw new Error(leiturasR.error.message);
    if (conteudosR.error) throw new Error(conteudosR.error.message);
    if (eventosR.error) throw new Error(eventosR.error.message);
    // Conteúdos: ordem/página, sem número no fim. Eventos: cronológicos.
    const conteudos = (conteudosR.data || []).slice().sort((a, b) => {
      const oa = a.ordem != null ? Number(a.ordem) : Infinity;
      const ob = b.ordem != null ? Number(b.ordem) : Infinity;
      if (oa !== ob) return oa - ob;
      const pa = a.pagina_inicial != null ? Number(a.pagina_inicial) : Infinity;
      const pb = b.pagina_inicial != null ? Number(b.pagina_inicial) : Infinity;
      if (pa !== pb) return pa - pb;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
    const eventos = (eventosR.data || []).slice().sort((a, b) =>
      String(a.data || '9999').localeCompare(String(b.data || '9999'))
      || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    const edicoes = edicoesR.data || [];
    let exemplares = [];
    if (edicoes.length) {
      const exR = await sb.from('exemplares').select('*')
        .in('edicao_id', edicoes.map(e => e.id)).order('created_at');
      if (exR.error) throw new Error(exR.error.message);
      exemplares = exR.data || [];
    }
    // Etapa 3: coleções/séries (união primária + vínculos), relações
    // com outras obras (saída e entrada) e listas p/ os formulários.
    const [vinculosR, relSaidaR, relEntradaR, obrasR, todasColecoesR] = await Promise.all([
      sb.from('colecoes_livros').select('*').eq('livro_id', livroID),
      sb.from('relacoes_obras').select('*').eq('obra_origem_id', obra.id),
      sb.from('relacoes_obras').select('*').eq('obra_destino_id', obra.id),
      sb.from('obras').select('id,titulo,autor,livro_origem_id'),
      sb.from('colecoes_livros').select('nome,nome_chave')
    ]);
    const vinculos = vinculosR.error ? [] : (vinculosR.data || []);
    const chavePrimaria = _chaveColecao(livro.colecao || '');
    const colecoes = vinculos.map((v) => ({ ...v, primaria: !!chavePrimaria && v.nome_chave === chavePrimaria }))
      .sort((a, b) => (b.primaria - a.primaria) || a.nome.localeCompare(b.nome));
    if (chavePrimaria && !colecoes.some((c) => c.primaria)) {
      // Primária ainda sem vínculo (sincronização pendente): mostra a
      // partir de livros.colecao* para não sumir do painel.
      colecoes.unshift({
        id: null, livro_id: livroID, obra_id: obra.id,
        nome: _normalizarNomeColecao(livro.colecao), nome_chave: chavePrimaria,
        numero: livro.colecao_numero, total: livro.colecao_total,
        ordem_publicacao: null, ordem_leitura: null, papel: 'principal',
        serie_pai: null, observacao: null, primaria: true
      });
    }
    const obrasPorId = {};
    (obrasR.error ? [] : (obrasR.data || [])).forEach((o) => { obrasPorId[o.id] = o; });
    const montarRelacao = (r, direcao) => {
      const outraObraID = direcao === 'saida' ? r.obra_destino_id : r.obra_origem_id;
      const outra = obrasPorId[outraObraID] || {};
      return {
        ...r, direcao,
        outraObraID,
        outroLivroID: (direcao === 'saida' ? r.livro_destino_id : r.livro_origem_id)
          || outra.livro_origem_id || null,
        outroTitulo: outra.titulo || 'Obra sem título',
        outroAutor: outra.autor || ''
      };
    };
    const relacoes = [
      ...(relSaidaR.error ? [] : (relSaidaR.data || [])).map((r) => montarRelacao(r, 'saida')),
      ...(relEntradaR.error ? [] : (relEntradaR.data || [])).map((r) => montarRelacao(r, 'entrada'))
    ];
    const outrasObras = (obrasR.error ? [] : (obrasR.data || []))
      .filter((o) => o.id !== obra.id && o.livro_origem_id)
      .map((o) => ({ obraID: o.id, livroID: o.livro_origem_id, titulo: o.titulo || '', autor: o.autor || '' }))
      .sort((a, b) => a.titulo.localeCompare(b.titulo));
    const sugeridasMapa = {};
    (todasColecoesR.error ? [] : (todasColecoesR.data || [])).forEach((c) => {
      if (c.nome && !sugeridasMapa[c.nome_chave]) sugeridasMapa[c.nome_chave] = c.nome;
    });
    const { data: livrosColecao } = await sb.from('livros').select('colecao');
    (livrosColecao || []).forEach((l) => {
      const nome = _normalizarNomeColecao(l.colecao);
      if (nome && !sugeridasMapa[_chaveColecao(nome)]) sugeridasMapa[_chaveColecao(nome)] = nome;
    });
    return {
      obra, edicoes, exemplares, leituras: leiturasR.data || [],
      conteudos, eventos,
      ultimaSessao: (sessaoR.data && sessaoR.data[0]) || null,
      emprestimosAtivos: emprestimosR.data || [],
      colecoes, relacoes, outrasObras,
      colecoesSugeridas: Object.values(sugeridasMapa).sort((a, b) => a.localeCompare(b))
    };
  }

  // ========== COLEÇÕES/SÉRIES MÚLTIPLAS + RELAÇÕES (Etapa 3) ==========
  const PAPEIS_COLECAO = ['principal', 'prequela', 'sequela', 'spin-off', 'subsérie', 'companheiro', 'outro'];
  const TIPOS_RELACAO = ['sequela', 'prequela', 'adaptação', 'comentário', 'mesmo universo',
    'li por causa deste', 'inspirado em', 'resposta a', 'outro'];
  // Grafia canônica: se já existe coleção com a mesma chave (caixa/
  // acentos diferentes), usa a grafia já cadastrada.
  async function _nomeCanonicoColecao(nome) {
    const normalizado = _normalizarNomeColecao(nome);
    const chave = _chaveColecao(normalizado);
    const { data } = await sb.from('colecoes_livros').select('nome').eq('nome_chave', chave).limit(1);
    if (data && data.length) return data[0].nome;
    const { data: livrosCom } = await sb.from('livros').select('colecao');
    const existente = (livrosCom || []).map((l) => _normalizarNomeColecao(l.colecao))
      .find((n) => n && _chaveColecao(n) === chave);
    return existente || normalizado;
  }
  function _patchColecaoLivro(c) {
    const papel = PAPEIS_COLECAO.includes(c.papel) ? c.papel : 'principal';
    return {
      numero: _numOuNull(c.numero, { inteiro: true }),
      total: _numOuNull(c.total, { inteiro: true }),
      ordem_publicacao: _numOuNull(c.ordemPublicacao),
      ordem_leitura: _numOuNull(c.ordemLeitura),
      papel,
      serie_pai: _normalizarNomeColecao(c.seriePai) || null,
      observacao: (c.observacao || '').toString().trim() || null
    };
  }
  async function adicionarColecaoLivro(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const c = dados.colecao || {};
    if (!_normalizarNomeColecao(c.nome)) throw new Error('Informe o nome da coleção/série');
    const nome = await _nomeCanonicoColecao(c.nome);
    const chave = _chaveColecao(nome);
    const { data: existente } = await sb.from('colecoes_livros').select('id')
      .eq('livro_id', dados.livroID).eq('nome_chave', chave).maybeSingle();
    if (existente) throw new Error('Este livro já está em "' + nome + '" — edite o vínculo existente.');
    const { data, error } = await sb.from('colecoes_livros').insert({
      livro_id: dados.livroID, obra_id: obra.id, nome, nome_chave: chave,
      ..._patchColecaoLivro(c)
    }).select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', colecao: data };
  }
  async function atualizarColecaoLivro(dados) {
    const { livro } = await _obraDoLivro(dados.livroID);
    const { data: existente } = await sb.from('colecoes_livros').select('*')
      .eq('id', dados.id).maybeSingle();
    if (!existente || existente.livro_id !== dados.livroID) {
      throw new Error('Vínculo de coleção não pertence a este livro');
    }
    const c = dados.colecao || {};
    if (!_normalizarNomeColecao(c.nome)) throw new Error('Informe o nome da coleção/série');
    const nome = await _nomeCanonicoColecao(c.nome);
    const chave = _chaveColecao(nome);
    if (chave !== existente.nome_chave) {
      const { data: duplicado } = await sb.from('colecoes_livros').select('id')
        .eq('livro_id', dados.livroID).eq('nome_chave', chave).maybeSingle();
      if (duplicado) throw new Error('Este livro já está em "' + nome + '".');
    }
    const patch = { nome, nome_chave: chave, ..._patchColecaoLivro(c), updated_at: new Date().toISOString() };
    const { data, error } = await sb.from('colecoes_livros').update(patch)
      .eq('id', dados.id).select('*').single();
    if (error) throw new Error(error.message);
    // Se era a coleção primária, a ficha (livros.colecao*) acompanha.
    if (_chaveColecao(livro.colecao || '') === existente.nome_chave) {
      const r = await sb.from('livros').update({
        colecao: nome, colecao_numero: patch.numero, colecao_total: patch.total,
        ultima_atualizacao: new Date().toISOString()
      }).eq('id', dados.livroID);
      if (r.error) throw new Error(r.error.message);
    }
    return { status: 'ok', colecao: data };
  }
  async function excluirColecaoLivro(dados) {
    const { livro } = await _obraDoLivro(dados.livroID);
    const { data: existente } = await sb.from('colecoes_livros').select('*')
      .eq('id', dados.id).maybeSingle();
    if (!existente || existente.livro_id !== dados.livroID) {
      throw new Error('Vínculo de coleção não pertence a este livro');
    }
    const { error } = await sb.from('colecoes_livros').delete().eq('id', dados.id);
    if (error) throw new Error(error.message);
    if (_chaveColecao(livro.colecao || '') === existente.nome_chave) {
      const r = await sb.from('livros').update({
        colecao: null, colecao_numero: null, colecao_total: null,
        ultima_atualizacao: new Date().toISOString()
      }).eq('id', dados.livroID);
      if (r.error) throw new Error(r.error.message);
    }
    return { status: 'ok' };
  }
  async function adicionarRelacaoObra(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const rel = dados.relacao || {};
    if (!TIPOS_RELACAO.includes(rel.tipo)) throw new Error('Tipo de relação desconhecido');
    if (!rel.livroDestinoID) throw new Error('Escolha a outra obra');
    if (rel.livroDestinoID === dados.livroID) throw new Error('Uma obra não pode se relacionar consigo mesma');
    // _obraDoLivro do destino só enxerga obras do próprio acervo (RLS).
    const destino = await _obraDoLivro(rel.livroDestinoID);
    if (destino.obra.id === obra.id) throw new Error('Uma obra não pode se relacionar consigo mesma');
    const { data: existente } = await sb.from('relacoes_obras').select('id')
      .eq('obra_origem_id', obra.id).eq('obra_destino_id', destino.obra.id)
      .eq('tipo', rel.tipo).maybeSingle();
    if (existente) throw new Error('Esta relação já existe.');
    const { data, error } = await sb.from('relacoes_obras').insert({
      obra_origem_id: obra.id, obra_destino_id: destino.obra.id,
      livro_origem_id: dados.livroID, livro_destino_id: rel.livroDestinoID,
      tipo: rel.tipo,
      observacao: (rel.observacao || '').toString().trim() || null
    }).select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', relacao: data };
  }
  async function excluirRelacaoObra(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const { data: existente } = await sb.from('relacoes_obras').select('*')
      .eq('id', dados.id).maybeSingle();
    if (!existente || (existente.obra_origem_id !== obra.id && existente.obra_destino_id !== obra.id)) {
      throw new Error('Relação não pertence a esta obra');
    }
    const { error } = await sb.from('relacoes_obras').delete().eq('id', dados.id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }
  async function adicionarEdicao(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const e = dados.edicao || {};
    const { data, error } = await sb.from('edicoes').insert({
      obra_id: obra.id, livro_id: null, editora: e.editora || null, ano: e.ano || null,
      edicao: e.edicao || null, isbn: e.isbn || null, idioma: e.idioma || null,
      tradutor: e.tradutor || null, ilustrador: e.ilustrador || null,
      organizador: e.organizador || null, coautores: _parseCoautores(e.coautores),
      numero_paginas: Number(e.numeroPaginas) || null, formato: e.formato || null,
      pagina_inicial_real: _numOuNull(e.paginaInicialReal, { inteiro: true }),
      pagina_final_real: _numOuNull(e.paginaFinalReal, { inteiro: true }),
      total_capitulos: _numOuNull(e.totalCapitulos, { inteiro: true }),
      duracao_audio_min: _numOuNull(e.duracaoAudioMin),
      url_capa: e.urlCapa || null
    }).select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', edicao: data };
  }
  function _patchExemplar(x) {
    const patch = {};
    const tem = (k) => Object.prototype.hasOwnProperty.call(x || {}, k);
    if (tem('origem')) patch.origem = x.origem || null;
    if (tem('origemDeQuem')) patch.origem_de_quem = x.origemDeQuem || null;
    if (tem('dataAquisicao')) patch.data_aquisicao = x.dataAquisicao || null;
    if (tem('localizacao')) patch.localizacao = x.localizacao || null;
    if (tem('conservacao')) patch.conservacao = x.conservacao || null;
    if (tem('preco')) patch.preco = (x.preco !== '' && x.preco != null) ? Number(x.preco) : null;
    if (tem('localCompra')) patch.local_compra = x.localCompra || null;
    if (tem('observacoes')) patch.observacoes = x.observacoes || null;
    return patch;
  }
  async function adicionarExemplar(dados) {
    const { obra, edicao } = await _obraDoLivro(dados.livroID);
    const x = dados.exemplar || {};
    let edicaoID = edicao.id;
    if (x.edicaoID && x.edicaoID !== edicao.id) {
      const { data: outra } = await sb.from('edicoes').select('id,obra_id').eq('id', x.edicaoID).maybeSingle();
      if (!outra || outra.obra_id !== obra.id) throw new Error('Edição não pertence a esta obra');
      edicaoID = outra.id;
    }
    const { data, error } = await sb.from('exemplares')
      .insert({ edicao_id: edicaoID, livro_id: null, ..._patchExemplar(x) })
      .select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', exemplar: data };
  }
  async function atualizarExemplar(dados) {
    const patch = { ..._patchExemplar(dados.exemplar || {}), updated_at: new Date().toISOString() };
    const { data, error } = await sb.from('exemplares').update(patch).eq('id', dados.id).select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', exemplar: data };
  }
  async function adicionarLeitura(dados) {
    const { obra, edicao, exemplar } = await _obraDoLivro(dados.livroID);
    const l = dados.leitura || {};
    const { data: existentes } = await sb.from('leituras').select('ciclo_numero').eq('obra_id', obra.id);
    const ciclo = Math.max(0, ...(existentes || []).map(r => Number(r.ciclo_numero) || 0)) + 1;
    const novaLeitura = {
      obra_id: obra.id, edicao_id: l.edicaoID || edicao.id,
      exemplar_id: l.exemplarID || exemplar.id, livro_id: null, ciclo_numero: ciclo,
      status: l.status || 'Quero ler', data_inicio: l.dataInicio || null,
      data_termino: l.dataTermino || null,
      nota: _numNotaGeral(l.nota),
      avaliacao: l.avaliacao || null, paginas_lidas: Number(l.paginasLidas) || 0
    };
    _aplicarCriterios(l, novaLeitura);
    const { data, error } = await sb.from('leituras').insert(novaLeitura).select('*').single();
    if (error) throw new Error(error.message);
    try {
      if (data.data_inicio) await _registrarEventoSeNovo(data.id, dados.livroID, 'inicio', data.data_inicio);
      if (data.status === 'Finalizado' && data.data_termino) {
        await _registrarEventoSeNovo(data.id, dados.livroID, 'termino', data.data_termino, { nota: data.nota });
      }
      if (data.status === 'Abandonado') {
        await _registrarEventoSeNovo(data.id, dados.livroID, 'abandono', data.data_termino || formatDataLocal(new Date()));
      }
    } catch (e) { console.warn('Eventos do ciclo manual não registrados:', e); }
    return { status: 'ok', leitura: data };
  }

  async function atualizarEdicao(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const { data: existente } = await sb.from('edicoes').select('*').eq('id', dados.id).maybeSingle();
    if (!existente || existente.obra_id !== obra.id) throw new Error('Edição não pertence a esta obra');
    const e = dados.edicao || {};
    const patch = { updated_at: new Date().toISOString() };
    const tem = (k) => Object.prototype.hasOwnProperty.call(e, k);
    if (tem('editora')) patch.editora = e.editora || null;
    if (tem('ano')) patch.ano = e.ano || null;
    if (tem('edicao')) patch.edicao = e.edicao || null;
    if (tem('isbn')) patch.isbn = e.isbn || null;
    if (tem('idioma')) patch.idioma = e.idioma || null;
    if (tem('tradutor')) patch.tradutor = e.tradutor || null;
    if (tem('ilustrador')) patch.ilustrador = e.ilustrador || null;
    if (tem('organizador')) patch.organizador = e.organizador || null;
    if (tem('coautores')) patch.coautores = _parseCoautores(e.coautores);
    if (tem('numeroPaginas')) patch.numero_paginas = Number(e.numeroPaginas) || null;
    if (tem('formato')) patch.formato = e.formato || null;
    if (tem('paginaInicialReal')) patch.pagina_inicial_real = _numOuNull(e.paginaInicialReal, { inteiro: true });
    if (tem('paginaFinalReal')) patch.pagina_final_real = _numOuNull(e.paginaFinalReal, { inteiro: true });
    if (tem('totalCapitulos')) patch.total_capitulos = _numOuNull(e.totalCapitulos, { inteiro: true });
    if (tem('duracaoAudioMin')) patch.duracao_audio_min = _numOuNull(e.duracaoAudioMin);
    if (patch.pagina_inicial_real != null && patch.pagina_final_real != null
        && patch.pagina_final_real < patch.pagina_inicial_real) {
      throw new Error('Página final do miolo menor que a inicial');
    }
    const { data, error } = await sb.from('edicoes').update(patch).eq('id', dados.id).select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', edicao: data };
  }
  async function atualizarProgressoLeitura(dados) {
    const { obra, leitura } = await _obraDoLivro(dados.livroID);
    let alvo = leitura;
    if (dados.leituraID && dados.leituraID !== leitura.id) {
      const { data: outra } = await sb.from('leituras').select('*').eq('id', dados.leituraID).maybeSingle();
      if (!outra || outra.obra_id !== obra.id) throw new Error('Leitura não pertence a esta obra');
      alvo = outra;
    }
    const pr = dados.progresso || {};
    const patch = { updated_at: new Date().toISOString() };
    const tem = (k) => Object.prototype.hasOwnProperty.call(pr, k);
    if (tem('capituloAtual')) patch.capitulo_atual = _numOuNull(pr.capituloAtual, { inteiro: true });
    if (tem('percentualAtual')) patch.percentual_atual = _numOuNull(pr.percentualAtual, { percentual: true });
    if (tem('audioMinutoAtual')) patch.audio_minuto_atual = _numOuNull(pr.audioMinutoAtual);
    if (tem('paginasLidas')) patch.paginas_lidas = Number(pr.paginasLidas) || 0;
    if (tem('nota')) patch.nota = _numNotaGeral(pr.nota);
    _aplicarCriterios(pr, patch);
    const { data, error } = await sb.from('leituras').update(patch).eq('id', alvo.id).select('*').single();
    if (error) throw new Error(error.message);
    // Nota/critérios do ciclo atual também são os da ficha.
    const mexeuAvaliacao = tem('nota') || _CRITERIOS_AVALIACAO.some((c) => tem(c.campo));
    if (mexeuAvaliacao && alvo.id === leitura.id) {
      const livroPatch = { ultima_atualizacao: new Date().toISOString() };
      if (tem('nota')) livroPatch.nota = patch.nota;
      _CRITERIOS_AVALIACAO.forEach((c) => {
        if (Object.prototype.hasOwnProperty.call(patch, c.coluna)) livroPatch[c.coluna] = patch[c.coluna];
      });
      await sb.from('livros').update(livroPatch).eq('id', dados.livroID);
    }
    return { status: 'ok', leitura: data };
  }

  // ========== CICLOS: TRANSIÇÕES E EVENTOS (Etapa 2, ideia 3) ==========
  // O ciclo ATUAL é a leitura com livro_id preenchido; `livros` espelha o
  // status/datas/nota dele. Recomeçar cria o ciclo seguinte, move o
  // ponteiro livro_id para ele e preserva o ciclo anterior intacto
  // (status, datas e nota), que segue contando nas estatísticas.
  async function transicaoLeitura(dados) {
    const livroID = dados.livroID;
    const { livro, obra, edicao, exemplar, leitura: atual } = await _obraDoLivro(livroID);
    const data = dados.data || formatDataLocal(new Date());
    const agora = new Date().toISOString();
    const tipo = dados.tipo;
    const statusAtual = atual.status || livro.status || 'Quero ler';
    const jaConcluiuAntes = async () => {
      const { data: ciclos } = await sb.from('leituras').select('status').eq('obra_id', obra.id);
      return (ciclos || []).some((c) => c.status === 'Finalizado');
    };

    if (tipo === 'recomecar') {
      if (statusAtual !== 'Finalizado' && statusAtual !== 'Abandonado') {
        throw new Error('Só dá para recomeçar um ciclo finalizado ou abandonado (status atual: ' + statusAtual + ')');
      }
      const { data: existentes } = await sb.from('leituras').select('ciclo_numero').eq('obra_id', obra.id);
      const ciclo = Math.max(0, ...(existentes || []).map(r => Number(r.ciclo_numero) || 0)) + 1;
      const novoStatus = (await jaConcluiuAntes()) ? 'Relendo' : 'Lendo';
      const { data: nova, error: eNova } = await sb.from('leituras').insert({
        obra_id: obra.id, edicao_id: atual.edicao_id || edicao.id,
        exemplar_id: atual.exemplar_id || exemplar.id, livro_id: null,
        ciclo_numero: ciclo, status: novoStatus, data_inicio: data,
        data_termino: null, nota: null, nota_escrita: null, nota_historia_conteudo: null,
        nota_impacto_pessoal: null, avaliacao: null, paginas_lidas: 0
      }).select('*').single();
      if (eNova) throw new Error(eNova.message);
      // Move o ponteiro do ciclo atual (livro_id único) para o novo ciclo.
      let r = await sb.from('leituras').update({ livro_id: null, updated_at: agora }).eq('id', atual.id);
      if (r.error) throw new Error(r.error.message);
      r = await sb.from('leituras').update({ livro_id: livroID, updated_at: agora }).eq('id', nova.id);
      if (r.error) throw new Error(r.error.message);
      // A ficha passa a espelhar o novo ciclo: nota nova em branco, sem
      // término; páginas acumuladas de todos os ciclos são preservadas.
      r = await sb.from('livros').update({
        status: novoStatus, data_inicio: data, data_termino: null,
        nota: null, nota_escrita: null, nota_historia_conteudo: null,
        nota_impacto_pessoal: null, avaliacao: '', ultima_atualizacao: agora
      }).eq('id', livroID);
      if (r.error) throw new Error(r.error.message);
      const evento = await _registrarEventoSeNovo(nova.id, livroID, 'releitura', data,
        { motivo: dados.motivo, observacao: dados.observacao });
      return { status: 'ok', leitura: { ...nova, livro_id: livroID }, evento, livroStatus: novoStatus };
    }

    const regras = {
      iniciar:   { de: ['Quero ler'], evento: 'inicio' },
      pausar:    { de: ['Lendo', 'Relendo'], evento: 'pausa' },
      retomar:   { de: ['Pausado', 'Abandonado'], evento: 'retomada' },
      abandonar: { de: ['Quero ler', 'Lendo', 'Relendo', 'Pausado'], evento: 'abandono' },
      concluir:  { de: ['Quero ler', 'Lendo', 'Relendo', 'Pausado', 'Abandonado'], evento: 'termino' }
    };
    const regra = regras[tipo];
    if (!regra) throw new Error('Transição desconhecida: ' + tipo);
    if (!regra.de.includes(statusAtual)) {
      throw new Error('Não dá para ' + tipo + ' com status ' + statusAtual);
    }
    if (tipo === 'abandonar' && !(dados.motivo || '').toString().trim()) {
      throw new Error('Informe o motivo do abandono');
    }
    let novoStatus;
    if (tipo === 'iniciar' || tipo === 'retomar') {
      novoStatus = ((Number(atual.ciclo_numero) || 1) > 1 && await jaConcluiuAntes()) ? 'Relendo' : 'Lendo';
    } else if (tipo === 'pausar') novoStatus = 'Pausado';
    else if (tipo === 'abandonar') novoStatus = 'Abandonado';
    else novoStatus = 'Finalizado';

    const leituraPatch = { status: novoStatus, updated_at: agora };
    const livroPatch = { status: novoStatus, ultima_atualizacao: agora };
    if (tipo === 'iniciar') {
      leituraPatch.data_inicio = data; livroPatch.data_inicio = data;
    }
    if (tipo === 'retomar') {
      if (!atual.data_inicio) { leituraPatch.data_inicio = data; livroPatch.data_inicio = data; }
      leituraPatch.data_termino = null; livroPatch.data_termino = null;
    }
    if (tipo === 'concluir' || tipo === 'abandonar') {
      leituraPatch.data_termino = data; livroPatch.data_termino = data;
    }
    const notaInformada = dados.nota !== '' && dados.nota != null;
    if (tipo === 'concluir' && notaInformada) {
      leituraPatch.nota = _numNotaGeral(dados.nota); livroPatch.nota = leituraPatch.nota;
    }
    if (tipo === 'concluir' && dados.criterios) {
      _aplicarCriterios(dados.criterios, leituraPatch);
      _aplicarCriterios(dados.criterios, livroPatch);
    }
    let r = await sb.from('leituras').update(leituraPatch).eq('id', atual.id);
    if (r.error) throw new Error(r.error.message);
    r = await sb.from('livros').update(livroPatch).eq('id', livroID);
    if (r.error) throw new Error(r.error.message);
    const evento = await _registrarEventoSeNovo(atual.id, livroID, regra.evento, data, {
      motivo: dados.motivo, observacao: dados.observacao,
      nota: tipo === 'concluir' ? (notaInformada ? _numNotaGeral(dados.nota) : atual.nota) : dados.nota
    });
    return { status: 'ok', leitura: { ...atual, ...leituraPatch }, evento, livroStatus: novoStatus };
  }
  // Evento manual no histórico (pode ser retroativo): registra na linha do
  // tempo e completa datas/nota que estiverem faltando, mas NÃO muda o
  // status atual — para mudar de estado, use transicaoLeitura (botões).
  async function registrarEventoLeitura(dados) {
    const { obra, leitura: atual } = await _obraDoLivro(dados.livroID);
    let alvo = atual;
    if (dados.leituraID && dados.leituraID !== atual.id) {
      const { data: outra } = await sb.from('leituras').select('*').eq('id', dados.leituraID).maybeSingle();
      if (!outra || outra.obra_id !== obra.id) throw new Error('Leitura não pertence a esta obra');
      alvo = outra;
    }
    const tipos = ['inicio', 'pausa', 'retomada', 'abandono', 'termino', 'releitura'];
    if (!tipos.includes(dados.tipoEvento)) throw new Error('Tipo de evento desconhecido');
    const data = dados.data || formatDataLocal(new Date());
    const { data: evento, error } = await sb.from('eventos_leitura').insert({
      leitura_id: alvo.id, livro_id: dados.livroID, tipo: dados.tipoEvento, data,
      motivo: dados.motivo || null,
      nota: (dados.nota !== '' && dados.nota != null) ? Number(dados.nota) : null,
      observacao: dados.observacao || null
    }).select('*').single();
    if (error) throw new Error(error.message);
    const patch = {};
    if ((dados.tipoEvento === 'inicio' || dados.tipoEvento === 'releitura') && !alvo.data_inicio) patch.data_inicio = data;
    if ((dados.tipoEvento === 'termino' || dados.tipoEvento === 'abandono') && !alvo.data_termino) patch.data_termino = data;
    if (dados.tipoEvento === 'termino' && alvo.nota == null && dados.nota !== '' && dados.nota != null) patch.nota = _numNotaGeral(dados.nota);
    if (dados.tipoEvento === 'termino' && dados.criterios) {
      const criteriosEvento = {};
      _aplicarCriterios(dados.criterios, criteriosEvento);
      _CRITERIOS_AVALIACAO.forEach((c) => {
        if (alvo[c.coluna] == null && criteriosEvento[c.coluna] != null) patch[c.coluna] = criteriosEvento[c.coluna];
      });
    }
    if (Object.keys(patch).length) {
      patch.updated_at = new Date().toISOString();
      await sb.from('leituras').update(patch).eq('id', alvo.id);
      if (alvo.id === atual.id) {
        const livroPatch = { ultima_atualizacao: patch.updated_at };
        if (patch.data_inicio) livroPatch.data_inicio = patch.data_inicio;
        if (patch.data_termino) livroPatch.data_termino = patch.data_termino;
        if (patch.nota != null) livroPatch.nota = patch.nota;
        _CRITERIOS_AVALIACAO.forEach((c) => {
          if (patch[c.coluna] != null) livroPatch[c.coluna] = patch[c.coluna];
        });
        await sb.from('livros').update(livroPatch).eq('id', dados.livroID);
      }
    }
    return { status: 'ok', evento };
  }
  async function excluirEventoLeitura(dados) {
    const { error } = await sb.from('eventos_leitura').delete().eq('id', dados.id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  // ========== CONTEÚDOS: COLETÂNEAS / OBRAS COMPLETAS (ideia 2) ==========
  // Marcar conteúdo como lido NÃO altera status nem páginas do livro:
  // leitura parcial registrada com honestidade, à parte do ciclo.
  function _patchConteudo(c) {
    const patch = {};
    const tem = (k) => Object.prototype.hasOwnProperty.call(c || {}, k);
    if (tem('titulo')) patch.titulo = (c.titulo || '').toString().trim();
    if (tem('autor')) patch.autor = c.autor || null;
    if (tem('ordem')) patch.ordem = _numOuNull(c.ordem, { inteiro: true });
    if (tem('paginaInicial')) patch.pagina_inicial = _numOuNull(c.paginaInicial, { inteiro: true });
    if (tem('paginaFinal')) patch.pagina_final = _numOuNull(c.paginaFinal, { inteiro: true });
    if (tem('lido')) patch.lido = !!c.lido;
    if (tem('dataLeitura')) patch.data_leitura = c.dataLeitura || null;
    if (tem('nota')) patch.nota = _numNotaGeral(c.nota);
    if (tem('observacao')) patch.observacao = c.observacao || null;
    return patch;
  }
  async function adicionarConteudo(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const patch = _patchConteudo(dados.conteudo || {});
    if (!patch.titulo) throw new Error('Informe o título do conteúdo');
    if (patch.lido && !patch.data_leitura) patch.data_leitura = formatDataLocal(new Date());
    const { data, error } = await sb.from('conteudos')
      .insert({ obra_id: obra.id, livro_id: dados.livroID, ...patch })
      .select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', conteudo: data };
  }
  async function atualizarConteudo(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const { data: existente } = await sb.from('conteudos').select('*').eq('id', dados.id).maybeSingle();
    if (!existente || existente.obra_id !== obra.id) throw new Error('Conteúdo não pertence a esta obra');
    const patch = { ..._patchConteudo(dados.conteudo || {}), updated_at: new Date().toISOString() };
    if (patch.titulo !== undefined && !patch.titulo) throw new Error('Informe o título do conteúdo');
    if (patch.lido === true && !existente.data_leitura && !patch.data_leitura) {
      patch.data_leitura = formatDataLocal(new Date());
    }
    const { data, error } = await sb.from('conteudos').update(patch).eq('id', dados.id).select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', conteudo: data };
  }
  async function excluirConteudo(dados) {
    const { obra } = await _obraDoLivro(dados.livroID);
    const { data: existente } = await sb.from('conteudos').select('id,obra_id').eq('id', dados.id).maybeSingle();
    if (!existente || existente.obra_id !== obra.id) throw new Error('Conteúdo não pertence a esta obra');
    const { error } = await sb.from('conteudos').delete().eq('id', dados.id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  // ========== SESSÕES ==========
  async function _paginaJaContabilizada(livroID, pagina, idSessaoAtual) {
    if (!pagina || pagina <= 0) return false;
    const { data, error } = await sb.from('sessoes').select('id').eq('livro_id', livroID).eq('pagina_final', pagina);
    if (error) throw new Error(error.message);
    return (data || []).some((r) => r.id !== idSessaoAtual);
  }
  function _calcularTempoMinutos(sessao, horaInicio, horaFim) {
    let tempoMinutos = Number(sessao.tempoMinutos) || 0;
    if (tempoMinutos <= 0 && horaInicio && horaFim) {
      const hi = horaInicio.split(':').map(Number);
      const hf = horaFim.split(':').map(Number);
      if (hi.length >= 2 && hf.length >= 2 && !isNaN(hi[0]) && !isNaN(hi[1]) && !isNaN(hf[0]) && !isNaN(hf[1])) {
        tempoMinutos = (hf[0] * 60 + hf[1]) - (hi[0] * 60 + hi[1]);
        if (tempoMinutos < 0) tempoMinutos += 24 * 60;
      }
    }
    return tempoMinutos;
  }
  // Campos opcionais do progresso fiel da sessão (capítulo/percentual/
  // minuto do audiobook). Não entram no cálculo de páginas/tempo.
  function _camposFieisSessao(sessao, existente) {
    const tem = (k) => Object.prototype.hasOwnProperty.call(sessao || {}, k);
    const valor = (chaveNova, chaveBanco, opcoes) => tem(chaveNova)
      ? _numOuNull(sessao[chaveNova], opcoes)
      : (existente ? (existente[chaveBanco] ?? null) : null);
    return {
      capitulo_inicial: valor('capituloInicial', 'capitulo_inicial', { inteiro: true }),
      capitulo_final: valor('capituloFinal', 'capitulo_final', { inteiro: true }),
      percentual_inicial: valor('percentualInicial', 'percentual_inicial', { percentual: true }),
      percentual_final: valor('percentualFinal', 'percentual_final', { percentual: true }),
      audio_minuto_inicial: valor('audioMinutoInicial', 'audio_minuto_inicial', {}),
      audio_minuto_final: valor('audioMinutoFinal', 'audio_minuto_final', {})
    };
  }
  async function adicionarSessao(sessao) {
    if (!sessao.livroID) throw new Error('Livro não selecionado');
    if (!sessao.data) throw new Error('Data obrigatória');
    if (sessao.paginaInicial === undefined || sessao.paginaInicial === '') throw new Error('Página inicial obrigatória');
    if (sessao.paginaFinal === undefined || sessao.paginaFinal === '') throw new Error('Página final obrigatória');

    const pagInicial = Number(sessao.paginaInicial);
    const pagFinal = Number(sessao.paginaFinal);
    const retomaPaginaJaLida = await _paginaJaContabilizada(sessao.livroID, pagInicial);
    let paginasLidas = pagFinal - pagInicial;
    if (pagInicial > 0 && !retomaPaginaJaLida) paginasLidas += 1;
    paginasLidas = Math.max(0, paginasLidas);

    const horaInicio = sessao.horaInicio || '';
    const horaFim = sessao.horaFim || '';
    const tempoMinutos = _calcularTempoMinutos(sessao, horaInicio, horaFim);

    const row = {
      livro_id: sessao.livroID, data: sessao.data, hora_inicio: horaInicio, hora_fim: horaFim,
      tempo: tempoMinutos, pagina_inicial: pagInicial, pagina_final: pagFinal, paginas_lidas: paginasLidas,
      local: sessao.local || '', humor: _normalizarHumor(sessao.humor), clima: sessao.clima || '',
      distracoes: sessao.distracoes || '', observacoes: sessao.observacoes || '',
      ..._camposFieisSessao(sessao, null)
    };
    const { data, error } = await sb.from('sessoes').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    await _recalcularProgressoLivro(sessao.livroID);
    return { status: 'ok', id: data.id, paginasLidas, tempoMinutos };
  }
  async function atualizarSessao(id, novosDados) {
    const { data: existente, error: e1 } = await sb.from('sessoes').select('*').eq('id', id).single();
    if (e1 || !existente) throw new Error('Sessão não encontrada');

    const pagInicial = (novosDados.paginaInicial !== undefined && novosDados.paginaInicial !== '') ? Number(novosDados.paginaInicial) : (existente.pagina_inicial || 0);
    const pagFinal = (novosDados.paginaFinal !== undefined && novosDados.paginaFinal !== '') ? Number(novosDados.paginaFinal) : (existente.pagina_final || 0);
    let paginasLidas = pagFinal - pagInicial;
    const retomaPaginaJaLida = await _paginaJaContabilizada(existente.livro_id, pagInicial, id);
    if (pagInicial > 0 && !retomaPaginaJaLida) paginasLidas += 1;
    paginasLidas = Math.max(0, paginasLidas);

    const horaInicio = novosDados.horaInicio || existente.hora_inicio || '';
    const horaFim = novosDados.horaFim || existente.hora_fim || '';
    const tempoMinutos = _calcularTempoMinutos(novosDados, horaInicio, horaFim);

    const row = {
      livro_id: novosDados.livroID || existente.livro_id, data: novosDados.data || existente.data,
      hora_inicio: horaInicio, hora_fim: horaFim, tempo: tempoMinutos, pagina_inicial: pagInicial,
      pagina_final: pagFinal, paginas_lidas: paginasLidas, local: novosDados.local || existente.local || '',
      humor: _normalizarHumor(novosDados.humor || existente.humor || ''), clima: novosDados.clima || existente.clima || '',
      distracoes: novosDados.distracoes || existente.distracoes || '',
      observacoes: novosDados.observacoes || existente.observacoes || '',
      ..._camposFieisSessao(novosDados, existente)
    };
    const { error } = await sb.from('sessoes').update(row).eq('id', id);
    if (error) throw new Error(error.message);
    await _recalcularProgressoLivro(row.livro_id);
    return { status: 'ok' };
  }
  async function excluirSessao(id) {
    const { data: existente } = await sb.from('sessoes').select('livro_id').eq('id', id).single();
    const { error } = await sb.from('sessoes').delete().eq('id', id);
    if (error) throw new Error(error.message);
    if (existente && existente.livro_id) await _recalcularProgressoLivro(existente.livro_id);
    return { status: 'ok' };
  }
  // Busca uma única sessão pelo id — usada pela Jornada de leitura pra abrir
  // os detalhes de uma sessão específica sem precisar trazer todas as
  // sessões do app (evita um full scan só pra achar uma).
  async function obterSessaoPorId(id) {
    const { data, error } = await sb.from('sessoes').select('*').eq('id', id).single();
    if (error) throw new Error(error.message);
    return mapSessaoFull(data);
  }
  async function listarTodasSessoes() {
    const { data, error } = await sb.from('sessoes').select('*').order('data', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapSessaoFull);
  }
  async function listarSessoesRecentes() {
    const { data, error } = await sb.from('sessoes').select('*').order('data', { ascending: false }).limit(20);
    if (error) throw new Error(error.message);
    return (data || []).map(mapSessaoFull);
  }
  // Última página lida de um livro (página final da sessão mais recente dele).
  async function ultimaPaginaLivro(livroID) {
    const { data, error } = await sb.from('sessoes').select('pagina_final')
      .eq('livro_id', livroID)
      .order('data', { ascending: false }).order('hora_inicio', { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    const n = data && data[0] ? Number(data[0].pagina_final) : NaN;
    return { pagina: Number.isFinite(n) ? n : null };
  }
  async function _recalcularProgressoLivro(livroID, opcoes = {}) {
    const { data: sessoes, error } = await sb.from('sessoes').select('paginas_lidas,data,hora_inicio,capitulo_final,percentual_final,audio_minuto_final,pagina_final').eq('livro_id', livroID);
    if (error) throw new Error(error.message);
    let totalSessoes = 0; let dataUltimaSessao = null;
    (sessoes || []).forEach((s) => {
      totalSessoes += Number(s.paginas_lidas) || 0;
      const d = s.data ? parseDataLocal(s.data) : null;
      if (d && !isNaN(d.getTime()) && (!dataUltimaSessao || d > dataUltimaSessao)) dataUltimaSessao = d;
    });

    const { data: livro, error: e2 } = await sb.from('livros').select('*').eq('id', livroID).single();
    if (e2 || !livro) return;

    const pagAnosAnteriores = Number(livro.paginas_anos_anteriores) || 0;
    const pagExtra = Number(livro.paginas_extra) || 0;
    let novoTotal = pagAnosAnteriores + pagExtra + totalSessoes;
    // Livro antigo, sem sessões e sem "anos anteriores"/"extra": mantém as páginas já gravadas.
    const paginasGravadas = Number(livro.paginas_lidas) || 0;
    const livroLegado = novoTotal === 0 && paginasGravadas > 0;
    if (opcoes.preservarPaginasLegadas && livroLegado) novoTotal = paginasGravadas;
    const updates = { ultima_atualizacao: new Date().toISOString() };
    if (!(opcoes.preservarPaginasLegadas && livroLegado)) updates.paginas_lidas = novoTotal;

    const totalPag = Number(livro.numero_paginas) || 0;
    const statusAtual = livro.status;
    // Pausado/Abandonado/Relendo são estados explícitos do ciclo (botões do
    // painel): sessão registrada não os sobrescreve — em especial, as
    // páginas acumuladas de ciclos anteriores não "refinalizam" a releitura.
    const estadoExplicito = ['Pausado', 'Abandonado', 'Relendo'].includes(statusAtual);
    if (!estadoExplicito && totalPag > 0 && novoTotal >= totalPag && statusAtual !== 'Finalizado') {
      updates.status = 'Finalizado';
      if (!livro.data_termino) {
        const dataTerminoAuto = dataUltimaSessao || new Date();
        updates.data_termino = formatDataLocal(dataTerminoAuto);
      }
    } else if (!estadoExplicito && novoTotal > 0 && statusAtual === 'Quero ler') {
      updates.status = 'Lendo';
    } else if (!estadoExplicito && novoTotal === 0 && statusAtual === 'Lendo') {
      updates.status = 'Quero ler';
    }

    const { error: e3 } = await sb.from('livros').update(updates).eq('id', livroID);
    if (e3) throw new Error(e3.message);
    // Leitura primária acompanha o progresso (sem quebrar a sessão se a
    // camada ainda não existir para este livro).
    try {
      const { data: leituraAtual } = await sb.from('leituras')
        .select('id,ciclo_numero,data_inicio').eq('livro_id', livroID).maybeSingle();
      if (leituraAtual) {
        const leituraPatch = { updated_at: new Date().toISOString() };
        if ((Number(leituraAtual.ciclo_numero) || 1) <= 1) {
          leituraPatch.paginas_lidas = novoTotal;
        } else if (leituraAtual.data_inicio) {
          // Páginas do ciclo de releitura: sessões a partir do início dele.
          leituraPatch.paginas_lidas = (sessoes || [])
            .filter((sess) => sess.data && sess.data >= leituraAtual.data_inicio)
            .reduce((soma, sess) => soma + (Number(sess.paginas_lidas) || 0), 0);
        }
        if (updates.status) leituraPatch.status = updates.status;
        if (updates.data_termino) leituraPatch.data_termino = updates.data_termino;
        // Progresso fiel: capítulo/percentual/minuto da sessão mais recente
        // que os informou vira o "atual" do ciclo.
        const ordenadas = (sessoes || []).slice().sort((a, b) =>
          String(a.data || '').localeCompare(String(b.data || ''))
          || String(a.hora_inicio || '').localeCompare(String(b.hora_inicio || '')));
        for (let i = ordenadas.length - 1; i >= 0; i--) {
          const sess = ordenadas[i];
          if (sess.capitulo_final != null || sess.percentual_final != null || sess.audio_minuto_final != null) {
            if (sess.capitulo_final != null) leituraPatch.capitulo_atual = sess.capitulo_final;
            if (sess.percentual_final != null) leituraPatch.percentual_atual = sess.percentual_final;
            if (sess.audio_minuto_final != null) leituraPatch.audio_minuto_atual = sess.audio_minuto_final;
            break;
          }
        }
        await sb.from('leituras').update(leituraPatch).eq('id', leituraAtual.id);
        if (updates.status === 'Finalizado') {
          await _registrarEventoSeNovo(leituraAtual.id, livroID, 'termino',
            updates.data_termino || livro.data_termino || formatDataLocal(new Date()),
            { nota: livro.nota });
        }
      }
    } catch (e) { console.warn('Leitura atual não sincronizada:', e); }
  }

  // ========== SEQUÊNCIA / PÁGINAS NO ANO (fonte única, usada por vários painéis) ==========
  async function _calcularSequenciaDias() {
    const { data, error } = await sb.from('sessoes').select('data');
    if (error) throw new Error(error.message);
    const diasUnicosSet = new Set();
    (data || []).forEach((r) => {
      const d = r.data ? parseDataLocal(r.data) : null;
      if (d && !isNaN(d.getTime())) diasUnicosSet.add(d.toDateString());
    });
    const diasUnicos = Array.from(diasUnicosSet);
    const hoje = new Date();

    const diasDesc = diasUnicos.slice().sort((a, b) => new Date(b) - new Date(a));
    let sequenciaAtual = 0;
    if (diasDesc.length > 0) {
      const dataReferencia = new Date(diasDesc[0]);
      const diffDias = Math.floor((hoje - dataReferencia) / 86400000);
      if (diffDias <= 1) {
        sequenciaAtual = 1;
        const diaIter = new Date(dataReferencia);
        for (let k = 1; k < diasDesc.length; k++) {
          diaIter.setDate(diaIter.getDate() - 1);
          if (diasDesc[k] === diaIter.toDateString()) sequenciaAtual++;
          else break;
        }
      }
    }

    const diasAsc = diasUnicos.slice().sort((a, b) => new Date(a) - new Date(b));
    let maiorSequencia = 0, seqTemp = 0;
    for (let j = 0; j < diasAsc.length; j++) {
      if (j === 0) seqTemp = 1;
      else {
        const diff = (new Date(diasAsc[j]) - new Date(diasAsc[j - 1])) / 86400000;
        seqTemp = (diff === 1) ? seqTemp + 1 : 1;
      }
      if (seqTemp > maiorSequencia) maiorSequencia = seqTemp;
    }
    return { atual: sequenciaAtual, maior: maiorSequencia };
  }
  async function _paginasLidasNoAno(ano) {
    const anoCorrente = new Date().getFullYear();
    const sessoesData = await todos('sessoes', 'data,paginas_lidas,livro_id');
    let totalSessoesNoAno = 0;
    const livrosComSessao = {};
    sessoesData.forEach((s) => {
      if (s.livro_id) livrosComSessao[s.livro_id] = true;
      const d = s.data ? parseDataLocal(s.data) : null;
      if (d && !isNaN(d.getTime()) && d.getFullYear() === ano) totalSessoesNoAno += Number(s.paginas_lidas) || 0;
    });

    const livros = await todos('livros', 'id,status,paginas_lidas,numero_paginas,data_termino,paginas_anos_anteriores,paginas_extra,paginas_extra_ano');
    let totalLivrosSemSessao = 0, totalExtras = 0;
    livros.forEach((l) => {
      const anoExtra = Number(l.paginas_extra_ano) || 0;
      if (anoExtra === ano) totalExtras += Number(l.paginas_extra) || 0;
      if (livrosComSessao[l.id]) return;
      if (l.status !== 'Finalizado') return;
      const dataTermino = l.data_termino ? parseDataLocal(l.data_termino) : null;
      const pagBase = Number(l.paginas_anos_anteriores) || 0;
      const pagLidas = Number(l.paginas_lidas) || 0;
      const numPag = Number(l.numero_paginas) || 0;
      const pagLivro = Math.max(0, Math.max(pagLidas, numPag) - pagBase);
      if (dataTermino && !isNaN(dataTermino.getTime())) {
        if (dataTermino.getFullYear() === ano) totalLivrosSemSessao += pagLivro;
      } else if (ano === anoCorrente) {
        totalLivrosSemSessao += pagLivro;
      }
    });
    return totalSessoesNoAno + totalLivrosSemSessao + totalExtras;
  }

  // ========== DASHBOARD ==========
  function calcularPrevisaoTermino(livro, sessoes) {
    if (!livro || !livro.totalPag || livro.totalPag <= 0) return null;
    const pagRestantes = livro.totalPag - livro.pagLidas;
    if (pagRestantes <= 0) return null;
    const hoje = new Date();
    const seteDiasAtras = new Date(hoje); seteDiasAtras.setDate(hoje.getDate() - 7); seteDiasAtras.setHours(0, 0, 0, 0);
    let pagPeriodo = 0, diasComLeitura = 0; const diasMap = {};
    sessoes.forEach((s) => {
      if (s.livroID === livro.ID && s.data >= seteDiasAtras) {
        const key = s.data.toDateString();
        if (!diasMap[key]) { diasMap[key] = 0; diasComLeitura++; }
        diasMap[key] += s.paginas; pagPeriodo += s.paginas;
      }
    });
    let mediaDiaria = 0;
    if (diasComLeitura > 0) mediaDiaria = pagPeriodo / diasComLeitura;
    else {
      let totalPagLivro = 0, primeiraData = null, ultimaData = null;
      sessoes.forEach((s) => {
        if (s.livroID === livro.ID) {
          totalPagLivro += s.paginas;
          if (!primeiraData || s.data < primeiraData) primeiraData = s.data;
          if (!ultimaData || s.data > ultimaData) ultimaData = s.data;
        }
      });
      if (totalPagLivro === 0 || !primeiraData || !ultimaData) return null;
      const diasTotais = Math.max(1, (ultimaData - primeiraData) / 86400000);
      mediaDiaria = totalPagLivro / diasTotais;
    }
    if (mediaDiaria <= 0) return null;
    const diasRestantes = Math.ceil(pagRestantes / mediaDiaria);
    const dataPrevista = new Date(hoje); dataPrevista.setDate(dataPrevista.getDate() + diasRestantes);
    return dataPrevista.toISOString();
  }
  async function obterDashboard() {
    const hoje = new Date();
    const anoAtual = hoje.getFullYear();
    const mesAtual = hoje.getMonth();
    const diaAtual = hoje.getDate();

    const sessoesRaw = await todos('sessoes', 'data,tempo,paginas_lidas,livro_id');
    const sessoes = sessoesRaw.map((s) => ({
      data: s.data ? parseDataLocal(s.data) : null, tempo: Number(s.tempo) || 0,
      paginas: Number(s.paginas_lidas) || 0, livroID: s.livro_id || ''
    })).filter((s) => s.data && !isNaN(s.data.getTime()));

    let paginasHoje = 0, paginasSemana = 0, paginasMes = 0, minutosTotal = 0;
    const inicioSemana = new Date(hoje); inicioSemana.setDate(diaAtual - hoje.getDay()); inicioSemana.setHours(0, 0, 0, 0);
    const inicioMes = new Date(anoAtual, mesAtual, 1);
    sessoes.forEach((s) => {
      const d = s.data;
      if (d.toDateString() === hoje.toDateString()) paginasHoje += s.paginas;
      if (d >= inicioSemana) paginasSemana += s.paginas;
      if (d >= inicioMes) paginasMes += s.paginas;
      minutosTotal += s.tempo;
    });

    const paginasAno = await _paginasLidasNoAno(anoAtual);
    const seq = await _calcularSequenciaDias();
    const livrosData = await todos('livros');

    let livrosFinalizadosAno = 0, livrosFinalizadosMes = 0;
    let livroAtual = null;
    const livrosLendo = [];

    const { data: configLivroAtual } = await sb.from('configuracoes').select('valor').eq('chave', 'livroAtualID').maybeSingle();
    const livroAtualIDPref = configLivroAtual ? configLivroAtual.valor : null;
    const { data: metaRow } = await sb.from('metas').select('meta_livros,meta_paginas').eq('ano', anoAtual).maybeSingle();
    const metaLivros = metaRow ? Number(metaRow.meta_livros) || 0 : 0;
    const metaPaginas = metaRow ? Number(metaRow.meta_paginas) || 0 : 0;
    const metasPaginas = _derivarMetasPaginas(metaPaginas, anoAtual);

    const ciclosDash = await _ciclosPorLivro();
    livrosFinalizadosAno = _contarConcluidos(livrosData, anoAtual, null, ciclosDash);
    livrosFinalizadosMes = _contarConcluidos(livrosData, anoAtual, mesAtual, ciclosDash);
    livrosData.forEach((row) => {
      const status = row.status;
      if (status === 'Lendo' || status === 'Relendo') {
        const livro = {
          ID: row.id, titulo: row.titulo || '', autor: row.autor || '',
          totalPag: Number(row.numero_paginas) || 0, pagLidas: Number(row.paginas_lidas) || 0,
          genero: _normalizarGenero(row.genero), urlCapa: row.url_capa || row.imagem_capa || ''
        };
        let velMedia = 0, tempoRest = 0, totPagLivro = 0, totMinLivro = 0;
        sessoes.forEach((s) => { if (s.livroID === livro.ID && s.tempo > 0) { totPagLivro += s.paginas; totMinLivro += s.tempo; } });
        if (totMinLivro > 0) {
          const pagRest = livro.totalPag - livro.pagLidas;
          if (pagRest > 0) {
            const velPagMin = totPagLivro / totMinLivro;
            tempoRest = Math.ceil(pagRest / velPagMin);
            velMedia = Math.round(velPagMin * 60);
          }
        }
        livro.velocidadeMedia = velMedia; livro.tempoRestanteMinutos = tempoRest;
        livro.previsaoTermino = calcularPrevisaoTermino(livro, sessoes);
        livrosLendo.push(livro);
      }
    });

    if (livroAtualIDPref) {
      livroAtual = livrosLendo.find((l) => l.ID === livroAtualIDPref) || (livrosLendo.length > 0 ? livrosLendo[0] : null);
    } else {
      livroAtual = livrosLendo.length > 0 ? livrosLendo[0] : null;
    }
    const percentualMeta = metaLivros > 0 ? Math.min(100, Math.round((livrosFinalizadosAno / metaLivros) * 100)) : 0;

    const paginasPorDia = [];
    for (let k = 29; k >= 0; k--) {
      const dia = new Date(hoje); dia.setDate(dia.getDate() - k);
      const dateStr = dia.toDateString();
      let total = 0;
      sessoes.forEach((s) => { if (s.data.toDateString() === dateStr) total += s.paginas; });
      paginasPorDia.push({ dia: dia.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'numeric' }), paginas: total });
    }

    return {
      paginasHoje, paginasSemana, paginasMes, paginasAno, minutosTotal,
      horasTotal: (minutosTotal / 60).toFixed(1), sequenciaAtual: seq.atual, maiorSequencia: seq.maior,
      totalLivros: livrosData.length, livrosFinalizadosAno, livrosFinalizadosMes, metaLivros, percentualMeta,
      metaPaginas, metaMensal: metasPaginas.metaMensal, metaSemanal: metasPaginas.metaSemanal, metaDiaria: metasPaginas.metaDiaria,
      livroAtual, livrosLendo, paginasUltimos7Dias: paginasPorDia,
      colecoes: _estatisticasColecoes(livrosData, await _vinculosColecoes()), obras: _progressoObras(livrosData)
    };
  }

  // ========== ESTATÍSTICAS ==========
  async function obterEstatisticas(ano) {
    ano = Number(ano) || new Date().getFullYear();
    const inicioAno = new Date(ano, 0, 1);
    const fimAno = new Date(ano, 11, 31, 23, 59, 59);

    const sessRaw = await todos('sessoes', 'data,tempo,paginas_lidas,livro_id');
    const todasSessoes = sessRaw.map((r) => ({
      data: r.data ? parseDataLocal(r.data) : null, tempo: Number(r.tempo) || 0,
      paginas: Number(r.paginas_lidas) || 0, livroID: r.livro_id || ''
    })).filter((s) => s.data && !isNaN(s.data.getTime()));
    const sessoes = todasSessoes.filter((s) => s.data >= inicioAno && s.data <= fimAno);

    const livrosRaw = await todos('livros', 'id,titulo,autor,editora,genero,subgenero,numero_paginas,paginas_lidas,status,data_termino,obra,volume_numero,volume_total,colecao,colecao_numero,colecao_total,subtitulo,url_capa,imagem_capa');
    // Contagem de livros: obra em volumes conta 1, só completa (ver _concluidosColapsados).
    const livrosAno = _concluidosColapsados(livrosRaw, await _ciclosPorLivro())
      .filter((l) => l.dataTermino && l.dataTermino.getFullYear() === ano);

    const nomesMeses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const labelsMeses = []; const finalizadosPorMes = [];
    for (let m = 0; m < 12; m++) {
      labelsMeses.push(nomesMeses[m] + '/' + String(ano).slice(-2));
      finalizadosPorMes.push(livrosAno.filter((l) => l.dataTermino.getMonth() === m).length);
    }

    const hoje = new Date();
    const paginasPorDataStrTodas = {};
    todasSessoes.forEach((s) => { const key = s.data.toDateString(); paginasPorDataStrTodas[key] = (paginasPorDataStrTodas[key] || 0) + s.paginas; });
    const labelsDias = []; const paginasPorDia = [];
    for (let d = 29; d >= 0; d--) {
      const diaRef = new Date(hoje); diaRef.setDate(diaRef.getDate() - d);
      labelsDias.push(diaRef.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }));
      paginasPorDia.push(paginasPorDataStrTodas[diaRef.toDateString()] || 0);
    }

    const generosCont = {};
    livrosAno.forEach((l) => { const genero = _normalizarGenero(l.genero); if (genero) generosCont[genero] = (generosCont[genero] || 0) + 1; });

    // Subgênero é texto livre: agrupa ignorando maiúsculas/minúsculas e espaços
    // extras ("fantasia" e "Fantasia " contam como o mesmo subgênero).
    const subgenerosCont = {};
    livrosAno.forEach((l) => {
      if (!l.subgenero) return;
      const chave = l.subgenero.toLowerCase().replace(/\s+/g, ' ');
      if (!subgenerosCont[chave]) subgenerosCont[chave] = { nome: l.subgenero.replace(/\s+/g, ' '), count: 0 };
      subgenerosCont[chave].count++;
    });

    const diasDaSemana = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    const tempoPorDiaSemana = [0, 0, 0, 0, 0, 0, 0];
    sessoes.forEach((s) => { tempoPorDiaSemana[s.data.getDay()] += s.tempo; });

    let totalPaginasAno = 0, totalMinutosAno = 0;
    sessoes.forEach((s) => { totalPaginasAno += s.paginas; totalMinutosAno += s.tempo; });
    const velocidadeMedia = totalMinutosAno > 0 ? Math.round((totalPaginasAno / (totalMinutosAno / 60)) * 10) / 10 : 0;

    const labelsMesesVelocidade = []; const velocidadeMensalValores = [];
    for (let v = 0; v < 12; v++) {
      labelsMesesVelocidade.push(nomesMeses[v] + '/' + String(ano).slice(-2));
      let pagMes = 0, minMes = 0;
      sessoes.forEach((s) => { if (s.data.getMonth() === v) { pagMes += s.paginas; minMes += s.tempo; } });
      velocidadeMensalValores.push(minMes > 0 ? Math.round(pagMes / (minMes / 60)) : 0);
    }

    const autoresCont = {};
    livrosAno.forEach((l) => { if (l.autor) autoresCont[l.autor] = (autoresCont[l.autor] || 0) + 1; });
    const topAutores = Object.entries(autoresCont).sort((a, b) => b[1] - a[1]).slice(0, 5).map((i) => ({ nome: i[0], livros: i[1] }));

    const editorasCont = {};
    livrosAno.forEach((l) => { if (l.editora) editorasCont[l.editora] = (editorasCont[l.editora] || 0) + 1; });
    const topEditoras = Object.entries(editorasCont).sort((a, b) => b[1] - a[1]).slice(0, 5).map((i) => ({ nome: i[0], livros: i[1] }));

    const paginasPorDataStrAno = {};
    sessoes.forEach((s) => { const key = s.data.toDateString(); paginasPorDataStrAno[key] = (paginasPorDataStrAno[key] || 0) + s.paginas; });

    const topDiasLeitura = Object.entries(paginasPorDataStrAno)
      .filter(([, paginas]) => paginas > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([dataStr, paginas]) => {
        const d = new Date(dataStr);
        return {
          data: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
          diaSemana: diasDaSemana[d.getDay()],
          paginas
        };
      });

    const heatmap = [];
    const diasNoAno = (ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0)) ? 366 : 365;
    for (let h = diasNoAno - 1; h >= 0; h--) {
      const diaHeat = new Date(fimAno); diaHeat.setHours(0, 0, 0, 0); diaHeat.setDate(diaHeat.getDate() - h);
      heatmap.push({ data: formatDataLocal(diaHeat), paginas: paginasPorDataStrAno[diaHeat.toDateString()] || 0 });
    }

    const insights = [];
    const maxTempoIdx = tempoPorDiaSemana.indexOf(Math.max(...tempoPorDiaSemana));
    if (tempoPorDiaSemana[maxTempoIdx] > 0) insights.push('Você lê mais aos ' + diasDaSemana[maxTempoIdx].toLowerCase() + '.');
    const generosOrdenados = Object.entries(generosCont).sort((a, b) => b[1] - a[1]);
    if (generosOrdenados.length > 0) insights.push('Seu gênero favorito em ' + ano + ' é ' + generosOrdenados[0][0] + '.');
    if (livrosAno.length > 0) {
      const maiorLivro = livrosAno.reduce((a, b) => (a.numPag > b.numPag) ? a : b);
      insights.push('Seu maior livro finalizado em ' + ano + ' possui ' + maiorLivro.numPag + ' páginas (' + maiorLivro.titulo + ').');
    }

    const paginasAno2 = await _paginasLidasNoAno(ano);
    return {
      ano, finalizadosPorMes: { labels: labelsMeses, valores: finalizadosPorMes },
      paginasPorDia: { labels: labelsDias, valores: paginasPorDia },
      generos: Object.entries(generosCont).map((i) => ({ genero: i[0], count: i[1] })),
      subgeneros: Object.values(subgenerosCont).sort((a, b) => b.count - a.count).map((s) => ({ subgenero: s.nome, count: s.count })),
      tempoPorDiaSemana: { labels: diasDaSemana, valores: tempoPorDiaSemana }, velocidadeMedia,
      velocidadeMensal: { labels: labelsMesesVelocidade, valores: velocidadeMensalValores },
      topAutores, topEditoras, topDiasLeitura, heatmap, insights, totalLivros: livrosAno.length,
      totalPaginas: paginasAno2, paginasAno: paginasAno2, totalHoras: (totalMinutosAno / 60).toFixed(1),
      colecoes: _estatisticasColecoes(livrosRaw, await _vinculosColecoes()), obras: _progressoObras(livrosRaw)
    };
  }


  // Locais de leitura para a retrospectiva exportável. Casa e Trabalho
  // nunca saem daqui com a coordenada exata salva: quando o ponto salvo
  // está na região de Afonso Cláudio, a exibição usa apenas uma posição
  // aproximada de bairro (Casa · Grama / Trabalho · Centro, como Eder
  // indicou). Fora dessa região, Casa/Trabalho ficam sem pino em vez de
  // revelar o ponto exato. O Mapa de Locais interno não é alterado.
  const _LOCAIS_APROXIMADOS = {
    casa: { nomeExibicao: 'Casa · Grama', lat: -20.088, lng: -41.138 },
    trabalho: { nomeExibicao: 'Trabalho · Centro', lat: -20.075, lng: -41.125 }
  };
  function _chaveLocal(valor) {
    return (valor || '').toString().trim().replace(/\s+/g, ' ')
      .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  function _locaisRetrospectiva(sessoesPeriodo, configs) {
    const coordsPorNome = {};
    Object.entries(configs || {}).forEach(([chave, valor]) => {
      if (!chave.startsWith('local_coord_')) return;
      const nome = chave.slice('local_coord_'.length).replace(/_/g, ' ');
      const partes = String(valor || '').split(',').map(Number);
      if (partes.length >= 2 && isFinite(partes[0]) && isFinite(partes[1]) &&
          Math.abs(partes[0]) <= 90 && Math.abs(partes[1]) <= 180) {
        coordsPorNome[_chaveLocal(nome)] = { lat: partes[0], lng: partes[1] };
      }
    });
    const porLocal = {};
    let sessoesComLocal = 0, sessoesSemLocal = 0;
    (sessoesPeriodo || []).forEach((r) => {
      const nome = (r.local || '').toString().trim().replace(/\s+/g, ' ');
      if (!nome) { sessoesSemLocal++; return; }
      sessoesComLocal++;
      const chave = _chaveLocal(nome);
      if (!porLocal[chave]) {
        porLocal[chave] = {
          nome, sessoes: 0, paginas: 0, minutos: 0,
          primeiraData: r.data || '', ultimaData: r.data || ''
        };
      }
      const item = porLocal[chave];
      item.sessoes++;
      item.paginas += Number(r.paginas_lidas) || 0;
      item.minutos += Number(r.tempo) || 0;
      if (r.data && (!item.primeiraData || String(r.data) < item.primeiraData)) item.primeiraData = r.data;
      if (r.data && (!item.ultimaData || String(r.data) > item.ultimaData)) item.ultimaData = r.data;
    });
    const locais = Object.values(porLocal).map((item) => {
      const chave = _chaveLocal(item.nome);
      const salva = coordsPorNome[chave] || null;
      const sensivel = _LOCAIS_APROXIMADOS[chave] || null;
      let lat = null, lng = null, aproximado = false;
      let nomeExibicao = item.nome;
      if (sensivel) {
        nomeExibicao = sensivel.nomeExibicao;
        const pertoDeAfonsoClaudio = salva &&
          salva.lat >= -20.30 && salva.lat <= -19.85 &&
          salva.lng >= -41.40 && salva.lng <= -40.90;
        if (pertoDeAfonsoClaudio) {
          lat = sensivel.lat; lng = sensivel.lng; aproximado = true;
        }
      } else if (salva) {
        lat = salva.lat; lng = salva.lng;
      }
      return {
        ...item, nomeExibicao,
        horas: Math.round((item.minutos / 60) * 10) / 10,
        lat, lng, temPino: lat !== null && lng !== null, aproximado
      };
    }).sort((a, b) => (b.minutos - a.minutos) || (b.paginas - a.paginas) ||
      (b.sessoes - a.sessoes) || a.nomeExibicao.localeCompare(b.nomeExibicao, 'pt-BR'));
    return {
      locais,
      totalLocais: locais.length,
      totalComPino: locais.filter((l) => l.temPino).length,
      sessoesComLocal, sessoesSemLocal
    };
  }
  async function _configsParaLocais() {
    try {
      const linhas = await todos('configuracoes', 'chave,valor');
      const configs = {};
      (linhas || []).forEach((c) => { configs[c.chave] = c.valor; });
      return configs;
    } catch (e) {
      console.warn('Coordenadas dos locais da retrospectiva não carregadas:', e);
      return {};
    }
  }

  // Retrospectiva do ano (cartão para postar): além dos totais, devolve as
  // capas dos finalizados (contagem colapsada: obra em volumes entra 1 vez,
  // mas cada volume mostra sua capa), destaques, ritmo mês a mês e
  // conquistas do ano. Item sem dado suficiente vem null e não aparece.
  async function obterResumoAno(ano) {
    ano = Number(ano) || new Date().getFullYear();
    const sessRaw = await todos('sessoes', 'data,tempo,paginas_lidas,livro_id,local');
    const sessoesAnoLocais = [];
    let minutosAno = 0, paginasViaSessoes = 0;
    const diasUnicos = new Set();
    const paginasPorMes = new Array(12).fill(0);
    const porLivroAno = {}; // livro_id -> { minutos, paginas, sessoes } no ano
    const porDiaAno = {}; // 'YYYY-MM-DD' -> { paginas, minutos, sessoes, porLivro }
    sessRaw.forEach((r) => {
      const d = r.data ? parseDataLocal(r.data) : null;
      if (!(d && !isNaN(d.getTime()) && d.getFullYear() === ano)) return;
      const tempo = Number(r.tempo) || 0, paginas = Number(r.paginas_lidas) || 0;
      sessoesAnoLocais.push(r);
      minutosAno += tempo; paginasViaSessoes += paginas;
      const chaveDia = formatDataLocal(d);
      diasUnicos.add(chaveDia);
      paginasPorMes[d.getMonth()] += paginas;
      if (!porDiaAno[chaveDia]) porDiaAno[chaveDia] = { paginas: 0, minutos: 0, sessoes: 0, porLivro: {} };
      porDiaAno[chaveDia].paginas += paginas;
      porDiaAno[chaveDia].minutos += tempo;
      porDiaAno[chaveDia].sessoes += 1;
      if (r.livro_id) {
        if (!porLivroAno[r.livro_id]) porLivroAno[r.livro_id] = { minutos: 0, paginas: 0, sessoes: 0 };
        porLivroAno[r.livro_id].minutos += tempo;
        porLivroAno[r.livro_id].paginas += paginas;
        porLivroAno[r.livro_id].sessoes += 1;
        const doDia = porDiaAno[chaveDia].porLivro;
        if (!doDia[r.livro_id]) doDia[r.livro_id] = { paginas: 0, minutos: 0 };
        doDia[r.livro_id].paginas += paginas;
        doDia[r.livro_id].minutos += tempo;
      }
    });
    const diasComLeitura = diasUnicos.size;
    const velocidadeMedia = minutosAno > 0 ? Math.round((paginasViaSessoes / (minutosAno / 60)) * 10) / 10 : 0;

    // Maior sequência de dias seguidos com leitura dentro do ano.
    const diasOrdenados = Array.from(diasUnicos).sort();
    let maiorSequencia = diasOrdenados.length ? 1 : 0, sequenciaAtual = maiorSequencia;
    for (let i = 1; i < diasOrdenados.length; i++) {
      const diff = Math.round((parseDataLocal(diasOrdenados[i]) - parseDataLocal(diasOrdenados[i - 1])) / 86400000);
      sequenciaAtual = diff === 1 ? sequenciaAtual + 1 : 1;
      if (sequenciaAtual > maiorSequencia) maiorSequencia = sequenciaAtual;
    }
    const nomesMeses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
      'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    const maiorPaginasMes = Math.max(0, ...paginasPorMes);
    const melhorMes = maiorPaginasMes > 0
      ? { nome: nomesMeses[paginasPorMes.indexOf(maiorPaginasMes)], paginas: maiorPaginasMes }
      : null;

    const livrosRaw = await todos('livros',
      'id,titulo,status,data_inicio,data_termino,genero,subgenero,autor,editora,numero_paginas,nota,nota_escrita,nota_historia_conteudo,nota_impacto_pessoal,favorito,url_capa,imagem_capa,obra,volume_numero,volume_total');
    const generosCont = {}, autoresCont = {};
    const concluidosAno = _concluidosColapsados(livrosRaw, await _ciclosPorLivro())
      .filter((l) => l.dataTermino && l.dataTermino.getFullYear() === ano)
      .sort((a, b) => a.dataTermino - b.dataTermino);
    concluidosAno.forEach((l) => {
      const genero = _normalizarGenero(l.genero);
      const autor = (l.autor || '').toString().trim();
      if (genero) generosCont[genero] = (generosCont[genero] || 0) + 1;
      if (autor) autoresCont[autor] = (autoresCont[autor] || 0) + 1;
    });
    // Topo com empate: se dois ou mais autores/gêneros dividem a maior
    // contagem, todos aparecem (pedido do Eder em 27/12/2026 — Agatha
    // Christie empatava em 4 livros e só ela era mostrada). `nome` segue
    // sendo o primeiro, para quem só lê o campo antigo.
    const topoComEmpate = (cont) => {
      const entradas = Object.entries(cont);
      if (!entradas.length) return null;
      const maior = Math.max(...entradas.map(([, n]) => n));
      const empatados = entradas.filter(([, n]) => n === maior).map(([nome]) => nome)
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
      return { nome: empatados[0], count: maior, empatados };
    };
    const generoTop = topoComEmpate(generosCont);
    const autorTop = topoComEmpate(autoresCont);

    const resumoLivro = (l) => l ? {
      titulo: l.titulo, autor: l.autor, capa: l.capa || '', numPag: l.numPag,
      nota: l.nota, notaEscrita: l.notaEscrita ?? null,
      notaHistoriaConteudo: l.notaHistoriaConteudo ?? null,
      notaImpactoPessoal: l.notaImpactoPessoal ?? null, favorito: !!l.favorito,
      dataTermino: l.dataTermino ? formatDataLocal(l.dataTermino) : null
    } : null;
    // Livro do ano: maior nota geral válida (> 0); nota 0/null/vazia é
    // ausência de avaliação e nunca disputa. Empate decide favorito,
    // depois o maior em páginas. Sem nenhum avaliado, não há vencedor.
    const comNota = concluidosAno.filter((l) => Number.isFinite(Number(l.nota)) && Number(l.nota) > 0);
    const livroDoAno = comNota.length ? comNota.slice().sort((a, b) =>
      (b.nota - a.nota) || ((b.favorito ? 1 : 0) - (a.favorito ? 1 : 0)) || (b.numPag - a.numPag))[0] : null;
    const livrosDoAnoEmpatados = livroDoAno
      ? comNota.filter((l) => Number(l.nota) === Number(livroDoAno.nota)).map(resumoLivro) : [];
    const maiorLivro = concluidosAno.length
      ? concluidosAno.slice().sort((a, b) => b.numPag - a.numPag)[0] : null;
    // Leitura mais rápida: velocidade nas sessões do ano, só com base
    // mínima (≥1h registrada e ≥50 páginas) para não premiar ruído.
    let leituraMaisRapida = null;
    concluidosAno.forEach((l) => {
      let minutos = 0, paginas = 0;
      (l.ids || []).forEach((id) => {
        const s = porLivroAno[id];
        if (s) { minutos += s.minutos; paginas += s.paginas; }
      });
      if (minutos < 60 || paginas < 50) return;
      const velocidade = Math.round((paginas / (minutos / 60)) * 10) / 10;
      if (!leituraMaisRapida || velocidade > leituraMaisRapida.velocidade) {
        leituraMaisRapida = { ...resumoLivro(l), velocidade, paginas, minutos };
      }
    });

    // Vídeo da retrospectiva: livro que mais ocupou o ano e dia recorde,
    // só a partir das sessões registradas no ano (sem inventar nada).
    // Obra em volumes soma os volumes, como na contagem do cartaz;
    // série/coleção continua livro a livro. Sem sessão suficiente, vem
    // null e a cena correspondente simplesmente não entra no vídeo.
    const livroPorId = {};
    (livrosRaw || []).forEach((l) => { if (l.id) livroPorId[l.id] = l; });
    const grupoDoLivro = (l) => {
      if (!l) return null;
      const volume = _ehVolume(l);
      return {
        chave: volume ? 'obra:' + _chaveObra(l) : 'livro:' + l.id,
        titulo: (volume ? (l.obra || l.titulo) : l.titulo || '').toString().trim(),
        autor: (l.autor || '').toString().trim(),
        capa: l.url_capa || l.imagem_capa || ''
      };
    };
    let livroMaisTempo = null;
    {
      const grupos = {};
      Object.entries(porLivroAno).forEach(([livroId, s]) => {
        const grupo = grupoDoLivro(livroPorId[livroId]);
        if (!grupo || !(s.minutos > 0)) return;
        if (!grupos[grupo.chave]) {
          grupos[grupo.chave] = { ...grupo, minutos: 0, paginas: 0, sessoes: 0, capaMinutos: -1 };
        }
        const g = grupos[grupo.chave];
        g.minutos += s.minutos;
        g.paginas += s.paginas;
        g.sessoes += s.sessoes;
        // Capa do volume que mais ocupou o ano (a mais reconhecível).
        if (grupo.capa && s.minutos > g.capaMinutos) { g.capa = grupo.capa; g.capaMinutos = s.minutos; }
      });
      const melhor = Object.values(grupos).sort((a, b) =>
        (b.minutos - a.minutos) || (b.paginas - a.paginas))[0];
      if (melhor) {
        livroMaisTempo = {
          titulo: melhor.titulo, autor: melhor.autor, capa: melhor.capa || '',
          minutos: melhor.minutos, horas: Math.round((melhor.minutos / 60) * 10) / 10,
          paginas: melhor.paginas, sessoes: melhor.sessoes
        };
      }
    }
    let diaRecorde = null;
    {
      const melhorDia = Object.entries(porDiaAno)
        .filter(([, dia]) => dia.paginas > 0)
        .sort((a, b) => (b[1].paginas - a[1].paginas) || (b[1].minutos - a[1].minutos))[0];
      if (melhorDia) {
        const [data, dia] = melhorDia;
        // Livro predominante do dia: mais páginas naquele dia; só entra
        // se identificável no cadastro, sem chutar.
        const predominante = Object.entries(dia.porLivro)
          .filter(([livroId, s]) => s.paginas > 0 && livroPorId[livroId])
          .sort((a, b) => (b[1].paginas - a[1].paginas) || (b[1].minutos - a[1].minutos))[0];
        let livroDoDia = null;
        if (predominante) {
          const grupo = grupoDoLivro(livroPorId[predominante[0]]);
          if (grupo) {
            livroDoDia = {
              titulo: grupo.titulo, autor: grupo.autor, capa: grupo.capa,
              paginas: predominante[1].paginas, minutos: predominante[1].minutos
            };
          }
        }
        diaRecorde = {
          data, paginas: dia.paginas, minutos: dia.minutos,
          sessoes: dia.sessoes, livro: livroDoDia
        };
      }
    }

    // Citações anotadas por ele, para o seletor de "citação favorita"
    // do vídeo da retrospectiva. Só leitura; livro/autor/capa vêm do
    // cadastro pelo livro_id (obra em volumes mostra o nome da obra).
    // As do ano selecionado vêm primeiro; dentro de cada grupo, da mais
    // recente para a mais antiga. Sem citação em nenhuma fonte, lista
    // vazia e a cena simplesmente não entra.
    //
    // Duas fontes, porque o app guarda citação em dois lugares:
    // 1) tabela `citacoes` (trecho = texto da citação);
    // 2) `anotacoes` com categoria "Citação" — é onde o formulário de
    //    sessão grava: o texto digitado vai para `comentario` e
    //    `trecho` fica vazio (ver coletarAnotacoesDoForm em leitura.js).
    // Ler só a tabela `citacoes` deixava o seletor vazio para quem
    // anota pelo formulário de sessão. Cada fonte falha sozinha, sem
    // esvaziar a outra; duplicatas (mesmo livro + mesmo texto) entram
    // uma vez só.
    let citacoes = [];
    {
      const normalizar = (v) => (v || '').toString().trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const montar = (c, id, texto, comentario) => {
        const grupo = c.livro_id ? grupoDoLivro(livroPorId[c.livro_id]) : null;
        const d = c.data ? parseDataLocal(c.data) : null;
        const dataValida = d && !isNaN(d.getTime()) ? d : null;
        return {
          id,
          trecho: texto,
          pagina: (c.pagina || '').toString().trim(),
          comentario: comentario || '',
          data: dataValida ? formatDataLocal(dataValida) : '',
          ano: dataValida ? dataValida.getFullYear() : null,
          mes: dataValida ? dataValida.getMonth() + 1 : null,
          livroTitulo: grupo ? grupo.titulo : '',
          autor: grupo ? grupo.autor : '',
          capa: grupo ? grupo.capa : ''
        };
      };
      const coletadas = [];
      try {
        const citRaw = await todos('citacoes', 'id,livro_id,trecho,pagina,comentario,data');
        (citRaw || []).forEach((c) => {
          const texto = (c.trecho || '').toString().trim();
          if (texto) coletadas.push(montar(c, c.id, texto, (c.comentario || '').toString().trim()));
        });
      } catch (e) { console.warn('Citações (tabela citacoes) não carregadas:', e); }
      try {
        const anotRaw = await todos('anotacoes', 'id,livro_id,categoria,trecho,pagina,comentario,data');
        (anotRaw || []).forEach((a) => {
          if (normalizar(a.categoria) !== 'citacao') return;
          const trecho = (a.trecho || '').toString().trim();
          const comentario = (a.comentario || '').toString().trim();
          const texto = trecho || comentario;
          if (texto) coletadas.push(montar(a, 'anot-' + a.id, texto, trecho ? comentario : ''));
        });
      } catch (e) { console.warn('Citações (anotações) não carregadas:', e); }
      const vistas = new Set();
      citacoes = coletadas
        .filter((c) => {
          const chave = normalizar(c.livroTitulo) + '|' + normalizar(c.trecho);
          if (vistas.has(chave)) return false;
          vistas.add(chave);
          return true;
        })
        .sort((a, b) => ((b.ano === ano ? 1 : 0) - (a.ano === ano ? 1 : 0)) ||
          String(b.data).localeCompare(String(a.data)));
    }

    // Conquistas: conta pela data registrada. Reconhecimentos retroativos
    // podem concentrar datas no ano em que o sistema passou a registrar;
    // o destaque é a de maior "patamar" dentro da própria métrica.
    let conquistas = null;
    try {
      const obtidas = await todos('conquistas', 'nome,descricao,data_conquistada');
      const doAno = (obtidas || []).filter((c) => {
        const d = c.data_conquistada ? new Date(c.data_conquistada) : null;
        return d && !isNaN(d.getTime()) && d.getFullYear() === ano;
      });
      if (doAno.length) {
        const maxPorMetrica = {};
        CATALOGO_CONQUISTAS.forEach((c) => {
          maxPorMetrica[c.metrica] = Math.max(maxPorMetrica[c.metrica] || 0, c.meta);
        });
        const porNome = {};
        CATALOGO_CONQUISTAS.forEach((c) => { porNome[c.nome] = c; });
        const destaque = doAno.slice().sort((a, b) => {
          const ca = porNome[a.nome], cb = porNome[b.nome];
          const ra = ca ? ca.meta / (maxPorMetrica[ca.metrica] || ca.meta) : 0;
          const rb = cb ? cb.meta / (maxPorMetrica[cb.metrica] || cb.meta) : 0;
          return (rb - ra) || ((cb ? cb.meta : 0) - (ca ? ca.meta : 0));
        })[0];
        conquistas = {
          noAno: doAno.length,
          total: (obtidas || []).length,
          catalogo: CATALOGO_CONQUISTAS.length,
          destaque: destaque ? { nome: destaque.nome, descricao: destaque.descricao || '' } : null
        };
      }
    } catch (e) { console.warn('Conquistas da retrospectiva não carregadas:', e); }

    // Nome para o cartaz: nome do leitor no cadastro, se houver; sem
    // cadastro (metadados vazios), deriva do e-mail ("eder.ramos@..."
    // vira "Eder Ramos") — e o modal ainda deixa corrigir na mão.
    // A marca é o nome do app no perfil dele.
    let nomeLeitor = '', marca = '';
    try {
      const { data } = await sb.auth.getSession();
      const usuario = data && data.session ? data.session.user : null;
      const meta = usuario ? (usuario.user_metadata || {}) : {};
      nomeLeitor = (meta.full_name || meta.name || meta.display_name || '').toString().trim();
      if (!nomeLeitor && usuario && usuario.email) {
        const local = String(usuario.email).split('@')[0];
        const partes = local.split(/[._-]+/).filter((p) => /^[a-zà-ÿ]{2,}$/i.test(p));
        const genericos = ['contato', 'admin', 'administrador', 'usuario', 'leitor', 'biblioteca'];
        if (partes.length && !genericos.includes(partes[0].toLowerCase())) {
          nomeLeitor = partes.map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ');
        }
      }
    } catch (e) { /* sem nome, o modal pede e lembra no aparelho */ }
    try {
      const { data } = await sb.from('perfis').select('nome_app').maybeSingle();
      if (data && data.nome_app) marca = String(data.nome_app).trim();
    } catch (e) { /* marca cai para o título da página no front */ }

    const locaisLeitura = _locaisRetrospectiva(sessoesAnoLocais, await _configsParaLocais());
    const paginasLidas = await _paginasLidasNoAno(ano);
    return {
      periodo: 'ano', ano, nomeLeitor, marca,
      livrosFinalizados: concluidosAno.length, paginasLidas,
      horasLidas: (minutosAno / 60).toFixed(1), minutosAno, diasComLeitura, velocidadeMedia,
      generoTop,
      autorTop,
      citacoes,
      capas: concluidosAno.flatMap((l) => (l.capas && l.capas.length)
        ? l.capas.map((c) => ({ titulo: c.titulo || l.titulo, capa: c.capa || '' }))
        : [{ titulo: l.titulo, capa: l.capa || '' }]),
      livroDoAno: resumoLivro(livroDoAno), livrosDoAnoEmpatados,
      maiorLivro: maiorLivro && maiorLivro.numPag > 0 ? resumoLivro(maiorLivro) : null,
      leituraMaisRapida,
      livroMaisTempo,
      diaRecorde,
      locaisLeitura,
      ritmo: { paginasPorMes, melhorMes, maiorSequencia },
      conquistas
    };
  }


// Card do dia (stories diário, pedido do Eder em 01/01/2027): tudo que
  // o card 9:16 mostra, a partir do que já está registrado — sessões do
  // dia, citação anotada no dia, lugares, sequência, grade do ano e a
  // meta diária guardada em `configuracoes` (cardDiaMetaPaginas /
  // cardDiaMetaMinutos). Só leitura; quem grava a meta é o saveConfig de
  // sempre, na conta do próprio usuário. Casa/Trabalho saem só com o nome
  // aproximado de bairro, nunca com coordenada.
  async function obterCardDia(dataIso) {
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    let alvo = dataIso ? parseDataLocal(dataIso) : hoje;
    if (!alvo || isNaN(alvo.getTime()) || alvo > hoje) alvo = hoje;
    const ano = alvo.getFullYear();
    const chaveAlvo = formatDataLocal(alvo);
    const inicioAno = new Date(ano, 0, 1);
    const diaDoAno = Math.round((alvo - inicioAno) / 86400000) + 1;
    const totalDiasAno = Math.round((new Date(ano, 11, 31) - inicioAno) / 86400000) + 1;

    const sessRaw = await todos('sessoes',
      'data,tempo,paginas_lidas,livro_id,pagina_inicial,pagina_final,hora_inicio,local');
    const diasComLeitura = new Set();       // no ano do alvo, até o alvo
    let paginasAno = 0, minutosAno = 0;
    const doDia = [];
    const diasTodos = new Set();            // p/ sequência (atravessa o ano)
    (sessRaw || []).forEach((r) => {
      const d = r.data ? parseDataLocal(r.data) : null;
      if (!d || isNaN(d.getTime()) || d > alvo) return;
      const chave = formatDataLocal(d);
      diasTodos.add(chave);
      if (d.getFullYear() === ano) {
        diasComLeitura.add(chave);
        paginasAno += Number(r.paginas_lidas) || 0;
        minutosAno += Number(r.tempo) || 0;
      }
      if (chave === chaveAlvo) doDia.push(r);
    });

    // Sequência: dias seguidos com leitura terminando no dia do card.
    // Dia sem leitura = sequência 0 e a anterior (quebrada) informada.
    const sequenciaTerminandoEm = (data) => {
      let n = 0; const cursor = new Date(data);
      while (diasTodos.has(formatDataLocal(cursor))) {
        n++; cursor.setDate(cursor.getDate() - 1);
      }
      return n;
    };
    const leuNoDia = doDia.length > 0;
    const sequencia = leuNoDia ? sequenciaTerminandoEm(alvo) : 0;
    const sequenciaAnterior = leuNoDia ? 0
      : sequenciaTerminandoEm(new Date(alvo.getFullYear(), alvo.getMonth(), alvo.getDate() - 1));

    const livrosRaw = await todos('livros',
      'id,titulo,autor,status,numero_paginas,paginas_lidas,url_capa,imagem_capa,obra,volume_numero,volume_total');
    const livroPorId = {};
    (livrosRaw || []).forEach((l) => { if (l.id) livroPorId[l.id] = l; });

    // Livros do dia: soma sessões por livro, onde parou = maior página
    // final registrada no dia (sem página, cai para o acumulado do livro).
    const porLivro = {};
    let paginasDia = 0, minutosDia = 0;
    const lugaresMap = {};
    doDia.forEach((r) => {
      const paginas = Number(r.paginas_lidas) || 0;
      const minutos = Number(r.tempo) || 0;
      paginasDia += paginas; minutosDia += minutos;
      const nomeLocal = (r.local || '').toString().trim().replace(/\s+/g, ' ');
      if (nomeLocal) {
        const chaveLocal = _chaveLocal(nomeLocal);
        const exibicao = (_LOCAIS_APROXIMADOS[chaveLocal] || {}).nomeExibicao || nomeLocal;
        if (!lugaresMap[chaveLocal]) lugaresMap[chaveLocal] = { nome: exibicao, sessoes: 0, minutos: 0 };
        lugaresMap[chaveLocal].sessoes++;
        lugaresMap[chaveLocal].minutos += minutos;
      }
      if (!r.livro_id) return;
      if (!porLivro[r.livro_id]) {
        porLivro[r.livro_id] = { paginas: 0, minutos: 0, sessoes: 0, paginaFinal: 0 };
      }
      const item = porLivro[r.livro_id];
      item.paginas += paginas; item.minutos += minutos; item.sessoes++;
      item.paginaFinal = Math.max(item.paginaFinal, Number(r.pagina_final) || 0);
    });
    const livrosDia = Object.entries(porLivro)
      .filter(([id]) => livroPorId[id])
      .map(([id, s]) => {
        const l = livroPorId[id];
        const total = Number(l.numero_paginas) || 0;
        const parou = s.paginaFinal || Number(l.paginas_lidas) || 0;
        return {
          id, titulo: (l.titulo || '').toString().trim(),
          autor: (l.autor || '').toString().trim(),
          capa: l.url_capa || l.imagem_capa || '',
          status: l.status || '',
          paginas: s.paginas, minutos: s.minutos, sessoes: s.sessoes,
          paginaAtual: total ? Math.min(parou, total) : parou,
          totalPaginas: total,
          progresso: total ? Math.max(0, Math.min(100, Math.round((Math.min(parou, total) / total) * 100))) : null
        };
      })
      .sort((a, b) => (b.paginas - a.paginas) || (b.minutos - a.minutos));

    // Citação do dia: mesma leitura dupla da retrospectiva (tabela
    // `citacoes` + anotações categoria Citação), filtrada pela data.
    let citacao = null;
    {
      const normalizar = (v) => (v || '').toString().trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const candidatas = [];
      const montar = (c, texto) => {
        const l = c.livro_id ? livroPorId[c.livro_id] : null;
        candidatas.push({
          trecho: texto,
          pagina: (c.pagina || '').toString().trim(),
          livroTitulo: l ? (l.titulo || '').toString().trim() : '',
          autor: l ? (l.autor || '').toString().trim() : ''
        });
      };
      try {
        const citRaw = await todos('citacoes', 'id,livro_id,trecho,pagina,data');
        (citRaw || []).forEach((c) => {
          const texto = (c.trecho || '').toString().trim();
          if (texto && String(c.data || '').slice(0, 10) === chaveAlvo) montar(c, texto);
        });
      } catch (e) { console.warn('Citação do dia (tabela citacoes) não carregada:', e); }
      try {
        const anotRaw = await todos('anotacoes', 'id,livro_id,categoria,trecho,comentario,pagina,data');
        (anotRaw || []).forEach((a) => {
          if (normalizar(a.categoria) !== 'citacao') return;
          if (String(a.data || '').slice(0, 10) !== chaveAlvo) return;
          const texto = ((a.trecho || '').toString().trim()) || ((a.comentario || '').toString().trim());
          if (texto) montar(a, texto);
        });
      } catch (e) { console.warn('Citação do dia (anotações) não carregada:', e); }
      // Mais de uma no dia: a mais longa é a que o leitor parou para copiar.
      citacao = candidatas.sort((a, b) => b.trecho.length - a.trecho.length)[0] || null;
    }

    let metaPaginas = 30, metaMinutos = 0;
    try {
      const configs = await obterConfiguracoes();
      if (configs.cardDiaMetaPaginas !== undefined) metaPaginas = Math.max(0, Number(configs.cardDiaMetaPaginas) || 0);
      if (configs.cardDiaMetaMinutos !== undefined) metaMinutos = Math.max(0, Number(configs.cardDiaMetaMinutos) || 0);
    } catch (e) { console.warn('Meta do card do dia não carregada:', e); }

    let marca = '';
    try {
      const { data } = await sb.from('perfis').select('nome_app').maybeSingle();
      if (data && data.nome_app) marca = String(data.nome_app).trim();
    } catch (e) { /* marca cai para o padrão no front */ }

    return {
      data: chaveAlvo, ano, diaDoAno, totalDiasAno, marca,
      leuNoDia, paginasDia, minutosDia, sessoesDia: doDia.length,
      livrosDia, citacao,
      lugares: Object.values(lugaresMap).sort((a, b) => b.minutos - a.minutos),
      sequencia, sequenciaAnterior,
      paginasAno, minutosAno, diasLidosAno: diasComLeitura.size,
      diasComLeituraAno: Array.from(diasComLeitura).sort(),
      meta: { paginas: metaPaginas, minutos: metaMinutos }
    };
  }


  // Retrospectiva do mês (vídeo para stories, pedido do Eder em
  // 27/12/2026): mesmo espírito do resumo do ano, recortado por mês.
  // mes vai de 1 a 12. Só leitura, nada é gravado. Cena sem dado vem
  // null/vazia e simplesmente não entra no vídeo.
  // Páginas do mês: sessões do mês + livros legados sem sessão
  // concluídos no mês (mesma regra do ano, em granularidade mensal).
  // `paginas_extra` só tem o ano registrado, sem mês — não dá para
  // atribuir a um mês sem inventar, então fica fora do recorte mensal.
  async function obterResumoMes(ano, mes) {
    const hoje = new Date();
    ano = Number(ano) || hoje.getFullYear();
    mes = Math.max(1, Math.min(12, Number(mes) || (hoje.getMonth() + 1)));
    const nomesMeses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
      'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    const inicioMes = new Date(ano, mes - 1, 1);
    const fimMes = new Date(ano, mes, 0); // último dia do mês
    const anterior = mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
    const ehMesCorrente = ano === hoje.getFullYear() && mes === hoje.getMonth() + 1;
    const noMes = (d, a, m) => d && d.getFullYear() === a && d.getMonth() === m - 1;

    const sessRaw = await todos('sessoes',
      'data,tempo,paginas_lidas,livro_id,pagina_inicial,pagina_final,hora_inicio,local');
    const sessoesMesLocais = [];
    let minutosMes = 0, paginasViaSessoes = 0;
    let minutosAnterior = 0, paginasAnteriorSessoes = 0;
    const diasUnicos = new Set();
    const porLivroMes = {}; // livro_id -> { minutos, paginas, sessoes } no mês
    const porDiaMes = {}; // 'YYYY-MM-DD' -> { paginas, minutos, sessoes, porLivro }
    const sessoesPorLivro = {}; // livro_id -> sessões de todos os tempos
    const livrosComSessao = {};
    // Semanas do mês em faixas de dias (1–7, 8–14, 15–21, 22–28, 29–fim):
    // leitura direta no gráfico, sem semana parcial de calendário.
    const faixasSemana = [[1, 7], [8, 14], [15, 21], [22, 28], [29, fimMes.getDate()]]
      .filter(([ini]) => ini <= fimMes.getDate());
    const paginasPorSemana = faixasSemana.map(([ini, fim]) => ({
      rotulo: ini === fim ? String(ini) : ini + '–' + fim, paginas: 0
    }));
    (sessRaw || []).forEach((r) => {
      const d = r.data ? parseDataLocal(r.data) : null;
      if (!d || isNaN(d.getTime())) return;
      const tempo = Number(r.tempo) || 0, paginas = Number(r.paginas_lidas) || 0;
      if (r.livro_id) {
        livrosComSessao[r.livro_id] = true;
        if (!sessoesPorLivro[r.livro_id]) sessoesPorLivro[r.livro_id] = [];
        sessoesPorLivro[r.livro_id].push({
          data: d, hora: r.hora_inicio || '', tempo, paginas,
          paginaFinal: Number(r.pagina_final) || 0
        });
      }
      if (noMes(d, anterior.ano, anterior.mes)) {
        minutosAnterior += tempo;
        paginasAnteriorSessoes += paginas;
      }
      if (!noMes(d, ano, mes)) return;
      sessoesMesLocais.push(r);
      minutosMes += tempo;
      paginasViaSessoes += paginas;
      const chaveDia = formatDataLocal(d);
      diasUnicos.add(chaveDia);
      const faixa = faixasSemana.findIndex(([ini, fim]) => d.getDate() >= ini && d.getDate() <= fim);
      if (faixa >= 0) paginasPorSemana[faixa].paginas += paginas;
      if (!porDiaMes[chaveDia]) porDiaMes[chaveDia] = { paginas: 0, minutos: 0, sessoes: 0, porLivro: {} };
      porDiaMes[chaveDia].paginas += paginas;
      porDiaMes[chaveDia].minutos += tempo;
      porDiaMes[chaveDia].sessoes += 1;
      if (r.livro_id) {
        if (!porLivroMes[r.livro_id]) porLivroMes[r.livro_id] = { minutos: 0, paginas: 0, sessoes: 0 };
        porLivroMes[r.livro_id].minutos += tempo;
        porLivroMes[r.livro_id].paginas += paginas;
        porLivroMes[r.livro_id].sessoes += 1;
        const doDia = porDiaMes[chaveDia].porLivro;
        if (!doDia[r.livro_id]) doDia[r.livro_id] = { paginas: 0, minutos: 0 };
        doDia[r.livro_id].paginas += paginas;
        doDia[r.livro_id].minutos += tempo;
      }
    });
    Object.values(sessoesPorLivro).forEach((lista) => lista.sort((a, b) =>
      (a.data - b.data) || String(a.hora).localeCompare(String(b.hora))));
    const diasComLeitura = diasUnicos.size;
    const velocidadeMedia = minutosMes > 0
      ? Math.round((paginasViaSessoes / (minutosMes / 60)) * 10) / 10 : 0;

    // Maior sequência de dias seguidos com leitura dentro do mês
    // (não estende para o mês vizinho: é a sequência daquele mês).
    const diasOrdenados = Array.from(diasUnicos).sort();
    let maiorSequencia = diasOrdenados.length ? 1 : 0, sequenciaAtual = maiorSequencia;
    for (let i = 1; i < diasOrdenados.length; i++) {
      const diff = Math.round((parseDataLocal(diasOrdenados[i]) - parseDataLocal(diasOrdenados[i - 1])) / 86400000);
      sequenciaAtual = diff === 1 ? sequenciaAtual + 1 : 1;
      if (sequenciaAtual > maiorSequencia) maiorSequencia = sequenciaAtual;
    }

    const livrosRaw = await todos('livros',
      'id,titulo,status,data_inicio,data_termino,genero,subgenero,autor,editora,numero_paginas,paginas_lidas,paginas_anos_anteriores,nota,nota_escrita,nota_historia_conteudo,nota_impacto_pessoal,favorito,url_capa,imagem_capa,obra,volume_numero,volume_total');
    const livroPorId = {};
    (livrosRaw || []).forEach((l) => { if (l.id) livroPorId[l.id] = l; });

    // Páginas legadas: livro finalizado sem nenhuma sessão conta as
    // páginas no mês do término (igual ao ano). Mês anterior idem,
    // para a comparação ser da mesma régua.
    const paginasLegadasNoMes = (a, m) => (livrosRaw || []).reduce((soma, l) => {
      if (livrosComSessao[l.id] || l.status !== 'Finalizado') return soma;
      const termino = l.data_termino ? parseDataLocal(l.data_termino) : null;
      if (!noMes(termino, a, m)) return soma;
      const pagBase = Number(l.paginas_anos_anteriores) || 0;
      const pagLivro = Math.max(0,
        Math.max(Number(l.paginas_lidas) || 0, Number(l.numero_paginas) || 0) - pagBase);
      return soma + pagLivro;
    }, 0);
    const paginasLidas = paginasViaSessoes + paginasLegadasNoMes(ano, mes);
    const paginasAnterior = paginasAnteriorSessoes + paginasLegadasNoMes(anterior.ano, anterior.mes);

    const generosCont = {}, autoresCont = {};
    const concluidosMes = _concluidosColapsados(livrosRaw, await _ciclosPorLivro())
      .filter((l) => noMes(l.dataTermino, ano, mes))
      .sort((a, b) => a.dataTermino - b.dataTermino);
    concluidosMes.forEach((l) => {
      const genero = _normalizarGenero(l.genero);
      const autor = (l.autor || '').toString().trim();
      if (genero) generosCont[genero] = (generosCont[genero] || 0) + 1;
      if (autor) autoresCont[autor] = (autoresCont[autor] || 0) + 1;
    });
    // Empate no topo mostra todos, como no ano (pedido do Eder).
    const topoComEmpate = (cont) => {
      const entradas = Object.entries(cont);
      if (!entradas.length) return null;
      const maior = Math.max(...entradas.map(([, n]) => n));
      const empatados = entradas.filter(([, n]) => n === maior).map(([nome]) => nome)
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
      return { nome: empatados[0], count: maior, empatados };
    };
    const generoTop = topoComEmpate(generosCont);
    const autorTop = topoComEmpate(autoresCont);

    const resumoLivro = (l) => l ? {
      titulo: l.titulo, autor: l.autor, capa: l.capa || '', numPag: l.numPag,
      nota: l.nota, notaEscrita: l.notaEscrita ?? null,
      notaHistoriaConteudo: l.notaHistoriaConteudo ?? null,
      notaImpactoPessoal: l.notaImpactoPessoal ?? null, favorito: !!l.favorito,
      dataTermino: l.dataTermino ? formatDataLocal(l.dataTermino) : null
    } : null;
    // Livro do mês: maior nota geral válida (> 0); nota 0/null/vazia é
    // ausência de avaliação e nunca disputa. Empate decide favorito,
    // depois o maior em páginas. Sem nenhum avaliado, não há vencedor.
    const comNota = concluidosMes.filter((l) => Number.isFinite(Number(l.nota)) && Number(l.nota) > 0);
    const livroDoMes = comNota.length ? comNota.slice().sort((a, b) =>
      (b.nota - a.nota) || ((b.favorito ? 1 : 0) - (a.favorito ? 1 : 0)) || (b.numPag - a.numPag))[0] : null;
    const livrosDoMesEmpatados = livroDoMes
      ? comNota.filter((l) => Number(l.nota) === Number(livroDoMes.nota)).map(resumoLivro) : [];

    const grupoDoLivro = (l) => {
      if (!l) return null;
      const volume = _ehVolume(l);
      return {
        chave: volume ? 'obra:' + _chaveObra(l) : 'livro:' + l.id,
        titulo: (volume ? (l.obra || l.titulo) : l.titulo || '').toString().trim(),
        autor: (l.autor || '').toString().trim(),
        capa: l.url_capa || l.imagem_capa || ''
      };
    };
    // Livro que mais ocupou o mês: mais horas de sessão, somando os
    // volumes da mesma obra; vale também livro ainda em andamento.
    let livroMaisTempo = null;
    {
      const grupos = {};
      Object.entries(porLivroMes).forEach(([livroId, s]) => {
        const grupo = grupoDoLivro(livroPorId[livroId]);
        if (!grupo || !(s.minutos > 0)) return;
        if (!grupos[grupo.chave]) {
          grupos[grupo.chave] = { ...grupo, minutos: 0, paginas: 0, sessoes: 0, capaMinutos: -1 };
        }
        const g = grupos[grupo.chave];
        g.minutos += s.minutos;
        g.paginas += s.paginas;
        g.sessoes += s.sessoes;
        if (grupo.capa && s.minutos > g.capaMinutos) { g.capa = grupo.capa; g.capaMinutos = s.minutos; }
      });
      const melhor = Object.values(grupos).sort((a, b) =>
        (b.minutos - a.minutos) || (b.paginas - a.paginas))[0];
      if (melhor) {
        livroMaisTempo = {
          titulo: melhor.titulo, autor: melhor.autor, capa: melhor.capa || '',
          minutos: melhor.minutos, horas: Math.round((melhor.minutos / 60) * 10) / 10,
          paginas: melhor.paginas, sessoes: melhor.sessoes
        };
      }
    }
    let diaRecorde = null;
    {
      const melhorDia = Object.entries(porDiaMes)
        .filter(([, dia]) => dia.paginas > 0)
        .sort((a, b) => (b[1].paginas - a[1].paginas) || (b[1].minutos - a[1].minutos))[0];
      if (melhorDia) {
        const [data, dia] = melhorDia;
        const predominante = Object.entries(dia.porLivro)
          .filter(([livroId, s]) => s.paginas > 0 && livroPorId[livroId])
          .sort((a, b) => (b[1].paginas - a[1].paginas) || (b[1].minutos - a[1].minutos))[0];
        let livroDoDia = null;
        if (predominante) {
          const grupo = grupoDoLivro(livroPorId[predominante[0]]);
          if (grupo) {
            livroDoDia = {
              titulo: grupo.titulo, autor: grupo.autor, capa: grupo.capa,
              paginas: predominante[1].paginas, minutos: predominante[1].minutos
            };
          }
        }
        diaRecorde = {
          data, paginas: dia.paginas, minutos: dia.minutos,
          sessoes: dia.sessoes, livro: livroDoDia
        };
      }
    }

    // Livro atual / "Lendo agora" (pedido explícito do Eder): cena
    // própria com progresso. No mês corrente vale o status de agora
    // (Lendo/Relendo; Pausado só se teve sessão no mês). Num mês
    // antigo, reconstrói o fechamento daquele mês a partir das
    // sessões: página final da última sessão até o fim do mês,
    // páginas avançadas no mês e se já tinha terminado até lá.
    // Sem sessão que sustente a página de um mês antigo, a página
    // vem null (a cena mostra o livro sem inventar progresso).
    const livrosAtuais = [];
    (livrosRaw || []).forEach((l) => {
      const sessoes = sessoesPorLivro[l.id] || [];
      const ateFim = sessoes.filter((s) => s.data <= fimMes);
      const noMesLista = sessoes.filter((s) => noMes(s.data, ano, mes));
      const paginasNoMes = noMesLista.reduce((soma, s) => soma + s.paginas, 0);
      const ultimaAteFim = ateFim.length ? ateFim[ateFim.length - 1] : null;
      const dataInicio = l.data_inicio ? parseDataLocal(l.data_inicio) : null;
      const dataTermino = l.data_termino ? parseDataLocal(l.data_termino) : null;
      const status = (l.status || '').toString().trim();
      const totalPaginas = Number(l.numero_paginas) || 0;

      // Releitura depois de um término antigo: sessões posteriores ao
      // término provam um ciclo novo em andamento.
      const relendoAposTermino = dataTermino && ultimaAteFim &&
        ultimaAteFim.data > dataTermino && (status === 'Lendo' || status === 'Relendo');
      const sessoesDoCiclo = relendoAposTermino
        ? ateFim.filter((s) => s.data > dataTermino) : ateFim;
      let paginaSessao = null;
      for (let i = sessoesDoCiclo.length - 1; i >= 0; i--) {
        if (sessoesDoCiclo[i].paginaFinal > 0) { paginaSessao = sessoesDoCiclo[i].paginaFinal; break; }
      }
      if (paginaSessao === null && sessoesDoCiclo.length) {
        // Sessões sem página final registrada: posição estimada pela
        // soma do que foi lido até o fechamento (+ anos anteriores).
        paginaSessao = (Number(l.paginas_anos_anteriores) || 0) +
          sessoesDoCiclo.reduce((soma, s) => soma + s.paginas, 0);
        if (!(paginaSessao > 0)) paginaSessao = null;
      }

      let incluir = false;
      let paginaAtual = null;
      if (ehMesCorrente) {
        incluir = status === 'Lendo' || status === 'Relendo' ||
          (status === 'Pausado' && noMesLista.length > 0);
        paginaAtual = paginaSessao !== null ? paginaSessao : (Number(l.paginas_lidas) || 0);
      } else {
        const evidenciaAteFim = ateFim.length > 0 ||
          (dataInicio && !isNaN(dataInicio.getTime()) && dataInicio <= fimMes);
        const terminadoAteFim = !relendoAposTermino && (
          (dataTermino && !isNaN(dataTermino.getTime()) && dataTermino <= fimMes) ||
          (status === 'Finalizado' && !dataTermino && totalPaginas > 0 &&
            paginaSessao !== null && paginaSessao >= totalPaginas));
        const abandonadoAteFim = status === 'Abandonado' &&
          !(dataTermino && !isNaN(dataTermino.getTime()) && dataTermino > fimMes);
        const segueDepois = status === 'Lendo' || status === 'Relendo' ||
          (dataTermino && !isNaN(dataTermino.getTime()) && dataTermino > fimMes) ||
          (status === 'Pausado' && noMesLista.length > 0);
        incluir = evidenciaAteFim && !terminadoAteFim && !abandonadoAteFim &&
          (noMesLista.length > 0 || segueDepois);
        paginaAtual = paginaSessao; // null = sem como reconstruir
      }
      if (!incluir) return;
      if (totalPaginas > 0 && paginaAtual !== null) {
        paginaAtual = Math.max(0, Math.min(paginaAtual, totalPaginas));
      }
      livrosAtuais.push({
        titulo: (l.titulo || '').toString().trim(),
        autor: (l.autor || '').toString().trim(),
        capa: l.url_capa || l.imagem_capa || '',
        status,
        obra: _ehVolume(l) ? (l.obra || '').toString().trim() : '',
        volumeNumero: _ehVolume(l) ? (Number(l.volume_numero) || null) : null,
        volumeTotal: _ehVolume(l) ? (Number(l.volume_total) || null) : null,
        paginaAtual,
        totalPaginas: totalPaginas || null,
        percentual: (totalPaginas > 0 && paginaAtual !== null)
          ? Math.round((paginaAtual / totalPaginas) * 1000) / 10 : null,
        paginasNoMes,
        faltam: (totalPaginas > 0 && paginaAtual !== null)
          ? Math.max(0, totalPaginas - paginaAtual) : null,
        ultimaSessao: ultimaAteFim ? formatDataLocal(ultimaAteFim.data) : null,
        _ultimaSessaoMs: ultimaAteFim ? ultimaAteFim.data.getTime() : 0
      });
    });
    // Destaque: leitura mais recente primeiro.
    livrosAtuais.sort((a, b) => (b._ultimaSessaoMs - a._ultimaSessaoMs) ||
      (b.paginasNoMes - a.paginasNoMes) ||
      a.titulo.localeCompare(b.titulo, 'pt-BR'));
    livrosAtuais.forEach((l) => { delete l._ultimaSessaoMs; });

    // Citações das duas fontes (tabela citacoes + anotações categoria
    // "Citação"), sem duplicar — igual ao ano; as do mês primeiro.
    let citacoes = [];
    {
      const normalizar = (v) => (v || '').toString().trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const montar = (c, id, texto, comentario) => {
        const grupo = c.livro_id ? grupoDoLivro(livroPorId[c.livro_id]) : null;
        const d = c.data ? parseDataLocal(c.data) : null;
        const dataValida = d && !isNaN(d.getTime()) ? d : null;
        return {
          id,
          trecho: texto,
          pagina: (c.pagina || '').toString().trim(),
          comentario: comentario || '',
          data: dataValida ? formatDataLocal(dataValida) : '',
          ano: dataValida ? dataValida.getFullYear() : null,
          mes: dataValida ? dataValida.getMonth() + 1 : null,
          livroTitulo: grupo ? grupo.titulo : '',
          autor: grupo ? grupo.autor : '',
          capa: grupo ? grupo.capa : ''
        };
      };
      const coletadas = [];
      try {
        const citRaw = await todos('citacoes', 'id,livro_id,trecho,pagina,comentario,data');
        (citRaw || []).forEach((c) => {
          const texto = (c.trecho || '').toString().trim();
          if (texto) coletadas.push(montar(c, c.id, texto, (c.comentario || '').toString().trim()));
        });
      } catch (e) { console.warn('Citações (tabela citacoes) não carregadas:', e); }
      try {
        const anotRaw = await todos('anotacoes', 'id,livro_id,categoria,trecho,pagina,comentario,data');
        (anotRaw || []).forEach((a) => {
          if (normalizar(a.categoria) !== 'citacao') return;
          const trecho = (a.trecho || '').toString().trim();
          const comentario = (a.comentario || '').toString().trim();
          const texto = trecho || comentario;
          if (texto) coletadas.push(montar(a, 'anot-' + a.id, texto, trecho ? comentario : ''));
        });
      } catch (e) { console.warn('Citações (anotações) não carregadas:', e); }
      const vistas = new Set();
      citacoes = coletadas
        .filter((c) => {
          const chave = normalizar(c.livroTitulo) + '|' + normalizar(c.trecho);
          if (vistas.has(chave)) return false;
          vistas.add(chave);
          return true;
        })
        .sort((a, b) => (((b.ano === ano && b.mes === mes) ? 1 : 0) -
          ((a.ano === ano && a.mes === mes) ? 1 : 0)) ||
          String(b.data).localeCompare(String(a.data)));
    }

    // Conquistas desbloqueadas no mês (pela data registrada).
    let conquistas = null;
    try {
      const obtidas = await todos('conquistas', 'nome,descricao,data_conquistada');
      const doMes = (obtidas || []).filter((c) => {
        const d = c.data_conquistada ? new Date(c.data_conquistada) : null;
        return d && !isNaN(d.getTime()) && noMes(d, ano, mes);
      });
      if (doMes.length) {
        const maxPorMetrica = {};
        CATALOGO_CONQUISTAS.forEach((c) => {
          maxPorMetrica[c.metrica] = Math.max(maxPorMetrica[c.metrica] || 0, c.meta);
        });
        const porNome = {};
        CATALOGO_CONQUISTAS.forEach((c) => { porNome[c.nome] = c; });
        const destaque = doMes.slice().sort((a, b) => {
          const ca = porNome[a.nome], cb = porNome[b.nome];
          const ra = ca ? ca.meta / (maxPorMetrica[ca.metrica] || ca.meta) : 0;
          const rb = cb ? cb.meta / (maxPorMetrica[cb.metrica] || cb.meta) : 0;
          return (rb - ra) || ((cb ? cb.meta : 0) - (ca ? ca.meta : 0));
        })[0];
        conquistas = {
          noMes: doMes.length,
          total: (obtidas || []).length,
          catalogo: CATALOGO_CONQUISTAS.length,
          destaque: destaque ? { nome: destaque.nome, descricao: destaque.descricao || '' } : null
        };
      }
    } catch (e) { console.warn('Conquistas da retrospectiva do mês não carregadas:', e); }

    // Nome e marca: mesma derivação do resumo do ano.
    let nomeLeitor = '', marca = '';
    try {
      const { data } = await sb.auth.getSession();
      const usuario = data && data.session ? data.session.user : null;
      const meta = usuario ? (usuario.user_metadata || {}) : {};
      nomeLeitor = (meta.full_name || meta.name || meta.display_name || '').toString().trim();
      if (!nomeLeitor && usuario && usuario.email) {
        const local = String(usuario.email).split('@')[0];
        const partes = local.split(/[._-]+/).filter((p) => /^[a-zà-ÿ]{2,}$/i.test(p));
        const genericos = ['contato', 'admin', 'administrador', 'usuario', 'leitor', 'biblioteca'];
        if (partes.length && !genericos.includes(partes[0].toLowerCase())) {
          nomeLeitor = partes.map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ');
        }
      }
    } catch (e) { /* sem nome, o modal pede e lembra no aparelho */ }
    try {
      const { data } = await sb.from('perfis').select('nome_app').maybeSingle();
      if (data && data.nome_app) marca = String(data.nome_app).trim();
    } catch (e) { /* marca cai para o título da página no front */ }

    const locaisLeitura = _locaisRetrospectiva(sessoesMesLocais, await _configsParaLocais());
    return {
      periodo: 'mes', ano, mes, nomeMes: nomesMeses[mes - 1],
      rotuloPeriodo: nomesMeses[mes - 1] + ' de ' + ano,
      nomeLeitor, marca,
      livrosFinalizados: concluidosMes.length, paginasLidas,
      horasLidas: (minutosMes / 60).toFixed(1), minutosMes, diasComLeitura,
      velocidadeMedia,
      mediaPaginasPorDiaLeitura: diasComLeitura > 0
        ? Math.round((paginasLidas / diasComLeitura) * 10) / 10 : 0,
      generoTop, autorTop, citacoes,
      capas: concluidosMes.flatMap((l) => (l.capas && l.capas.length)
        ? l.capas.map((c) => ({ titulo: c.titulo || l.titulo, autor: l.autor || '', capa: c.capa || '' }))
        : [{ titulo: l.titulo, autor: l.autor || '', capa: l.capa || '' }]),
      livroDoMes: resumoLivro(livroDoMes), livrosDoMesEmpatados,
      livroMaisTempo, diaRecorde, livrosAtuais, locaisLeitura,
      ritmo: { paginasPorSemana, maiorSequencia },
      comparacao: {
        nomeMesAnterior: nomesMeses[anterior.mes - 1],
        anoAnterior: anterior.ano, mesAnterior: anterior.mes,
        paginasAnterior, minutosAnterior,
        horasAnterior: Math.round((minutosAnterior / 60) * 10) / 10,
        diferencaPaginas: paginasLidas - paginasAnterior,
        diferencaMinutos: minutosMes - minutosAnterior
      },
      conquistas
    };
  }

  async function obterHeatmapRecente(dias) {
    dias = Number(dias) || 70;
    const data = await todos('sessoes', 'data,paginas_lidas');
    const paginasPorDia = {};
    data.forEach((r) => {
      const d = r.data ? parseDataLocal(r.data) : null;
      if (d && !isNaN(d.getTime())) { const key = d.toDateString(); paginasPorDia[key] = (paginasPorDia[key] || 0) + (Number(r.paginas_lidas) || 0); }
    });
    const resultado = []; const hoje = new Date();
    for (let k = dias - 1; k >= 0; k--) {
      const dia = new Date(hoje); dia.setDate(dia.getDate() - k);
      resultado.push({ data: formatDataLocal(dia), paginas: paginasPorDia[dia.toDateString()] || 0 });
    }
    return resultado;
  }

  // Heatmap mensal (Dashboard): igual ao "heatmap" retornado por
  // obterEstatisticas, mas isolado numa função leve — evita recalcular
  // todas as outras estatísticas (gêneros, autores, velocidade etc.) só
  // pra desenhar o mapa de calor no Dashboard.
  async function obterHeatmapAno(ano) {
    ano = Number(ano) || new Date().getFullYear();
    const inicioAno = new Date(ano, 0, 1);
    const fimAno = new Date(ano, 11, 31, 23, 59, 59);
    const data = await todos('sessoes', 'data,paginas_lidas');
    const paginasPorDia = {};
    data.forEach((r) => {
      const d = r.data ? parseDataLocal(r.data) : null;
      if (d && !isNaN(d.getTime()) && d >= inicioAno && d <= fimAno) {
        const key = d.toDateString();
        paginasPorDia[key] = (paginasPorDia[key] || 0) + (Number(r.paginas_lidas) || 0);
      }
    });
    const heatmap = [];
    const diasNoAno = (ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0)) ? 366 : 365;
    for (let h = diasNoAno - 1; h >= 0; h--) {
      const diaHeat = new Date(fimAno); diaHeat.setHours(0, 0, 0, 0); diaHeat.setDate(diaHeat.getDate() - h);
      heatmap.push({ data: formatDataLocal(diaHeat), paginas: paginasPorDia[diaHeat.toDateString()] || 0 });
    }
    return { ano, heatmap };
  }

  // ========== PERCEPÇÕES (insights em cartões) ==========
  // Cada cartão nasce de dado real do usuário; sem dado suficiente, o
  // cartão simplesmente não aparece. Formato: { icone, titulo, valor,
  // texto, acao: { pagina, rotulo } | null }.
  async function obterPercepcoes() {
    const [livros, sessRaw, obras] = await Promise.all([
      todos('livros'),
      todos('sessoes', 'data,tempo,paginas_lidas,livro_id,hora_inicio'),
      todos('obras', 'livro_origem_id,ano_primeira_publicacao,idioma_original').catch(() => [])
    ]);
    const ciclos = await _ciclosPorLivro();
    const concluidos = _concluidosColapsados(livros, ciclos);
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const fmt = (n) => Math.round(n).toLocaleString('pt-BR');
    const cartoes = [];
    const sessoes = (sessRaw || []).map((s) => ({
      data: s.data ? parseDataLocal(s.data) : null, tempo: Number(s.tempo) || 0,
      paginas: Number(s.paginas_lidas) || 0, livroID: s.livro_id || '',
      minutosInicio: _paraMinutosDoDia(s.hora_inicio), temHora: !!s.hora_inicio
    })).filter((s) => s.data && !isNaN(s.data.getTime()));
    const paginasEntre = (inicio, fim) => sessoes
      .filter((s) => s.data >= inicio && s.data < fim)
      .reduce((soma, s) => soma + s.paginas, 0);
    const diasAtras = (n) => { const d = new Date(hoje); d.setDate(d.getDate() - n); return d; };

    // Ritmo recente × ritmo anterior
    const pag30 = paginasEntre(diasAtras(30), diasAtras(-1));
    const pag30Ant = paginasEntre(diasAtras(60), diasAtras(30));
    if (pag30 > 0) {
      const porDia = pag30 / 30;
      let texto = `Nos últimos 30 dias você leu ${fmt(pag30)} páginas — média de ${porDia.toFixed(1).replace('.', ',')} por dia.`;
      if (pag30Ant > 0) {
        const variacao = Math.round(((pag30 - pag30Ant) / pag30Ant) * 100);
        texto += variacao === 0
          ? ' Mesmo ritmo dos 30 dias anteriores.'
          : ` ${variacao > 0 ? '▲' : '▼'} ${Math.abs(variacao)}% em relação aos 30 dias anteriores (${fmt(pag30Ant)} páginas).`;
      }
      cartoes.push({ icone: 'fa-gauge-high', titulo: 'Seu ritmo agora', valor: `${porDia.toFixed(1).replace('.', ',')} pág/dia`, texto, acao: null });
    }

    // Previsão de término do livro atual (ritmo dos últimos 28 dias)
    const lendo = livros.filter((l) => l.status === 'Lendo' || l.status === 'Relendo');
    const pag28 = paginasEntre(diasAtras(28), diasAtras(-1));
    const ritmoDia = pag28 > 0 ? pag28 / 28 : 0;
    if (lendo.length > 0 && ritmoDia > 0) {
      const atual = lendo.slice().sort((a, b) =>
        (Number(b.paginas_lidas) || 0) - (Number(a.paginas_lidas) || 0))[0];
      const restantes = (Number(atual.numero_paginas) || 0) - (Number(atual.paginas_lidas) || 0);
      if (restantes > 0) {
        const dias = Math.ceil(restantes / ritmoDia);
        const dataPrev = diasAtras(-dias);
        cartoes.push({
          icone: 'fa-flag-checkered', titulo: 'Previsão de término',
          valor: dataPrev.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }),
          texto: `Faltam ${fmt(restantes)} páginas de “${atual.titulo}”. Mantendo o ritmo dos últimos 28 dias, você termina em cerca de ${dias} ${dias === 1 ? 'dia' : 'dias'}.`,
          acao: { pagina: 'biblioteca', rotulo: 'Ver na biblioteca' }
        });
      }
    }

    // Fila "Quero ler" no ritmo atual
    const fila = livros.filter((l) => l.status === 'Quero ler');
    const paginasFila = fila.reduce((soma, l) => soma + (Number(l.numero_paginas) || 0), 0);
    if (fila.length > 0 && paginasFila > 0 && ritmoDia > 0) {
      const meses = (paginasFila / ritmoDia) / 30;
      cartoes.push({
        icone: 'fa-list-ol', titulo: 'Sua fila de leitura',
        valor: `${fila.length} ${fila.length === 1 ? 'livro' : 'livros'}`,
        texto: `São ${fmt(paginasFila)} páginas esperando. No seu ritmo atual, é leitura para cerca de ${meses < 1 ? 'menos de um mês' : meses.toFixed(1).replace('.', ',') + ' meses'} — sem contar o que entrar na fila.`,
        acao: { pagina: 'biblioteca', rotulo: 'Ver a fila' }
      });
    }

    // Comparativo ano a ano (mesmo período)
    const anoAtual = hoje.getFullYear();
    const concluidosAno = concluidos.filter((c) => c.dataTermino && c.dataTermino.getFullYear() === anoAtual).length;
    const limiteAnoPassado = new Date(anoAtual - 1, hoje.getMonth(), hoje.getDate());
    const concluidosAnoPassado = concluidos.filter((c) =>
      c.dataTermino && c.dataTermino.getFullYear() === anoAtual - 1 && c.dataTermino <= limiteAnoPassado).length;
    if (concluidosAno > 0 || concluidosAnoPassado > 0) {
      const diferenca = concluidosAno - concluidosAnoPassado;
      cartoes.push({
        icone: 'fa-scale-balanced', titulo: `${anoAtual} × ${anoAtual - 1}`,
        valor: `${concluidosAno} × ${concluidosAnoPassado}`,
        texto: diferenca === 0
          ? `Você está empatado com o ano passado nesta altura do ano: ${concluidosAno} livros finalizados.`
          : `Nesta altura de ${anoAtual - 1} você tinha finalizado ${concluidosAnoPassado}; agora são ${concluidosAno} — ${Math.abs(diferenca)} ${diferenca > 0 ? 'a mais' : 'a menos'}.`,
        acao: null
      });
    }

    // Mês atual × mês anterior (páginas)
    const inicioMes = new Date(anoAtual, hoje.getMonth(), 1);
    const inicioMesAnt = new Date(anoAtual, hoje.getMonth() - 1, 1);
    const pagMes = paginasEntre(inicioMes, diasAtras(-1));
    const pagMesAntMesmoDia = paginasEntre(inicioMesAnt, new Date(anoAtual, hoje.getMonth() - 1, hoje.getDate() + 1));
    if (pagMes > 0 && pagMesAntMesmoDia > 0) {
      const variacao = Math.round(((pagMes - pagMesAntMesmoDia) / pagMesAntMesmoDia) * 100);
      cartoes.push({
        icone: 'fa-calendar-day', titulo: 'Este mês × mês passado',
        valor: `${fmt(pagMes)} páginas`,
        texto: `Até o dia ${hoje.getDate()} do mês passado eram ${fmt(pagMesAntMesmoDia)} páginas — você está ${variacao === 0 ? 'no mesmo ritmo' : (variacao > 0 ? variacao + '% acima' : Math.abs(variacao) + '% abaixo')}.`,
        acao: null
      });
    }

    // Autor, gênero e século dominantes entre os finalizados
    const finalizadosRaw = livros.filter((l) => l.status === 'Finalizado');
    const dominante = (valores) => {
      const cont = {};
      valores.forEach((v) => { const chave = (v || '').toString().trim(); if (chave) cont[chave] = (cont[chave] || 0) + 1; });
      const ordenado = Object.entries(cont).sort((a, b) => b[1] - a[1]);
      return ordenado.length ? { nome: ordenado[0][0], total: ordenado[0][1], distintos: ordenado.length } : null;
    };
    const autorTop = dominante(finalizadosRaw.map((l) => l.autor));
    if (autorTop && autorTop.total >= 2) {
      cartoes.push({
        icone: 'fa-pen-nib', titulo: 'Autor mais lido',
        valor: autorTop.nome,
        texto: `${autorTop.total} dos seus ${finalizadosRaw.length} livros finalizados são dele(a) — ${Math.round((autorTop.total / finalizadosRaw.length) * 100)}% das suas leituras, entre ${autorTop.distintos} autores diferentes.`,
        acao: null
      });
    }
    const generoTop = dominante(finalizadosRaw.map((l) => _normalizarGenero(l.genero)));
    if (generoTop) {
      const generosNaBiblioteca = new Set(livros.map((l) => _normalizarGenero(l.genero)).filter(Boolean));
      const generosLidos = new Set(finalizadosRaw.map((l) => _normalizarGenero(l.genero)).filter(Boolean));
      const naoLidos = Array.from(generosNaBiblioteca).filter((g) => !generosLidos.has(g));
      cartoes.push({
        icone: 'fa-shapes', titulo: 'Gênero dominante',
        valor: generoTop.nome,
        texto: `${generoTop.total} livros finalizados (${Math.round((generoTop.total / Math.max(1, finalizadosRaw.length)) * 100)}%).` +
          (naoLidos.length ? ` Na estante, ainda sem nenhum finalizado: ${naoLidos.slice(0, 3).join(', ')}.` : ''),
        acao: null
      });
    }
    const obraPorLivro = {};
    (obras || []).forEach((o) => { if (o.livro_origem_id) obraPorLivro[o.livro_origem_id] = o; });
    const seculoDe = (anoPub) => anoPub > 0 ? Math.ceil(anoPub / 100) : -Math.ceil(Math.abs(anoPub) / 100);
    const seculosLidos = finalizadosRaw
      .map((l) => Number((obraPorLivro[l.id] || {}).ano_primeira_publicacao) || 0)
      .filter((a) => a !== 0).map(seculoDe);
    if (seculosLidos.length >= 3) {
      const top = dominante(seculosLidos.map(String));
      const rotuloSeculo = (s) => {
        const n = Number(s);
        const romanos = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI', 7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X', 11: 'XI', 12: 'XII', 13: 'XIII', 14: 'XIV', 15: 'XV', 16: 'XVI', 17: 'XVII', 18: 'XVIII', 19: 'XIX', 20: 'XX', 21: 'XXI' };
        return 'século ' + (romanos[Math.abs(n)] || Math.abs(n)) + (n < 0 ? ' a.C.' : '');
      };
      cartoes.push({
        icone: 'fa-hourglass-half', titulo: 'Século mais presente',
        valor: rotuloSeculo(top.nome),
        texto: `${top.total} dos livros que você finalizou foram publicados originalmente nesse século. No total, suas leituras atravessam ${top.distintos} séculos.`,
        acao: null
      });
    }

    // Tempo típico por livro e por sessão
    const duracoes = finalizadosRaw
      .filter((l) => l.data_inicio && l.data_termino)
      .map((l) => Math.round((parseDataLocal(l.data_termino) - parseDataLocal(l.data_inicio)) / 86400000))
      .filter((d) => d >= 0).sort((a, b) => a - b);
    if (duracoes.length >= 3) {
      const mediana = duracoes[Math.floor(duracoes.length / 2)];
      cartoes.push({
        icone: 'fa-stopwatch', titulo: 'Tempo típico por livro',
        valor: `${mediana} ${mediana === 1 ? 'dia' : 'dias'}`,
        texto: `Metade dos seus livros finalizados levou até ${mediana} dias do início ao fim (mediana de ${duracoes.length} livros com datas registradas).`,
        acao: null
      });
    }
    const sessoesComTempo = sessoes.filter((s) => s.tempo > 0);
    if (sessoesComTempo.length >= 5) {
      const tempoMedio = sessoesComTempo.reduce((soma, s) => soma + s.tempo, 0) / sessoesComTempo.length;
      const pagMedia = sessoesComTempo.reduce((soma, s) => soma + s.paginas, 0) / sessoesComTempo.length;
      cartoes.push({
        icone: 'fa-coffee', titulo: 'Sua sessão típica',
        valor: `${Math.round(tempoMedio)} min`,
        texto: `Em média, cada sessão rende ${pagMedia.toFixed(1).replace('.', ',')} páginas em ${Math.round(tempoMedio)} minutos (${sessoesComTempo.length} sessões registradas).`,
        acao: null
      });
    }

    // Dia da semana e horário de pico
    if (sessoes.length >= 10) {
      const nomesDias = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
      const pagPorDiaSemana = [0, 0, 0, 0, 0, 0, 0];
      sessoes.forEach((s) => { pagPorDiaSemana[s.data.getDay()] += s.paginas; });
      const melhorDia = pagPorDiaSemana.indexOf(Math.max(...pagPorDiaSemana));
      const comHora = sessoes.filter((s) => s.temHora);
      let textoHorario = '';
      if (comHora.length >= 10) {
        const periodos = { 'de manhã': 0, 'à tarde': 0, 'à noite': 0, 'de madrugada': 0 };
        comHora.forEach((s) => {
          const h = s.minutosInicio / 60;
          if (h >= 5 && h < 12) periodos['de manhã'] += s.paginas;
          else if (h >= 12 && h < 18) periodos['à tarde'] += s.paginas;
          else if (h >= 18) periodos['à noite'] += s.paginas;
          else periodos['de madrugada'] += s.paginas;
        });
        const melhorPeriodo = Object.entries(periodos).sort((a, b) => b[1] - a[1])[0];
        if (melhorPeriodo[1] > 0) textoHorario = ` E o seu horário de pico é ${melhorPeriodo[0]}.`;
      }
      cartoes.push({
        icone: 'fa-calendar-week', titulo: 'Quando você mais lê',
        valor: nomesDias[melhorDia],
        texto: `${fmt(pagPorDiaSemana[melhorDia])} páginas lidas em ${nomesDias[melhorDia]}s, mais que em qualquer outro dia da semana.${textoHorario}`,
        acao: null
      });
    }

    // Série/coleção mais avançada e próximo da fila
    const colecoes = _estatisticasColecoes(livros, await _vinculosColecoes())
      .filter((c) => c.total > 1 && c.lidos > 0 && c.lidos < c.total)
      .sort((a, b) => (b.lidos / b.total) - (a.lidos / a.total));
    if (colecoes.length > 0) {
      const c = colecoes[0];
      cartoes.push({
        icone: 'fa-layer-group', titulo: 'Série mais avançada',
        valor: `${c.lidos} de ${c.total}`,
        texto: `“${c.nome}” está a ${c.total - c.lidos} ${c.total - c.lidos === 1 ? 'livro' : 'livros'} do fim.` +
          (c.proximo ? ` O próximo é ${c.proximo.numero ? 'o nº ' + c.proximo.numero + ', ' : ''}“${c.proximo.titulo}”.` : ''),
        acao: { pagina: 'biblioteca', rotulo: 'Ver na biblioteca' }
      });
    }

    // Catalogação pendente
    const semIsbn = livros.filter((l) => !l.isbn).length;
    const semCapa = livros.filter((l) => !(l.url_capa || l.imagem_capa)).length;
    const semAnoOriginal = livros.filter((l) => !Number((obraPorLivro[l.id] || {}).ano_primeira_publicacao)).length;
    if (livros.length > 0 && (semIsbn > 0 || semCapa > 0 || semAnoOriginal > 0)) {
      const partes = [];
      if (semIsbn) partes.push(`${semIsbn} sem ISBN`);
      if (semCapa) partes.push(`${semCapa} sem capa`);
      if (semAnoOriginal) partes.push(`${semAnoOriginal} sem ano de primeira publicação`);
      cartoes.push({
        icone: 'fa-clipboard-check', titulo: 'Catalogação pendente',
        valor: `${semIsbn + semCapa + semAnoOriginal} itens`,
        texto: `Dos seus ${livros.length} livros: ${partes.join(', ')}. A auditoria mostra exatamente onde mexer.`,
        acao: { pagina: 'auditoria', rotulo: 'Abrir auditoria' }
      });
    }

    // Curiosidades: maior e menor finalizado
    const comPaginas = finalizadosRaw.filter((l) => (Number(l.numero_paginas) || 0) > 0);
    if (comPaginas.length >= 2) {
      const maior = comPaginas.reduce((a, b) => (Number(a.numero_paginas) > Number(b.numero_paginas) ? a : b));
      const menor = comPaginas.reduce((a, b) => (Number(a.numero_paginas) < Number(b.numero_paginas) ? a : b));
      cartoes.push({
        icone: 'fa-ruler-vertical', titulo: 'Do maior ao menor',
        valor: `${fmt(maior.numero_paginas)} × ${fmt(menor.numero_paginas)} pág.`,
        texto: `Seu maior livro finalizado é “${maior.titulo}” (${fmt(maior.numero_paginas)} páginas); o menor, “${menor.titulo}” (${fmt(menor.numero_paginas)}).`,
        acao: null
      });
    }

    // Próxima conquista perto de fechar
    try {
      const catalogo = await _catalogoConquistasComProgresso();
      const proximas = catalogo
        .filter((c) => !c.obtida && c.percentual >= 50)
        .sort((a, b) => b.percentual - a.percentual);
      if (proximas.length > 0) {
        const p = proximas[0];
        cartoes.push({
          icone: 'fa-trophy', titulo: 'Conquista quase lá',
          valor: `${p.percentual}%`,
          texto: `“${p.nome}” está em ${fmt(p.progresso)} de ${fmt(p.meta)} ${p.unidade}. ${p.descricao}.`,
          acao: { pagina: 'metas', rotulo: 'Ver conquistas' }
        });
      }
    } catch (e) { console.warn('Próxima conquista não calculada:', e); }

    return cartoes;
  }

  // ========== INSIGHTS AVANÇADOS ==========
  async function obterInsightsAvancados() {
    const livrosRaw = await todos('livros', 'id,genero,nota,nota_escrita,nota_historia_conteudo,nota_impacto_pessoal,status,data_inicio,data_termino');
    const livrosMap = {};
    livrosRaw.forEach((l) => {
      livrosMap[l.id] = {
        genero: _normalizarGenero(l.genero) || 'Sem gênero', nota: Number(l.nota) || 0,
        notaEscrita: _numCriterio(l.nota_escrita), notaHistoriaConteudo: _numCriterio(l.nota_historia_conteudo),
        notaImpactoPessoal: _numCriterio(l.nota_impacto_pessoal), status: l.status || '',
        dataInicio: l.data_inicio ? parseDataLocal(l.data_inicio) : null, dataTermino: l.data_termino ? parseDataLocal(l.data_termino) : null
      };
    });

    const sessRaw = await todos('sessoes', 'data,hora_inicio,tempo,paginas_lidas,livro_id,local,humor,clima');
    const sessoes = [];
    sessRaw.forEach((r) => {
      const data = r.data ? parseDataLocal(r.data) : null;
      const tempo = Number(r.tempo) || 0;
      const paginas = Number(r.paginas_lidas) || 0;
      if (!data || isNaN(data.getTime()) || tempo <= 0) return;
      const livroID = r.livro_id || '';
      const livroInfo = livrosMap[livroID] || { genero: 'Sem gênero', nota: 0, status: '' };
      sessoes.push({
        data, tempo, paginas, livroID, genero: livroInfo.genero, nota: livroInfo.nota,
        local: (r.local || '').toString().trim() || 'Não informado',
        humor: _normalizarHumor(r.humor), clima: (r.clima || '').toString().trim(),
        minutosInicio: _paraMinutosDoDia(r.hora_inicio)
      });
    });

    function agruparVelocidade(lista, chaveFn) {
      const grupos = {};
      lista.forEach((s) => {
        const chave = chaveFn(s);
        if (!chave) return;
        if (!grupos[chave]) grupos[chave] = { paginas: 0, minutos: 0, sessoes: 0 };
        grupos[chave].paginas += s.paginas; grupos[chave].minutos += s.tempo; grupos[chave].sessoes++;
      });
      return Object.keys(grupos).map((chave) => {
        const g = grupos[chave];
        return { chave, velocidade: g.minutos > 0 ? Math.round((g.paginas / (g.minutos / 60)) * 10) / 10 : 0, sessoes: g.sessoes };
      }).sort((a, b) => b.velocidade - a.velocidade);
    }
    const velocidadePorGenero = agruparVelocidade(sessoes, (s) => s.genero).filter((g) => g.sessoes >= 2);

    function periodoDoDia(minutos) {
      if (minutos === undefined || minutos === null) return null;
      if (minutos >= 5 * 60 && minutos < 12 * 60) return 'Manhã';
      if (minutos >= 12 * 60 && minutos < 18 * 60) return 'Tarde';
      if (minutos >= 18 * 60 && minutos < 24 * 60) return 'Noite';
      return 'Madrugada';
    }
    const velocidadePorPeriodo = agruparVelocidade(sessoes, (s) => periodoDoDia(s.minutosInicio));

    function faixaDuracao(minutos) {
      if (minutos < 30) return '< 30 min';
      if (minutos < 60) return '30–60 min';
      if (minutos < 120) return '1–2 horas';
      return '> 2 horas';
    }
    const velocidadePorDuracao = agruparVelocidade(sessoes, (s) => faixaDuracao(s.tempo));
    const ordemFaixas = ['< 30 min', '30–60 min', '1–2 horas', '> 2 horas'];
    velocidadePorDuracao.sort((a, b) => ordemFaixas.indexOf(a.chave) - ordemFaixas.indexOf(b.chave));

    const velocidadePorHumor = agruparVelocidade(sessoes, (s) => s.humor || null).filter((g) => g.sessoes >= 2);

    const climaMap = {};
    sessoes.forEach((s) => {
      if (!s.clima) return;
      if (!climaMap[s.clima]) climaMap[s.clima] = { sessoes: 0, minutos: 0, paginas: 0 };
      climaMap[s.clima].sessoes++; climaMap[s.clima].minutos += s.tempo; climaMap[s.clima].paginas += s.paginas;
    });
    const distribuicaoClima = Object.keys(climaMap).map((c) => ({
      clima: c, sessoes: climaMap[c].sessoes, duracaoMedia: Math.round(climaMap[c].minutos / climaMap[c].sessoes), paginas: climaMap[c].paginas
    })).sort((a, b) => b.sessoes - a.sessoes);

    const notaPorHumor = {};
    sessoes.forEach((s) => {
      if (!s.humor || !s.nota) return;
      if (!notaPorHumor[s.humor]) notaPorHumor[s.humor] = { soma: 0, contagem: 0 };
      notaPorHumor[s.humor].soma += s.nota; notaPorHumor[s.humor].contagem++;
    });
    const notaMediaPorHumor = Object.keys(notaPorHumor).map((h) => ({
      humor: h, notaMedia: Math.round((notaPorHumor[h].soma / notaPorHumor[h].contagem) * 10) / 10, sessoes: notaPorHumor[h].contagem
    })).filter((h) => h.sessoes >= 2).sort((a, b) => b.notaMedia - a.notaMedia);

    const localMap = {};
    sessoes.forEach((s) => {
      if (!localMap[s.local]) localMap[s.local] = { paginas: 0, minutos: 0, sessoes: 0 };
      localMap[s.local].paginas += s.paginas; localMap[s.local].minutos += s.tempo; localMap[s.local].sessoes++;
    });
    const velocidadePorLocal = Object.keys(localMap).map((l) => {
      const m = localMap[l];
      return { local: l, velocidade: m.minutos > 0 ? Math.round((m.paginas / (m.minutos / 60)) * 10) / 10 : 0, duracaoMedia: Math.round(m.minutos / m.sessoes), sessoes: m.sessoes };
    }).filter((l) => l.sessoes >= 2).sort((a, b) => b.velocidade - a.velocidade);

    const generoStatus = {};
    Object.keys(livrosMap).forEach((id) => {
      const l = livrosMap[id];
      if (l.status !== 'Finalizado' && l.status !== 'Abandonado') return;
      if (!generoStatus[l.genero]) generoStatus[l.genero] = { finalizados: 0, abandonados: 0 };
      if (l.status === 'Finalizado') generoStatus[l.genero].finalizados++; else generoStatus[l.genero].abandonados++;
    });
    const taxaAbandonoPorGenero = Object.keys(generoStatus).map((g) => {
      const d = generoStatus[g]; const total = d.finalizados + d.abandonados;
      return { genero: g, finalizados: d.finalizados, abandonados: d.abandonados, taxaAbandono: total > 0 ? Math.round((d.abandonados / total) * 100) : 0 };
    }).filter((g) => (g.finalizados + g.abandonados) >= 2).sort((a, b) => b.taxaAbandono - a.taxaAbandono);

    const notaGenero = {};
    Object.keys(livrosMap).forEach((id) => {
      const l = livrosMap[id];
      if (!l.nota) return;
      if (!notaGenero[l.genero]) notaGenero[l.genero] = { soma: 0, contagem: 0 };
      notaGenero[l.genero].soma += l.nota; notaGenero[l.genero].contagem++;
    });
    const notaMediaPorGenero = Object.keys(notaGenero).map((g) => ({
      genero: g, notaMedia: Math.round((notaGenero[g].soma / notaGenero[g].contagem) * 10) / 10, livros: notaGenero[g].contagem
    })).filter((g) => g.livros >= 2).sort((a, b) => b.notaMedia - a.notaMedia);

    const notaMediaPorCriterio = _CRITERIOS_AVALIACAO.map((c) => {
      const valores = Object.values(livrosMap).map((l) => l[c.campo]).filter((v) => v !== null);
      return {
        criterio: c.rotulo,
        notaMedia: valores.length ? Math.round((valores.reduce((soma, v) => soma + v, 0) / valores.length) * 10) / 10 : null,
        livros: valores.length
      };
    }).filter((c) => c.livros > 0);

    const diasGenero = {};
    Object.keys(livrosMap).forEach((id) => {
      const l = livrosMap[id];
      if (!l.dataInicio || !l.dataTermino) return;
      if (isNaN(l.dataInicio.getTime()) || isNaN(l.dataTermino.getTime())) return;
      const dias = Math.round((l.dataTermino - l.dataInicio) / 86400000);
      if (dias < 0) return;
      if (!diasGenero[l.genero]) diasGenero[l.genero] = { soma: 0, contagem: 0 };
      diasGenero[l.genero].soma += dias; diasGenero[l.genero].contagem++;
    });
    const diasMediosPorGenero = Object.keys(diasGenero).map((g) => ({
      genero: g, diasMedios: Math.round(diasGenero[g].soma / diasGenero[g].contagem), livros: diasGenero[g].contagem
    })).filter((g) => g.livros >= 2).sort((a, b) => a.diasMedios - b.diasMedios);

    const anotRaw = await todos('anotacoes', 'livro_id,categoria');
    let densidadeAnotacoesPorGenero = []; let categoriaMaisComum = null;
    const anotPorGenero = {}; const categoriaCont = {};
    anotRaw.forEach((a) => {
      const livroInfoAnot = livrosMap[a.livro_id];
      if (livroInfoAnot) anotPorGenero[livroInfoAnot.genero] = (anotPorGenero[livroInfoAnot.genero] || 0) + 1;
      const cat = (a.categoria || '').toString().trim();
      if (cat) categoriaCont[cat] = (categoriaCont[cat] || 0) + 1;
    });
    const paginasPorGenero = {};
    sessoes.forEach((s) => { paginasPorGenero[s.genero] = (paginasPorGenero[s.genero] || 0) + s.paginas; });
    densidadeAnotacoesPorGenero = Object.keys(anotPorGenero).filter((g) => paginasPorGenero[g] >= 100).map((g) => ({
      genero: g, densidade: Math.round((anotPorGenero[g] / paginasPorGenero[g]) * 100 * 10) / 10
    })).sort((a, b) => b.densidade - a.densidade);
    const categoriasOrdenadas = Object.entries(categoriaCont).sort((a, b) => b[1] - a[1]);
    categoriaMaisComum = categoriasOrdenadas.length ? { categoria: categoriasOrdenadas[0][0], total: categoriasOrdenadas[0][1] } : null;

    const mensagens = [];
    if (velocidadePorGenero.length >= 2) {
      const maisRapido = velocidadePorGenero[0], maisLento = velocidadePorGenero[velocidadePorGenero.length - 1];
      if (maisRapido.velocidade > maisLento.velocidade) mensagens.push('Você lê ' + maisRapido.chave + ' a ' + maisRapido.velocidade + ' pág/h — bem mais rápido que ' + maisLento.chave + ' (' + maisLento.velocidade + ' pág/h).');
    }
    if (velocidadePorPeriodo.length > 0) mensagens.push('Seu período mais produtivo é ' + velocidadePorPeriodo[0].chave.toLowerCase() + ', com média de ' + velocidadePorPeriodo[0].velocidade + ' páginas/hora.');
    if (velocidadePorHumor.length >= 2) mensagens.push('Quando está "' + velocidadePorHumor[0].chave + '", sua velocidade de leitura é a maior registrada: ' + velocidadePorHumor[0].velocidade + ' pág/h.');
    if (notaMediaPorHumor.length >= 2) mensagens.push('Os livros que você lê estando "' + notaMediaPorHumor[0].humor + '" recebem, em média, as notas mais altas (' + notaMediaPorHumor[0].notaMedia + ').');
    if (velocidadePorLocal.length >= 2) mensagens.push('Você lê mais rápido em "' + velocidadePorLocal[0].local + '": ' + velocidadePorLocal[0].velocidade + ' páginas/hora.');
    if (taxaAbandonoPorGenero.length > 0 && taxaAbandonoPorGenero[0].taxaAbandono > 0) mensagens.push('"' + taxaAbandonoPorGenero[0].genero + '" é o gênero que você mais abandona (' + taxaAbandonoPorGenero[0].taxaAbandono + '% dos livros começados).');
    if (densidadeAnotacoesPorGenero.length > 0) mensagens.push('Você faz mais anotações lendo "' + densidadeAnotacoesPorGenero[0].genero + '": ' + densidadeAnotacoesPorGenero[0].densidade + ' anotações a cada 100 páginas.');
    if (categoriaMaisComum) mensagens.push('Seu tipo de anotação mais comum é "' + categoriaMaisComum.categoria + '" (' + categoriaMaisComum.total + ' registradas).');

    return {
      velocidadePorGenero, velocidadePorPeriodo, velocidadePorDuracao, velocidadePorHumor, distribuicaoClima,
      notaMediaPorHumor, velocidadePorLocal, taxaAbandonoPorGenero, notaMediaPorGenero, notaMediaPorCriterio, diasMediosPorGenero,
      densidadeAnotacoesPorGenero, categoriaAnotacaoMaisComum: categoriaMaisComum, mensagens
    };
  }

  // ========== METAS ==========
  // Metas de páginas por mês/semana/dia derivadas da meta anual (fonte única:
  // usada ao salvar, em getGoals e no dashboard). Arredonda pra cima.
  function _derivarMetasPaginas(metaPaginas, ano) {
    const anual = Number(metaPaginas) || 0;
    const diasAno = ((ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0) ? 366 : 365;
    return {
      metaMensal: Math.ceil(anual / 12),
      metaSemanal: Math.ceil((anual * 7) / diasAno),
      metaDiaria: Math.ceil(anual / diasAno)
    };
  }
  async function salvarMeta(meta) {
    const ano = Number(meta.ano) || new Date().getFullYear();
    const derivadas = _derivarMetasPaginas(meta.metaPaginas, ano);
    // meta_sequencia_dias fica de fora de propósito: a meta de sequência
    // saiu da tela e o upsert não mexe em colunas que não são enviadas.
    const row = {
      ano, meta_livros: Number(meta.metaLivros) || 0, meta_paginas: Number(meta.metaPaginas) || 0,
      meta_mensal: derivadas.metaMensal, meta_semanal: derivadas.metaSemanal, meta_diaria: derivadas.metaDiaria
    };
    row.user_id = await uidAtual();
    const { error } = await sb.from('metas').upsert(row, { onConflict: 'user_id,ano' });
    if (error) throw new Error(error.message);
    return { status: 'ok', ano };
  }
  async function obterMetas() {
    const anoAtual = new Date().getFullYear();
    const mesAtual = new Date().getMonth();
    const { data: metaRow } = await sb.from('metas').select('*').eq('ano', anoAtual).maybeSingle();
    const meta = {
      ano: anoAtual, metaLivros: metaRow ? Number(metaRow.meta_livros) || 0 : 0,
      metaPaginas: metaRow ? Number(metaRow.meta_paginas) || 0 : 0, metaMensal: metaRow ? Number(metaRow.meta_mensal) || 0 : 0,
      metaSemanal: metaRow ? Number(metaRow.meta_semanal) || 0 : 0, metaDiaria: metaRow ? Number(metaRow.meta_diaria) || 0 : 0,
      metaSequenciaDias: metaRow ? Number(metaRow.meta_sequencia_dias) || 0 : 0
    };
    // Mensal/semanal/diária sempre calculadas a partir da meta anual de páginas
    Object.assign(meta, _derivarMetasPaginas(meta.metaPaginas, anoAtual));

    const livrosData = await todos('livros', 'id,titulo,status,data_termino,obra,volume_numero,volume_total');
    const livrosFinalizadosAno = _contarConcluidos(livrosData, anoAtual, null, await _ciclosPorLivro());
    const paginasLidasAno = await _paginasLidasNoAno(anoAtual);

    const inicioMes = new Date(anoAtual, mesAtual, 1);
    const { data: sessMes, error: e2 } = await sb.from('sessoes').select('paginas_lidas').gte('data', formatDataLocal(inicioMes));
    if (e2) throw new Error(e2.message);
    let paginasLidasMes = 0;
    (sessMes || []).forEach((s) => { paginasLidasMes += Number(s.paginas_lidas) || 0; });

    // dias restantes no mês, contando hoje
    const diasRestantesMes = new Date(anoAtual, mesAtual + 1, 0).getDate() - new Date().getDate() + 1;
    const paginasParaMetaMensal = Math.max(0, meta.metaMensal - paginasLidasMes);
    const paginasPorDiaNecessarias = diasRestantesMes > 0 ? Math.ceil(paginasParaMetaMensal / diasRestantesMes) : 0;

    const seq = await _calcularSequenciaDias();
    const percentualSequencia = meta.metaSequenciaDias > 0 ? Math.min(100, Math.round((seq.maior / meta.metaSequenciaDias) * 100)) : 0;

    return {
      meta,
      progresso: {
        livrosFinalizados: livrosFinalizadosAno, paginasLidasAno, paginasLidasMes,
        percentualLivros: meta.metaLivros > 0 ? Math.min(100, Math.round((livrosFinalizadosAno / meta.metaLivros) * 100)) : 0,
        percentualPaginas: meta.metaPaginas > 0 ? Math.min(100, Math.round((paginasLidasAno / meta.metaPaginas) * 100)) : 0,
        paginasParaMetaMensal, paginasPorDiaNecessarias, sequenciaAtual: seq.atual, maiorSequencia: seq.maior, percentualSequencia
      }
    };
  }

  // ========== CONQUISTAS ==========
  // Catálogo único (fonte da verdade): nome, categoria, ícone, descrição,
  // meta e a métrica que mede o progresso. As 31 conquistas antigas foram
  // mantidas com o mesmo nome (o banco guarda só nome/descrição/data);
  // as novas ampliam volume, ritmo, diversidade, profundidade,
  // catalogação e hábitos. Progresso respeita a contagem do Eder: obra em
  // volumes só conta quando completa; coleção/série, cada livro sozinho.
  const CATALOGO_CONQUISTAS = [
    // Volume de leitura
    { nome: 'Primeiro livro', categoria: 'Volume de leitura', icone: 'fa-book', descricao: 'Finalizar o primeiro livro', meta: 1, metrica: 'livrosFinalizados', unidade: 'livro(s)' },
    { nome: 'Leitor iniciante', categoria: 'Volume de leitura', icone: 'fa-book-open', descricao: 'Finalizar 5 livros', meta: 5, metrica: 'livrosFinalizados', unidade: 'livros' },
    { nome: 'Leitor dedicado', categoria: 'Volume de leitura', icone: 'fa-award', descricao: 'Finalizar 10 livros', meta: 10, metrica: 'livrosFinalizados', unidade: 'livros' },
    { nome: 'Devorador de livros', categoria: 'Volume de leitura', icone: 'fa-fire', descricao: 'Finalizar 20 livros', meta: 20, metrica: 'livrosFinalizados', unidade: 'livros' },
    { nome: 'Leitor de fôlego', categoria: 'Volume de leitura', icone: 'fa-wind', descricao: 'Finalizar 30 livros', meta: 30, metrica: 'livrosFinalizados', unidade: 'livros' },
    { nome: 'Meio século de livros', categoria: 'Volume de leitura', icone: 'fa-medal', descricao: 'Finalizar 50 livros', meta: 50, metrica: 'livrosFinalizados', unidade: 'livros' },
    { nome: 'Setenta e cinco histórias', categoria: 'Volume de leitura', icone: 'fa-bookmark', descricao: 'Finalizar 75 livros', meta: 75, metrica: 'livrosFinalizados', unidade: 'livros' },
    { nome: 'Centenário', categoria: 'Volume de leitura', icone: 'fa-crown', descricao: 'Finalizar 100 livros', meta: 100, metrica: 'livrosFinalizados', unidade: 'livros' },
    { nome: 'Ano de ouro', categoria: 'Volume de leitura', icone: 'fa-sun', descricao: 'Finalizar 25 livros num mesmo ano', meta: 25, metrica: 'livrosMelhorAno', unidade: 'livros no melhor ano' },
    { nome: 'Ano extraordinário', categoria: 'Volume de leitura', icone: 'fa-star', descricao: 'Finalizar 40 livros num mesmo ano', meta: 40, metrica: 'livrosMelhorAno', unidade: 'livros no melhor ano' },
    { nome: 'Biblioteca viva', categoria: 'Volume de leitura', icone: 'fa-layer-group', descricao: 'Ter 50 livros cadastrados na calixteca', meta: 50, metrica: 'livrosCadastrados', unidade: 'livros cadastrados' },
    { nome: 'Acervo de respeito', categoria: 'Volume de leitura', icone: 'fa-archive', descricao: 'Ter 100 livros cadastrados na calixteca', meta: 100, metrica: 'livrosCadastrados', unidade: 'livros cadastrados' },
    { nome: 'Página 1000', categoria: 'Volume de leitura', icone: 'fa-file-alt', descricao: 'Ler 1.000 páginas', meta: 1000, metrica: 'totalPaginasLidas', unidade: 'páginas' },
    { nome: 'Página 5000', categoria: 'Volume de leitura', icone: 'fa-copy', descricao: 'Ler 5.000 páginas', meta: 5000, metrica: 'totalPaginasLidas', unidade: 'páginas' },
    { nome: 'Página 10000', categoria: 'Volume de leitura', icone: 'fa-layer-group', descricao: 'Ler 10.000 páginas', meta: 10000, metrica: 'totalPaginasLidas', unidade: 'páginas' },
    { nome: 'Página 15000', categoria: 'Volume de leitura', icone: 'fa-layer-group', descricao: 'Ler 15.000 páginas', meta: 15000, metrica: 'totalPaginasLidas', unidade: 'páginas' },
    { nome: 'Página 20000', categoria: 'Volume de leitura', icone: 'fa-layer-group', descricao: 'Ler 20.000 páginas', meta: 20000, metrica: 'totalPaginasLidas', unidade: 'páginas' },
    { nome: 'Página 30000', categoria: 'Volume de leitura', icone: 'fa-mountain', descricao: 'Ler 30.000 páginas', meta: 30000, metrica: 'totalPaginasLidas', unidade: 'páginas' },
    { nome: 'Página 50000', categoria: 'Volume de leitura', icone: 'fa-rocket', descricao: 'Ler 50.000 páginas', meta: 50000, metrica: 'totalPaginasLidas', unidade: 'páginas' },
    // Ritmo e constância
    { nome: 'Maratona de 7 dias', categoria: 'Ritmo e constância', icone: 'fa-calendar-check', descricao: 'Ler por 7 dias consecutivos', meta: 7, metrica: 'maiorSequencia', unidade: 'dias seguidos' },
    { nome: 'Maratona de 30 dias', categoria: 'Ritmo e constância', icone: 'fa-calendar-alt', descricao: 'Ler por 30 dias consecutivos', meta: 30, metrica: 'maiorSequencia', unidade: 'dias seguidos' },
    { nome: 'Sequência de 100 dias', categoria: 'Ritmo e constância', icone: 'fa-fire', descricao: 'Ler por 100 dias consecutivos', meta: 100, metrica: 'maiorSequencia', unidade: 'dias seguidos' },
    { nome: 'Cinquenta dias de leitura', categoria: 'Ritmo e constância', icone: 'fa-calendar-day', descricao: 'Registrar leitura em 50 dias diferentes', meta: 50, metrica: 'diasComLeitura', unidade: 'dias' },
    { nome: 'Cem dias de leitura', categoria: 'Ritmo e constância', icone: 'fa-calendar-week', descricao: 'Registrar leitura em 100 dias diferentes', meta: 100, metrica: 'diasComLeitura', unidade: 'dias' },
    { nome: 'Duzentos dias de leitura', categoria: 'Ritmo e constância', icone: 'fa-calendar', descricao: 'Registrar leitura em 200 dias diferentes', meta: 200, metrica: 'diasComLeitura', unidade: 'dias' },
    { nome: 'Um ano de dias lidos', categoria: 'Ritmo e constância', icone: 'fa-infinity', descricao: 'Registrar leitura em 365 dias diferentes', meta: 365, metrica: 'diasComLeitura', unidade: 'dias' },
    { nome: 'Mês presente', categoria: 'Ritmo e constância', icone: 'fa-calendar-plus', descricao: 'Ler em 20 dias de um mesmo mês', meta: 20, metrica: 'diasMelhorMes', unidade: 'dias no melhor mês' },
    { nome: 'Retorno triunfal', categoria: 'Ritmo e constância', icone: 'fa-undo-alt', descricao: 'Voltar a ler depois de uma pausa de 14 dias ou mais', meta: 1, metrica: 'retornosAposPausa', unidade: 'retorno(s)' },
    { nome: 'Leitor de fim de semana', categoria: 'Ritmo e constância', icone: 'fa-umbrella-beach', descricao: 'Ler em 10 sábados ou domingos diferentes', meta: 10, metrica: 'diasFimDeSemana', unidade: 'dias' },
    { nome: 'Madrugador', categoria: 'Ritmo e constância', icone: 'fa-cloud-sun', descricao: 'Fazer 5 sessões começando antes das 7h', meta: 5, metrica: 'sessoesMadrugadaCedo', unidade: 'sessões' },
    { nome: 'Leitor noturno', categoria: 'Ritmo e constância', icone: 'fa-moon', descricao: 'Ler durante a noite (após as 22h ou antes das 5h)', meta: 1, metrica: 'sessoesNoturnas', unidade: 'sessão(ões)' },
    { nome: 'Coruja leitora', categoria: 'Ritmo e constância', icone: 'fa-binoculars', descricao: 'Fazer 10 sessões noturnas (após as 22h ou antes das 5h)', meta: 10, metrica: 'sessoesNoturnas', unidade: 'sessões' },
    // Diversidade
    { nome: 'Diversidade literária', categoria: 'Diversidade', icone: 'fa-rainbow', descricao: 'Ler 5 gêneros diferentes', meta: 5, metrica: 'generos', unidade: 'gêneros' },
    { nome: 'Paladar amplo', categoria: 'Diversidade', icone: 'fa-utensils', descricao: 'Ler 10 gêneros diferentes', meta: 10, metrica: 'generos', unidade: 'gêneros' },
    { nome: 'Explorador de subgêneros', categoria: 'Diversidade', icone: 'fa-compass', descricao: 'Ler 8 subgêneros diferentes', meta: 8, metrica: 'subgeneros', unidade: 'subgêneros' },
    { nome: 'Leitor global', categoria: 'Diversidade', icone: 'fa-globe-americas', descricao: 'Ler livros em 3 idiomas diferentes', meta: 3, metrica: 'idiomas', unidade: 'idiomas' },
    { nome: 'Poliglota de poltrona', categoria: 'Diversidade', icone: 'fa-language', descricao: 'Ler obras escritas originalmente em 5 idiomas diferentes', meta: 5, metrica: 'idiomasOriginais', unidade: 'idiomas originais' },
    { nome: 'Torre de Babel', categoria: 'Diversidade', icone: 'fa-landmark', descricao: 'Ler obras escritas originalmente em 10 idiomas diferentes', meta: 10, metrica: 'idiomasOriginais', unidade: 'idiomas originais' },
    { nome: 'Viajante literário', categoria: 'Diversidade', icone: 'fa-map-marked-alt', descricao: 'Ler autores de 3 nacionalidades diferentes', meta: 3, metrica: 'nacionalidades', unidade: 'nacionalidades' },
    { nome: 'Passaporte carimbado', categoria: 'Diversidade', icone: 'fa-passport', descricao: 'Ler autores de 10 nacionalidades diferentes', meta: 10, metrica: 'nacionalidades', unidade: 'nacionalidades' },
    { nome: 'Cidadão do mundo', categoria: 'Diversidade', icone: 'fa-earth-americas', descricao: 'Ler autores de 15 nacionalidades diferentes', meta: 15, metrica: 'nacionalidades', unidade: 'nacionalidades' },
    { nome: 'Viajante do tempo', categoria: 'Diversidade', icone: 'fa-hourglass', descricao: 'Ler obras publicadas originalmente em 5 séculos diferentes', meta: 5, metrica: 'seculos', unidade: 'séculos' },
    { nome: 'Historiador de poltrona', categoria: 'Diversidade', icone: 'fa-scroll', descricao: 'Ler obras publicadas originalmente em 8 séculos diferentes', meta: 8, metrica: 'seculos', unidade: 'séculos' },
    { nome: 'Vinte vozes', categoria: 'Diversidade', icone: 'fa-users', descricao: 'Ler 20 autores diferentes', meta: 20, metrica: 'autores', unidade: 'autores' },
    { nome: 'Quarenta vozes', categoria: 'Diversidade', icone: 'fa-comments', descricao: 'Ler 40 autores diferentes', meta: 40, metrica: 'autores', unidade: 'autores' },
    // Profundidade
    { nome: 'Livro gigante', categoria: 'Profundidade', icone: 'fa-weight-hanging', descricao: 'Finalizar um livro com mais de 500 páginas', meta: 1, metrica: 'livrosComMais500', unidade: 'livro(s)' },
    { nome: 'Cinco livros grandes', categoria: 'Profundidade', icone: 'fa-book-bookmark', descricao: 'Finalizar 5 livros com mais de 500 páginas', meta: 5, metrica: 'livrosComMais500', unidade: 'livros' },
    { nome: 'Sete livros médios', categoria: 'Profundidade', icone: 'fa-book-reader', descricao: 'Finalizar 7 livros com mais de 400 páginas', meta: 7, metrica: 'livrosComMais400', unidade: 'livros' },
    { nome: 'Dez livros compactos', categoria: 'Profundidade', icone: 'fa-th-list', descricao: 'Finalizar 10 livros com mais de 300 páginas', meta: 10, metrica: 'livrosComMais300', unidade: 'livros' },
    { nome: 'Livro gigante plus', categoria: 'Profundidade', icone: 'fa-book', descricao: 'Finalizar um livro com mais de 1.000 páginas', meta: 1, metrica: 'livrosComMais1000', unidade: 'livro(s)' },
    { nome: 'Colecionador de clássicos', categoria: 'Profundidade', icone: 'fa-landmark', descricao: 'Ler 3 livros clássicos', meta: 3, metrica: 'classicos', unidade: 'clássicos' },
    { nome: 'Colecionador de clássicos avançado', categoria: 'Profundidade', icone: 'fa-university', descricao: 'Ler 25 livros clássicos', meta: 25, metrica: 'classicos', unidade: 'clássicos' },
    { nome: 'Série completa', categoria: 'Profundidade', icone: 'fa-flag-checkered', descricao: 'Concluir todos os livros de uma série ou coleção', meta: 1, metrica: 'seriesCompletas', unidade: 'série(s)' },
    { nome: 'Colecionador serial', categoria: 'Profundidade', icone: 'fa-trophy', descricao: 'Concluir 3 séries ou coleções inteiras', meta: 3, metrica: 'seriesCompletas', unidade: 'séries' },
    { nome: 'Obra inteira', categoria: 'Profundidade', icone: 'fa-layer-group', descricao: 'Finalizar todos os volumes de uma obra', meta: 1, metrica: 'obrasVolumesCompletas', unidade: 'obra(s)' },
    { nome: 'Releitor', categoria: 'Profundidade', icone: 'fa-redo-alt', descricao: 'Concluir a releitura de um livro', meta: 1, metrica: 'releiturasConcluidas', unidade: 'releitura(s)' },
    { nome: 'Releitor convicto', categoria: 'Profundidade', icone: 'fa-sync-alt', descricao: 'Concluir 3 releituras', meta: 3, metrica: 'releiturasConcluidas', unidade: 'releituras' },
    // Catalogação
    { nome: 'Fichas caprichadas', categoria: 'Catalogação', icone: 'fa-id-card', descricao: 'Ter 10 livros com ficha completa (título original, ano de primeira publicação, idioma original, ISBN, capa e gênero)', meta: 10, metrica: 'fichasCompletas', unidade: 'fichas' },
    { nome: 'Catalogador', categoria: 'Catalogação', icone: 'fa-folder-open', descricao: 'Ter 25 livros com ficha completa', meta: 25, metrica: 'fichasCompletas', unidade: 'fichas' },
    { nome: 'Bibliotecário', categoria: 'Catalogação', icone: 'fa-book-open', descricao: 'Ter 50 livros com ficha completa', meta: 50, metrica: 'fichasCompletas', unidade: 'fichas' },
    { nome: 'Capas em dia', categoria: 'Catalogação', icone: 'fa-image', descricao: 'Ter capa em 90% dos livros cadastrados', meta: 90, metrica: 'pctComCapa', unidade: '% com capa' },
    { nome: 'ISBN em dia', categoria: 'Catalogação', icone: 'fa-barcode', descricao: 'Ter ISBN em 75% dos livros cadastrados', meta: 75, metrica: 'pctComIsbn', unidade: '% com ISBN' },
    // Hábitos e metas
    { nome: 'Favorito', categoria: 'Hábitos e metas', icone: 'fa-star', descricao: 'Marcar um livro como favorito', meta: 1, metrica: 'favoritos', unidade: 'favorito(s)' },
    { nome: 'Prateleira de favoritos', categoria: 'Hábitos e metas', icone: 'fa-heart', descricao: 'Ter 10 livros favoritos', meta: 10, metrica: 'favoritos', unidade: 'favoritos' },
    { nome: 'Anotador', categoria: 'Hábitos e metas', icone: 'fa-pen', descricao: 'Fazer 10 anotações', meta: 10, metrica: 'anotacoes', unidade: 'anotações' },
    { nome: 'Cronista da leitura', categoria: 'Hábitos e metas', icone: 'fa-feather-alt', descricao: 'Fazer 50 anotações', meta: 50, metrica: 'anotacoes', unidade: 'anotações' },
    { nome: 'Cem sessões', categoria: 'Hábitos e metas', icone: 'fa-coffee', descricao: 'Registrar 100 sessões de leitura', meta: 100, metrica: 'sessoes', unidade: 'sessões' },
    { nome: 'Quinhentas sessões', categoria: 'Hábitos e metas', icone: 'fa-mug-hot', descricao: 'Registrar 500 sessões de leitura', meta: 500, metrica: 'sessoes', unidade: 'sessões' },
    { nome: 'Leitor constante', categoria: 'Hábitos e metas', icone: 'fa-hourglass-half', descricao: 'Acumular 100 horas de leitura', meta: 100, metrica: 'horasLeitura', unidade: 'horas' },
    { nome: 'Maratonista', categoria: 'Hábitos e metas', icone: 'fa-stopwatch', descricao: 'Fazer uma sessão de leitura de mais de 2 horas', meta: 120, metrica: 'maiorSessaoMin', unidade: 'min na maior sessão' },
    { nome: 'Imersão total', categoria: 'Hábitos e metas', icone: 'fa-water', descricao: 'Fazer uma sessão de leitura de mais de 3 horas', meta: 180, metrica: 'maiorSessaoMin', unidade: 'min na maior sessão' },
    { nome: 'Dia de cem páginas', categoria: 'Hábitos e metas', icone: 'fa-bolt', descricao: 'Ler 100 páginas num mesmo dia', meta: 100, metrica: 'maiorDiaPaginas', unidade: 'páginas no melhor dia' },
    { nome: 'Dia de duzentas páginas', categoria: 'Hábitos e metas', icone: 'fa-meteor', descricao: 'Ler 200 páginas num mesmo dia', meta: 200, metrica: 'maiorDiaPaginas', unidade: 'páginas no melhor dia' },
    { nome: 'Explorador de locais', categoria: 'Hábitos e metas', icone: 'fa-map-pin', descricao: 'Registrar sessões em 5 locais diferentes', meta: 5, metrica: 'locais', unidade: 'locais' },
    { nome: 'Meta de livros cumprida', categoria: 'Hábitos e metas', icone: 'fa-bullseye', descricao: 'Atingir a meta anual de livros', meta: 1, metrica: 'metaLivrosBatida', unidade: 'meta batida' },
    { nome: 'Meta de páginas cumprida', categoria: 'Hábitos e metas', icone: 'fa-file-alt', descricao: 'Atingir a meta anual de páginas', meta: 1, metrica: 'metaPaginasBatida', unidade: 'meta batida' }
  ];

  // Métricas de progresso das conquistas, a partir dos dados reais do
  // usuário logado (RLS dono_* em todas as tabelas). Livros finalizados
  // usam a contagem colapsada por ciclo/obra; diversidade considera os
  // livros finalizados (e, p/ idioma original/século, a catalogação).
  async function _metricasConquistas() {
    const [livros, sessoes, obras, edicoes, leituras, anotacoes, vinculos] = await Promise.all([
      todos('livros'),
      todos('sessoes', 'data,tempo,local,hora_inicio,paginas_lidas'),
      todos('obras', 'livro_origem_id,titulo_original,ano_primeira_publicacao,idioma_original').catch(() => []),
      todos('edicoes', 'livro_id,isbn,url_capa,imagem_capa').catch(() => []),
      todos('leituras', 'ciclo_numero,status').catch(() => []),
      todos('anotacoes', 'id').catch(() => []),
      _vinculosColecoes()
    ]);
    const ciclos = await _ciclosPorLivro();
    const concluidos = _concluidosColapsados(livros, ciclos);
    const anoAtual = new Date().getFullYear();
    const finalizadosAno = concluidos.filter((c) => !c.dataTermino || c.dataTermino.getFullYear() === anoAtual).length;
    const porAno = {};
    concluidos.forEach((c) => {
      if (c.dataTermino) porAno[c.dataTermino.getFullYear()] = (porAno[c.dataTermino.getFullYear()] || 0) + 1;
    });

    const finalizadosRaw = livros.filter((l) => l.status === 'Finalizado');
    const idsFinalizados = new Set(finalizadosRaw.map((l) => l.id));
    const norm = (v) => (v || '').toString().trim().toLowerCase();
    const generos = new Set(), subgeneros = new Set(), idiomas = new Set(),
      nacionalidades = new Set(), autores = new Set();
    finalizadosRaw.forEach((l) => {
      if (norm(_normalizarGenero(l.genero))) generos.add(norm(_normalizarGenero(l.genero)));
      if (norm(l.subgenero)) subgeneros.add(norm(l.subgenero));
      if (norm(l.idioma)) idiomas.add(norm(l.idioma));
      if (norm(l.nacionalidade_autor)) nacionalidades.add(norm(l.nacionalidade_autor));
      if (norm(l.autor)) autores.add(norm(l.autor));
    });
    const idiomasOriginais = new Set(), seculos = new Set();
    const obraPorLivro = {};
    (obras || []).forEach((o) => { if (o.livro_origem_id) obraPorLivro[o.livro_origem_id] = o; });
    finalizadosRaw.forEach((l) => {
      const o = obraPorLivro[l.id];
      if (!o) return;
      if (norm(o.idioma_original)) idiomasOriginais.add(norm(o.idioma_original));
      const anoPub = Number(o.ano_primeira_publicacao) || 0;
      if (anoPub !== 0) seculos.add(anoPub > 0 ? Math.ceil(anoPub / 100) : -Math.ceil(Math.abs(anoPub) / 100));
    });

    let totalPaginasLidas = 0;
    livros.forEach((l) => {
      const pagLidas = Number(l.paginas_lidas) || 0;
      const numPag = Number(l.numero_paginas) || 0;
      totalPaginasLidas += l.status === 'Finalizado' ? Math.max(pagLidas, numPag) : pagLidas;
    });

    const diasSet = new Set(), diasFimSemanaSet = new Set(), locaisSet = new Set();
    const paginasPorDia = {}, diasPorMes = {};
    let minutosTotal = 0, maiorSessaoMin = 0, sessoesNoturnas = 0, sessoesMadrugadaCedo = 0;
    (sessoes || []).forEach((s) => {
      const tempo = Number(s.tempo) || 0;
      minutosTotal += tempo;
      if (tempo > maiorSessaoMin) maiorSessaoMin = tempo;
      if (norm(s.local)) locaisSet.add(norm(s.local));
      const minInicio = _paraMinutosDoDia(s.hora_inicio);
      if (s.hora_inicio && (minInicio >= 22 * 60 || minInicio < 5 * 60)) sessoesNoturnas++;
      if (s.hora_inicio && minInicio < 7 * 60) sessoesMadrugadaCedo++;
      const d = s.data ? parseDataLocal(s.data) : null;
      if (d && !isNaN(d.getTime())) {
        const chaveDia = formatDataLocal(d);
        diasSet.add(chaveDia);
        if (d.getDay() === 0 || d.getDay() === 6) diasFimSemanaSet.add(chaveDia);
        paginasPorDia[chaveDia] = (paginasPorDia[chaveDia] || 0) + (Number(s.paginas_lidas) || 0);
        const chaveMes = chaveDia.slice(0, 7);
        if (!diasPorMes[chaveMes]) diasPorMes[chaveMes] = new Set();
        diasPorMes[chaveMes].add(chaveDia);
      }
    });
    const diasOrdenados = Array.from(diasSet).sort();
    let retornosAposPausa = 0;
    for (let i = 1; i < diasOrdenados.length; i++) {
      const diff = (parseDataLocal(diasOrdenados[i]) - parseDataLocal(diasOrdenados[i - 1])) / 86400000;
      if (diff >= 14) retornosAposPausa++;
    }
    const seq = await _calcularSequenciaDias();

    const colecoes = _estatisticasColecoes(livros, vinculos);
    const seriesCompletas = colecoes.filter((c) =>
      c.totalInformado > 0 && c.registrados >= c.totalInformado && c.lidos >= c.totalInformado).length;
    const obrasVolumesCompletas = _progressoObras(livros)
      .filter((o) => o.total > 1 && o.registrados >= o.total && o.finalizados >= o.total).length;
    const releiturasConcluidas = (leituras || [])
      .filter((le) => (Number(le.ciclo_numero) || 1) >= 2 && le.status === 'Finalizado').length;

    const edicaoPorLivro = {};
    (edicoes || []).forEach((e) => { if (e.livro_id && !edicaoPorLivro[e.livro_id]) edicaoPorLivro[e.livro_id] = e; });
    let fichasCompletas = 0, comCapa = 0, comIsbn = 0;
    livros.forEach((l) => {
      const o = obraPorLivro[l.id] || {};
      const e = edicaoPorLivro[l.id] || {};
      const capa = l.url_capa || l.imagem_capa || e.url_capa || e.imagem_capa;
      const isbn = l.isbn || e.isbn;
      if (capa) comCapa++;
      if (isbn) comIsbn++;
      if (o.titulo_original && o.ano_primeira_publicacao && o.idioma_original
        && isbn && capa && norm(l.genero)) fichasCompletas++;
    });
    const totalLivros = livros.length;

    const { data: metaRow } = await sb.from('metas')
      .select('meta_livros,meta_paginas').eq('ano', anoAtual).maybeSingle();
    const metaLivros = metaRow ? Number(metaRow.meta_livros) || 0 : 0;
    const metaPaginas = metaRow ? Number(metaRow.meta_paginas) || 0 : 0;
    const paginasAno = await _paginasLidasNoAno(anoAtual);

    return {
      livrosFinalizados: concluidos.length,
      livrosMelhorAno: Math.max(0, ...Object.values(porAno)),
      livrosCadastrados: totalLivros,
      totalPaginasLidas,
      maiorSequencia: seq.maior,
      diasComLeitura: diasSet.size,
      diasMelhorMes: Math.max(0, ...Object.values(diasPorMes).map((s) => s.size)),
      retornosAposPausa,
      diasFimDeSemana: diasFimSemanaSet.size,
      sessoesMadrugadaCedo, sessoesNoturnas,
      generos: generos.size, subgeneros: subgeneros.size, idiomas: idiomas.size,
      idiomasOriginais: idiomasOriginais.size, nacionalidades: nacionalidades.size,
      seculos: seculos.size, autores: autores.size,
      livrosComMais1000: finalizadosRaw.filter((l) => (Number(l.numero_paginas) || 0) > 1000).length,
      livrosComMais500: finalizadosRaw.filter((l) => (Number(l.numero_paginas) || 0) > 500).length,
      livrosComMais400: finalizadosRaw.filter((l) => (Number(l.numero_paginas) || 0) > 400).length,
      livrosComMais300: finalizadosRaw.filter((l) => (Number(l.numero_paginas) || 0) > 300).length,
      classicos: finalizadosRaw.filter((l) => !!l.classico).length,
      seriesCompletas, obrasVolumesCompletas, releiturasConcluidas,
      fichasCompletas,
      pctComCapa: totalLivros ? Math.floor((comCapa / totalLivros) * 100) : 0,
      pctComIsbn: totalLivros ? Math.floor((comIsbn / totalLivros) * 100) : 0,
      favoritos: livros.filter((l) => !!l.favorito).length,
      anotacoes: (anotacoes || []).length,
      sessoes: (sessoes || []).length,
      horasLeitura: Math.floor(minutosTotal / 60),
      maiorSessaoMin,
      maiorDiaPaginas: Math.max(0, ...Object.values(paginasPorDia)),
      locais: locaisSet.size,
      metaLivrosBatida: metaLivros > 0 && finalizadosAno >= metaLivros ? 1 : 0,
      metaPaginasBatida: metaPaginas > 0 && paginasAno >= metaPaginas ? 1 : 0
    };
  }

  // Catálogo com progresso + estado de cada conquista. Conquistas antigas
  // fora do catálogo (ex.: de versões anteriores) continuam aparecendo
  // como conquistadas, sem progresso.
  async function _catalogoConquistasComProgresso() {
    const [obtidas, metricas] = await Promise.all([
      todos('conquistas', 'nome,descricao,data_conquistada'),
      _metricasConquistas()
    ]);
    const obtidasPorNome = {};
    (obtidas || []).forEach((c) => { obtidasPorNome[c.nome] = c; });
    const catalogo = CATALOGO_CONQUISTAS.map((c) => {
      const progresso = Math.max(0, Number(metricas[c.metrica]) || 0);
      const registro = obtidasPorNome[c.nome];
      return {
        nome: c.nome, descricao: c.descricao, categoria: c.categoria, icone: c.icone,
        meta: c.meta, progresso: Math.min(progresso, c.meta), progressoReal: progresso,
        unidade: c.unidade, obtida: !!registro,
        dataConquistada: registro ? registro.data_conquistada : null,
        percentual: c.meta > 0 ? Math.min(100, Math.round((progresso / c.meta) * 100)) : 0
      };
    });
    const nomesCatalogo = new Set(CATALOGO_CONQUISTAS.map((c) => c.nome));
    (obtidas || []).forEach((c) => {
      if (nomesCatalogo.has(c.nome)) return;
      catalogo.push({
        nome: c.nome, descricao: c.descricao || '', categoria: 'Outras conquistas',
        icone: 'fa-trophy', meta: 1, progresso: 1, progressoReal: 1, unidade: '',
        obtida: true, dataConquistada: c.data_conquistada, percentual: 100
      });
    });
    return catalogo;
  }

  // Verifica e grava conquistas recém-merecidas. Devolve só as NOVAS
  // (para o aviso); a gravação no banco garante aviso único, mesmo
  // trocando de aparelho. origem: 'acao' | 'abertura' | 'manual'.
  async function verificarConquistas(origem) {
    const catalogo = await _catalogoConquistasComProgresso();
    const novas = [];
    for (const c of catalogo) {
      if (c.obtida || c.progressoReal < c.meta) continue;
      const { error } = await sb.from('conquistas').insert({
        nome: c.nome, descricao: c.descricao, data_conquistada: new Date().toISOString()
      });
      if (!error) {
        novas.push({ nome: c.nome, descricao: c.descricao, icone: c.icone, categoria: c.categoria });
      }
    }
    if (novas.length > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('conquistas:novas', {
        detail: { novas, origem: origem || 'acao' }
      }));
    }
    return novas;
  }

  async function listarConquistas() {
    const catalogo = await _catalogoConquistasComProgresso();
    return catalogo.map((c) => ({
      ID: c.nome, Nome: c.nome, 'Descrição': c.descricao,
      DataConquistada: c.dataConquistada || '', Categoria: c.categoria,
      Icone: c.icone, Meta: c.meta, Progresso: c.progresso,
      ProgressoReal: c.progressoReal, Unidade: c.unidade,
      Obtida: c.obtida, Percentual: c.percentual
    }));
  }

  // ========== TIMELINE / CALENDÁRIO / LOCAIS ==========
  // Cache curto (60s) do array de eventos já montado — pra rolagem de
  // páginas na Jornada não remontar tudo do zero a cada scroll. É limpo
  // automaticamente sempre que qualquer ação de escrita roda (mesmo
  // mecanismo que já limpa o `cache` geral logo abaixo, em enviar()).
  const _timelineEventosCache = new Map();
  const TIMELINE_CACHE_TTL_MS = 60000;

  function _formatarMinutos(min) {
    min = Math.round(Number(min) || 0);
    if (min <= 0) return '';
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m}min`;
  }

  async function _construirTimelineCompleta(livroID) {
    livroID = livroID || null;
    const chaveTL = livroID || '__geral__';
    const cacheado = _timelineEventosCache.get(chaveTL);
    if (cacheado && (Date.now() - cacheado.timestamp) < TIMELINE_CACHE_TTL_MS) return cacheado.eventos;

    const eventos = [];

    // Sessões: filtra direto no banco por livro quando for a Jornada de um
    // livro só, em vez de trazer as sessões de todos os livros à toa.
    let querySess = sb.from('sessoes').select('id,data,hora_inicio,hora_fim,livro_id,paginas_lidas,tempo,local');
    if (livroID) querySess = querySess.eq('livro_id', livroID);
    const { data: sessData, error: eSess } = await querySess;
    if (eSess) throw new Error(eSess.message);

    const ultimaSessaoPorLivro = {};
    const primeiraSessaoPorLivro = {};
    (sessData || []).forEach((s) => {
      if (!s.data) return;
      const dSess = parseDataLocal(s.data);
      if (isNaN(dSess.getTime())) return;
      const minutosInicioSess = _paraMinutosDoDia(s.hora_inicio);
      if (minutosInicioSess > 0) dSess.setHours(Math.floor(minutosInicioSess / 60), minutosInicioSess % 60, 0, 0);
      const livroIDSess = s.livro_id || '';
      if (!livroIDSess) return;

      const atual = ultimaSessaoPorLivro[livroIDSess];
      if (!atual || dSess.getTime() > atual.timestamp) ultimaSessaoPorLivro[livroIDSess] = { timestamp: dSess.getTime(), minutosFim: _paraMinutosDoDia(s.hora_fim) };
      const primeira = primeiraSessaoPorLivro[livroIDSess];
      if (!primeira || dSess.getTime() < primeira.timestamp) primeiraSessaoPorLivro[livroIDSess] = { timestamp: dSess.getTime() };

      // Evento individual da sessão (páginas lidas, tempo, local) — cada
      // sessão de leitura vira um ponto na jornada, não só a 1ª/última.
      const paginasLidasSess = Number(s.paginas_lidas) || 0;
      const tempoMinSess = Number(s.tempo) || 0;
      let detalheSess = paginasLidasSess > 0
        ? `${paginasLidasSess} página${paginasLidasSess === 1 ? '' : 's'} lida${paginasLidasSess === 1 ? '' : 's'}`
        : 'Sessão de leitura';
      const tempoFormatado = _formatarMinutos(tempoMinSess);
      if (tempoFormatado) detalheSess += ` · ${tempoFormatado}`;
      if (s.local) detalheSess += ` · ${s.local}`;
      eventos.push({ tipo: 'sessao-leitura', data: dSess.toISOString(), livroID: livroIDSess, id: s.id, detalhe: detalheSess, icone: 'fas fa-book-reader', titulo: null, urlCapa: null, temHora: minutosInicioSess > 0 });
    });

    const livrosMap = {};
    let queryLivros = sb.from('livros').select('id,titulo,autor,url_capa,imagem_capa,data_cadastro,data_inicio,status,data_termino');
    if (livroID) queryLivros = queryLivros.eq('id', livroID);
    const { data: livrosData, error: eLivros } = await queryLivros;
    if (eLivros) throw new Error(eLivros.message);
    (livrosData || []).forEach((l) => {
      const titulo = l.titulo || 'Sem título';
      const autor = l.autor || '';
      const urlCapa = l.url_capa || l.imagem_capa || '';
      livrosMap[l.id] = { titulo, urlCapa };

      if (l.data_cadastro) {
        const dCad = new Date(l.data_cadastro);
        if (!isNaN(dCad.getTime())) eventos.push({ tipo: 'livro', data: dCad.toISOString(), titulo, detalhe: 'Adicionado à biblioteca' + (autor ? ' — ' + autor : ''), icone: 'fas fa-book', livroID: l.id, urlCapa });
      }
      const primeiraSessao = primeiraSessaoPorLivro[l.id];
      let dInicio = primeiraSessao ? new Date(primeiraSessao.timestamp) : (l.data_inicio ? parseDataLocal(l.data_inicio) : null);
      if (dInicio && !isNaN(dInicio.getTime())) eventos.push({ tipo: 'livro-comecou', data: dInicio.toISOString(), titulo, detalhe: 'Começou a ler' + (autor ? ' — ' + autor : ''), icone: 'fas fa-book-open', livroID: l.id, urlCapa });

      if (l.status === 'Finalizado' || l.status === 'Abandonado') {
        let dFinal = l.data_termino ? parseDataLocal(l.data_termino) : null;
        const ultimaSessao = ultimaSessaoPorLivro[l.id];
        if (ultimaSessao) {
          dFinal = new Date(ultimaSessao.timestamp);
          if (ultimaSessao.minutosFim > 0) dFinal.setHours(Math.floor(ultimaSessao.minutosFim / 60), ultimaSessao.minutosFim % 60, 0, 0);
        }
        if (dFinal && !isNaN(dFinal.getTime())) {
          if (l.status === 'Finalizado') {
            eventos.push({ tipo: 'livro-finalizado', data: dFinal.toISOString(), titulo, detalhe: 'Livro finalizado' + (autor ? ' — ' + autor : ''), icone: 'fas fa-flag-checkered', livroID: l.id, urlCapa });
          } else {
            eventos.push({ tipo: 'livro-abandonado', data: dFinal.toISOString(), titulo, detalhe: 'Livro abandonado' + (autor ? ' — ' + autor : ''), icone: 'fas fa-pause-circle', livroID: l.id, urlCapa });
          }
        }
      }
    });

    // Conclusões/abandonos de ciclos ANTERIORES (ex.: livro em releitura):
    // o evento atual já entra pela ficha acima; os antigos vêm do
    // histórico de eventos, sem duplicar o do ciclo corrente.
    try {
      let queryEv = sb.from('eventos_leitura').select('livro_id,tipo,data,motivo')
        .in('tipo', ['termino', 'abandono']);
      if (livroID) queryEv = queryEv.eq('livro_id', livroID);
      const { data: evData } = await queryEv;
      const statusPorLivro = {};
      (livrosData || []).forEach((l) => { statusPorLivro[l.id] = l; });
      (evData || []).forEach((ev) => {
        if (!ev.livro_id || !ev.data) return;
        const livroEv = statusPorLivro[ev.livro_id];
        if (!livroEv) return;
        const ehDoCicloAtual = (ev.tipo === 'termino' && livroEv.status === 'Finalizado')
          || (ev.tipo === 'abandono' && livroEv.status === 'Abandonado');
        if (ehDoCicloAtual && ev.data === livroEv.data_termino) return;
        const dEv = parseDataLocal(ev.data);
        if (!dEv || isNaN(dEv.getTime())) return;
        const infoEv = livrosMap[ev.livro_id] || { titulo: 'Livro', urlCapa: '' };
        eventos.push({
          tipo: ev.tipo === 'termino' ? 'livro-finalizado' : 'livro-abandonado',
          data: dEv.toISOString(), titulo: infoEv.titulo,
          detalhe: (ev.tipo === 'termino' ? 'Livro finalizado (ciclo anterior)' : 'Leitura abandonada' + (ev.motivo ? ' — ' + ev.motivo : '')),
          icone: ev.tipo === 'termino' ? 'fas fa-flag-checkered' : 'fas fa-pause-circle',
          livroID: ev.livro_id, urlCapa: infoEv.urlCapa
        });
      });
    } catch (e) { console.warn('Eventos de ciclos anteriores não carregados:', e); }

    // As sessões foram montadas antes do livrosMap ficar pronto — completa
    // título/capa delas agora.
    eventos.forEach((ev) => {
      if (ev.tipo === 'sessao-leitura') {
        const info = livrosMap[ev.livroID] || { titulo: 'Livro removido', urlCapa: '' };
        ev.titulo = info.titulo;
        ev.urlCapa = info.urlCapa;
      }
    });

    let queryAnot = sb.from('anotacoes').select('id,data,livro_id,resumo,trecho,categoria');
    if (livroID) queryAnot = queryAnot.eq('livro_id', livroID);
    const { data: anotData, error: eAnot } = await queryAnot;
    if (eAnot) throw new Error(eAnot.message);
    (anotData || []).forEach((a) => {
      if (!a.data) return;
      const dAnot = new Date(a.data);
      if (isNaN(dAnot.getTime())) return;
      const infoLivroAnot = livrosMap[a.livro_id] || { titulo: 'Livro removido', urlCapa: '' };
      let textoAnot = (a.resumo || a.trecho || '').toString();
      if (textoAnot.length > 120) textoAnot = textoAnot.slice(0, 117) + '...';
      eventos.push({ tipo: 'anotacao', data: dAnot.toISOString(), titulo: infoLivroAnot.titulo, detalhe: (a.categoria || 'Anotação') + (textoAnot ? ': ' + textoAnot : ''), icone: 'fas fa-sticky-note', livroID: a.livro_id, id: a.id, urlCapa: infoLivroAnot.urlCapa });
    });

    // Conquistas não têm vínculo com livro no banco (tabela `conquistas` não
    // tem livro_id) — por isso só entram na Jornada geral, nunca na de um
    // livro específico.
    if (!livroID) {
      const conqData = await todos('conquistas', 'nome,descricao,data_conquistada');
      conqData.forEach((c) => {
        if (!c.data_conquistada) return;
        const dConq = new Date(c.data_conquistada);
        if (isNaN(dConq.getTime())) return;
        eventos.push({ tipo: 'conquista', data: dConq.toISOString(), titulo: c.nome || 'Conquista', detalhe: c.descricao || '', icone: 'fas fa-trophy', livroID: null, urlCapa: '' });
      });
    }

    eventos.sort((a, b) => new Date(b.data) - new Date(a.data));
    _timelineEventosCache.set(chaveTL, { timestamp: Date.now(), eventos });
    return eventos;
  }
  async function obterTimelineAtividades(antesDe, limite, livroID) {
    limite = Number(limite) || 20;
    const todosEventos = await _construirTimelineCompleta(livroID || null);
    const cursor = antesDe ? new Date(antesDe) : null;
    const filtrados = (cursor && !isNaN(cursor.getTime())) ? todosEventos.filter((ev) => new Date(ev.data) < cursor) : todosEventos;
    return { itens: filtrados.slice(0, limite), temMais: filtrados.length > limite };
  }
  async function obterCalendarioLeitura(ano, mes) {
    const livrosMap = {};
    const livrosData = await todos('livros', 'id,titulo,url_capa');
    livrosData.forEach((l) => { livrosMap[l.id] = { titulo: l.titulo || 'Sem título', urlCapa: l.url_capa || '' }; });

    const sessoesData = await todos('sessoes', 'data,livro_id');
    const calendario = {};
    sessoesData.forEach((s) => {
      const dataSess = parseDataLocal(s.data);
      if (isNaN(dataSess.getTime())) return;
      if (dataSess.getFullYear() !== ano || dataSess.getMonth() + 1 !== mes) return;
      const dateStr = formatDataLocal(dataSess);
      if (!calendario[dateStr]) calendario[dateStr] = [];
      const jaExiste = calendario[dateStr].some((l) => l.id === s.livro_id);
      if (!jaExiste && livrosMap[s.livro_id]) calendario[dateStr].push({ id: s.livro_id, titulo: livrosMap[s.livro_id].titulo, urlCapa: livrosMap[s.livro_id].urlCapa });
    });

    const anotacoesData = await todos('anotacoes', 'categoria,trecho,comentario,data');
    const citacoes = [];
    anotacoesData.forEach((a) => {
      const cat = a.categoria || ''; const trecho = a.trecho || ''; const comentario = a.comentario || '';
      if (cat !== 'Citação' && !trecho && !comentario) return;
      const dataAnot = new Date(a.data);
      if (isNaN(dataAnot.getTime())) return;
      if (dataAnot.getFullYear() !== ano || dataAnot.getMonth() + 1 !== mes) return;
      const anotDateStr = formatDataLocal(dataAnot);
      if (!citacoes.includes(anotDateStr)) citacoes.push(anotDateStr);
    });
    return { dias: calendario, citacoes };
  }
  async function listarLocais() {
    const livrosMap = {};
    const livrosData = await todos('livros', 'id,titulo,url_capa');
    livrosData.forEach((l) => { livrosMap[l.id] = { titulo: l.titulo || '', capa: l.url_capa || '' }; });

    const data = await todos('sessoes', 'local,paginas_lidas,tempo,livro_id');
    const locaisMap = {};
    data.forEach((s) => {
      const local = (s.local || '').trim();
      if (!local) return;
      if (!locaisMap[local]) locaisMap[local] = { local, sessoes: 0, paginas: 0, minutos: 0, livros: {}, ultimoLivroID: null };
      locaisMap[local].sessoes++;
      locaisMap[local].paginas += Number(s.paginas_lidas) || 0;
      locaisMap[local].minutos += Number(s.tempo) || 0;
      if (s.livro_id) { locaisMap[local].livros[s.livro_id] = true; locaisMap[local].ultimoLivroID = s.livro_id; }
    });

    const resultado = Object.values(locaisMap).map((l) => {
      const infoLivro = livrosMap[l.ultimoLivroID] || { titulo: '', capa: '' };
      return {
        local: l.local, sessoes: l.sessoes, paginas: l.paginas, horas: (l.minutos / 60).toFixed(1), minutos: l.minutos,
        livrosUnicos: Object.keys(l.livros).length, ultimoLivro: infoLivro.titulo, ultimaCapa: infoLivro.capa
      };
    });
    resultado.sort((a, b) => b.paginas - a.paginas);
    return resultado;
  }

  // Sessões que têm local informado (para o mapa filtrar por período/livro no próprio navegador).
  async function sessoesDosLocais() {
    const livrosData = await todos('livros', 'id,titulo,url_capa');
    const livros = livrosData.map((l) => ({ id: l.id, titulo: l.titulo || '', capa: l.url_capa || '' }));
    const data = await todos('sessoes', 'local,paginas_lidas,tempo,data,livro_id');
    const sessoes = data
      .filter((s) => (s.local || '').trim())
      .map((s) => ({ local: s.local.trim(), paginas: Number(s.paginas_lidas) || 0, minutos: Number(s.tempo) || 0, data: s.data || '', livroId: s.livro_id || null }));
    return { sessoes, livros };
  }

  // ========== ANOTAÇÕES / CITAÇÕES ==========
  async function adicionarAnotacao(a) {
    const row = { livro_id: a.livroID || null, capitulo: a.capitulo || '', pagina: a.pagina || '', categoria: a.categoria || 'Geral', resumo: a.resumo || '', trecho: a.trecho || '', comentario: a.comentario || '', imagem: a.imagem || '' };
    const { data, error } = await sb.from('anotacoes').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', id: data.id };
  }
  async function atualizarAnotacao(a) {
    if (!a || !a.id) throw new Error('Anotação sem identificação.');
    const row = { livro_id: a.livroID || null, capitulo: a.capitulo || '', pagina: a.pagina || '', categoria: a.categoria || 'Geral', resumo: a.resumo || '', trecho: a.trecho || '', comentario: a.comentario || '' };
    const { data, error } = await sb.from('anotacoes').update(row).eq('id', a.id).select('*').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', anotacao: {
      ID: data.id, LivroID: data.livro_id, 'Capítulo': data.capitulo || '', 'Página': data.pagina || '', Categoria: data.categoria || '',
      Resumo: data.resumo || '', Trecho: data.trecho || '', 'Comentário': data.comentario || '', Imagem: data.imagem || '', Data: data.data || ''
    } };
  }
  async function excluirAnotacao(id) {
    if (!id) throw new Error('Anotação sem identificação.');
    const { error } = await sb.from('anotacoes').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }
  async function listarAnotacoes(livroID) {
    let query = sb.from('anotacoes').select('*').order('data', { ascending: false });
    if (livroID) query = query.eq('livro_id', livroID);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data || []).map((a) => ({
      ID: a.id, LivroID: a.livro_id, 'Capítulo': a.capitulo || '', 'Página': a.pagina || '', Categoria: a.categoria || '',
      Resumo: a.resumo || '', Trecho: a.trecho || '', 'Comentário': a.comentario || '', Imagem: a.imagem || '', Data: a.data || ''
    }));
  }
  async function adicionarCitacao(c) {
    const row = { livro_id: c.livroID || null, trecho: c.trecho || '', pagina: c.pagina || '', comentario: c.comentario || '' };
    const { data, error } = await sb.from('citacoes').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', id: data.id };
  }
  async function listarCitacoes() {
    const { data, error } = await sb.from('citacoes').select('*').order('data', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map((c) => ({ ID: c.id, LivroID: c.livro_id, Trecho: c.trecho || '', 'Página': c.pagina || '', 'Comentário': c.comentario || '', Data: c.data || '' }));
  }

  // ========== DESEJOS ==========
  async function adicionarDesejo(d) {
    const row = { titulo: d.titulo || '', autor: d.autor || '', prioridade: d.prioridade || 'Média', preco: d.preco || null, link: d.link || '', onde_comprar: d.ondeComprar || '', observacoes: d.observacoes || '' };
    const { data, error } = await sb.from('desejos').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', id: data.id };
  }
  async function listarDesejos() {
    const data = await todos('desejos');
    const ordemPrioridade = { Alta: 1, 'Média': 2, Baixa: 3 };
    const desejos = data.map((d) => ({
      ID: d.id, Título: d.titulo || '', Autor: d.autor || '', Prioridade: d.prioridade || '', 'Preço': d.preco ?? '',
      Link: d.link || '', OndeComprar: d.onde_comprar || '', Observações: d.observacoes || ''
    }));
    desejos.sort((a, b) => (ordemPrioridade[a.Prioridade] || 99) - (ordemPrioridade[b.Prioridade] || 99));
    return desejos;
  }
  async function removerDesejo(id) {
    const { error } = await sb.from('desejos').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }
  async function moverParaBiblioteca(desejo) {
    await removerDesejo(desejo.id);
    const book = { titulo: desejo.titulo, autor: desejo.autor, status: 'Quero ler', preco: desejo.preco || '', observacoes: desejo.observacoes || '', localCompra: desejo.ondeComprar || '' };
    return adicionarLivro(book);
  }

  // ========== EMPRÉSTIMOS ==========
  async function adicionarEmprestimo(e) {
    const row = { livro_id: e.livroID || null, para_quem: e.paraQuem || '', data_emprestimo: e.dataEmprestimo || formatDataLocal(new Date()), previsao_devolucao: e.previsaoDevolucao || null, status: 'Emprestado' };
    const { data, error } = await sb.from('emprestimos').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', id: data.id };
  }
  async function listarEmprestimos() {
    const data = await todos('emprestimos');
    const hoje = new Date();
    const emprestimos = data.map((e) => {
      let status = e.status;
      if (status === 'Emprestado' && e.previsao_devolucao) {
        const previsao = parseDataLocal(e.previsao_devolucao);
        if (hoje > previsao) status = 'Atrasado';
      }
      return { ID: e.id, LivroID: e.livro_id, ParaQuem: e.para_quem || '', 'DataEmpréstimo': e.data_emprestimo || '', 'PrevisãoDevolução': e.previsao_devolucao || '', Status: status };
    });
    const ordemStatus = { Atrasado: 0, Emprestado: 1, Devolvido: 2 };
    emprestimos.sort((a, b) => (ordemStatus[a.Status] || 99) - (ordemStatus[b.Status] || 99) || parseDataLocal(b['DataEmpréstimo']) - parseDataLocal(a['DataEmpréstimo']));
    return emprestimos;
  }
  async function devolverEmprestimo(id) {
    const { error } = await sb.from('emprestimos').update({ status: 'Devolvido' }).eq('id', id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  // ========== CONFIGURAÇÕES ==========
  async function salvarConfiguracao(chave, valor) {
    const user_id = await uidAtual();
    const { error } = await sb.from('configuracoes').upsert({ user_id, chave, valor }, { onConflict: 'user_id,chave' });
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }
  async function obterConfiguracoes() {
    const data = await todos('configuracoes');
    const config = {};
    data.forEach((c) => { config[c.chave] = c.valor; });
    return config;
  }
  async function setLivroAtual(livroID) { return salvarConfiguracao('livroAtualID', livroID); }
  async function salvarCoordenadaLocal(local, coordenada) {
    return salvarConfiguracao('local_coord_' + local.replace(/\s+/g, '_'), coordenada);
  }

  // ========== BACKUP ==========
  async function exportarBackup() {
    const tabelas = ['livros', 'obras', 'edicoes', 'exemplares', 'leituras', 'eventos_leitura', 'conteudos', 'colecoes_livros', 'relacoes_obras', 'auditoria_ignoradas', 'sessoes', 'anotacoes', 'metas', 'conquistas', 'configuracoes', 'desejos', 'emprestimos', 'citacoes'];
    const backup = {};
    for (const t of tabelas) backup[t] = await todos(t);
    return backup;
  }
  async function importarBackup(backupData) {
    const tabelas = ['livros', 'obras', 'edicoes', 'exemplares', 'leituras', 'eventos_leitura', 'conteudos', 'colecoes_livros', 'relacoes_obras', 'auditoria_ignoradas', 'sessoes', 'anotacoes', 'metas', 'conquistas', 'configuracoes', 'desejos', 'emprestimos', 'citacoes'];
    for (const t of tabelas) {
      if (!backupData[t] || !backupData[t].length) continue;
      const linhas = backupData[t].map(({ user_id, ...resto }) => resto);
      const { error } = await sb.from(t).insert(linhas);
      if (error) throw new Error('Falha ao importar ' + t + ': ' + error.message);
    }
    return { status: 'ok' };
  }

  // ========== PROXY DE IMAGEM / DICIONÁRIO (via Edge Function) ==========
  async function tokenAtual() {
    const { data } = await sb.auth.getSession();
    return (data && data.session && data.session.access_token) || SUPABASE_KEY;
  }
  async function _chamarEdgeFunction(corpo) {
    const resp = await fetch(EDGE_FUNCTION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + (await tokenAtual()) },
      body: JSON.stringify(corpo)
    });
    return resp.json();
  }
  async function proxyImagem(url) { return _chamarEdgeFunction({ acao: 'proxyImage', url }); }
  async function buscarPalavra(palavra) { return _chamarEdgeFunction({ acao: 'buscarPalavra', palavra }); }

  // ========== BINGO LITERÁRIO ==========
  // Os textos dos 200 desafios ficam em js/bingo-dados.js (só no cliente);
  // aqui só guardamos tema/índice/ciclo + um snapshot do texto sorteado.
  function _mapBingoRow(r) {
    return {
      id: r.id, tema: r.tema, indice: r.indice, ciclo: r.ciclo, texto: r.texto,
      status: r.status, livro_id: r.livro_id, livro_titulo: (r.livros && r.livros.titulo) || null,
      sorteado_em: r.sorteado_em, concluido_em: r.concluido_em
    };
  }
  async function bingoObterEstado() {
    const [estadoResp, desafiosResp] = await Promise.all([
      sb.from('bingo_estado').select('*').maybeSingle(),
      sb.from('bingo_desafios').select('id,tema,indice,ciclo,status,livro_id,sorteado_em,concluido_em,texto,livros(titulo)')
    ]);
    if (estadoResp.error) throw new Error(estadoResp.error.message);
    if (desafiosResp.error) throw new Error(desafiosResp.error.message);
    return {
      ultimosTemas: (estadoResp.data && estadoResp.data.ultimos_temas) || [],
      desafios: (desafiosResp.data || []).map(_mapBingoRow)
    };
  }
  async function bingoSortear(tema, textos) {
    if (!tema || !Array.isArray(textos) || !textos.length) return { erro: 'Dados do tema inválidos.' };
    const { data: estadoRow, error: eEstado } = await sb.from('bingo_estado').select('*').maybeSingle();
    if (eEstado) throw new Error(eEstado.message);
    const ultimosTemas = (estadoRow && estadoRow.ultimos_temas) || [];
    if (ultimosTemas.includes(tema)) {
      return { erro: 'Este tema ainda está bloqueado. Sorteie os outros temas primeiro.' };
    }

    const { data: doTema, error: eDoTema } = await sb.from('bingo_desafios')
      .select('indice, ciclo').eq('tema', tema).order('ciclo', { ascending: false });
    if (eDoTema) throw new Error(eDoTema.message);

    let ciclo = 1;
    let indicesSorteados = [];
    if (doTema && doTema.length) {
      ciclo = doTema[0].ciclo;
      indicesSorteados = doTema.filter(d => d.ciclo === ciclo).map(d => d.indice);
    }

    let cicloNovo = false;
    if (indicesSorteados.length >= textos.length) {
      ciclo += 1;
      indicesSorteados = [];
      cicloNovo = true;
    }

    const disponiveis = [];
    for (let i = 0; i < textos.length; i++) if (!indicesSorteados.includes(i)) disponiveis.push(i);
    const indiceEscolhido = disponiveis[Math.floor(Math.random() * disponiveis.length)];
    const texto = textos[indiceEscolhido];

    const { data: inserido, error: eInsert } = await sb.from('bingo_desafios')
      .insert({ tema, indice: indiceEscolhido, ciclo, texto, status: 'sorteado' })
      .select('id,tema,indice,ciclo,status,livro_id,sorteado_em,concluido_em,texto')
      .single();
    if (eInsert) throw new Error(eInsert.message);

    const ultimosTemasAtualizados = [tema, ...ultimosTemas].slice(0, 3);
    const { error: eUpsert } = await sb.from('bingo_estado').upsert({ user_id: await uidAtual(), ultimos_temas: ultimosTemasAtualizados }, { onConflict: 'user_id' });
    if (eUpsert) throw new Error(eUpsert.message);

    return { status: 'ok', desafio: _mapBingoRow(inserido), cicloNovo, ultimosTemas: ultimosTemasAtualizados };
  }
  async function bingoConcluir(id, livroId) {
    const patch = { status: 'concluido', concluido_em: new Date().toISOString(), livro_id: livroId || null };
    const { data, error } = await sb.from('bingo_desafios').update(patch).eq('id', id)
      .select('id,tema,indice,ciclo,status,livro_id,sorteado_em,concluido_em,texto,livros(titulo)').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', desafio: _mapBingoRow(data) };
  }
  async function bingoDesfazerConclusao(id) {
    const { data, error } = await sb.from('bingo_desafios')
      .update({ status: 'sorteado', concluido_em: null, livro_id: null }).eq('id', id)
      .select('id,tema,indice,ciclo,status,livro_id,sorteado_em,concluido_em,texto').single();
    if (error) throw new Error(error.message);
    return { status: 'ok', desafio: _mapBingoRow(data) };
  }

  // ========== AUDITORIA DE CATALOGAÇÃO (Etapa 4, ideia 9) ==========
  // Somente leitura: agrega livros + camadas do usuário logado (RLS) em
  // consultas paralelas (sem N+1); o cálculo das pendências é no cliente
  // (js/auditoria.js). Escritas só as pedidas pelo usuário na tela:
  // ignorar/desfazer e aplicar grafia de autor/editora.
  async function auditoriaCatalogacao() {
    const tabelas = ['livros', 'obras', 'edicoes', 'exemplares',
      'colecoes_livros', 'emprestimos'];
    const resultados = await Promise.all(tabelas.map(t => sb.from(t).select('*')));
    const dados = {};
    tabelas.forEach((t, i) => {
      if (resultados[i].error) throw new Error(resultados[i].error.message);
      dados[t === 'colecoes_livros' ? 'colecoes' : t] = resultados[i].data || [];
    });
    // Ignoradas: se a tabela ainda não existir, audita sem elas.
    try {
      const { data, error } = await sb.from('auditoria_ignoradas').select('*');
      dados.ignoradas = error ? [] : (data || []);
    } catch (e) { dados.ignoradas = []; }
    return dados;
  }
  async function auditoriaIgnorar(dados) {
    const user_id = await uidAtual();
    const { error } = await sb.from('auditoria_ignoradas').upsert(
      { user_id, chave: dados.chave, livro_id: dados.livroID || null,
        tipo: dados.tipo || null },
      { onConflict: 'user_id,chave' });
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }
  async function auditoriaDesignorar(dados) {
    const user_id = await uidAtual();
    const { error } = await sb.from('auditoria_ignoradas').delete()
      .eq('user_id', user_id).eq('chave', dados.chave);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }
  // Aplica a grafia escolhida só nos registros do próprio usuário
  // (RLS + filtro user_id), em livros e na camada correspondente.
  async function auditoriaAplicarGrafia(dados) {
    const campo = dados.campo === 'editora' ? 'editora' : 'autor';
    const de = String(dados.de || '').trim();
    const para = String(dados.para || '').trim();
    if (!de || !para || de === para) throw new Error('Grafia inválida.');
    const user_id = await uidAtual();
    const camada = campo === 'autor' ? 'obras' : 'edicoes';
    const [rLivros, rCamada] = await Promise.all([
      sb.from('livros').update({ [campo]: para })
        .eq('user_id', user_id).eq(campo, de).select('id'),
      sb.from(camada).update({ [campo]: para })
        .eq('user_id', user_id).eq(campo, de).select('id')
    ]);
    if (rLivros.error) throw new Error(rLivros.error.message);
    if (rCamada.error) throw new Error(rCamada.error.message);
    return { status: 'ok',
      atualizados: (rLivros.data || []).length,
      camadaAtualizados: (rCamada.data || []).length };
  }

  // ========== DISPATCHER ==========
  async function processar(dados) {
    switch (dados.acao) {
      case 'addBook': return adicionarLivro(dados.book);
      case 'listBooks': return listarLivros();
      case 'addSession': return adicionarSessao(dados.sessao);
      case 'dashboard': return obterDashboard();
      case 'listAllBooks': return listarLivrosCompleto();
      case 'stats': return obterEstatisticas(dados.ano);
      case 'saveGoal': return salvarMeta(dados.meta);
      case 'getGoals': return obterMetas();
      case 'checkAchievements': return verificarConquistas(dados.origem || 'manual');
      case 'listAchievements': return listarConquistas();
      case 'addNote': return adicionarAnotacao(dados.anotacao);
      case 'listNotes': return listarAnotacoes(dados.livroID || null);
      case 'updateNote': return atualizarAnotacao(dados.anotacao);
      case 'deleteNote': return excluirAnotacao(dados.id);
      case 'addQuote': return adicionarCitacao(dados.citacao);
      case 'listQuotes': return listarCitacoes();
      case 'addWish': return adicionarDesejo(dados.desejo);
      case 'listWishes': return listarDesejos();
      case 'removeWish': return removerDesejo(dados.id);
      case 'moveToLibrary': return moverParaBiblioteca(dados.desejo);
      case 'addLoan': return adicionarEmprestimo(dados.emprestimo);
      case 'listLoans': return listarEmprestimos();
      case 'returnLoan': return devolverEmprestimo(dados.id);
      case 'saveConfig': return salvarConfiguracao(dados.chave, dados.valor);
      case 'getConfigs': return obterConfiguracoes();
      case 'exportBackup': return exportarBackup();
      case 'importBackup': return importarBackup(dados.backup);
      case 'listAllSessions': return listarTodasSessoes();
      case 'listRecentSessions': return listarSessoesRecentes();
      case 'ultimaPaginaLivro': return ultimaPaginaLivro(dados.livroID);
      case 'getSession': return obterSessaoPorId(dados.id);
      case 'updateBook': return atualizarLivro(dados.id, dados.book);
      case 'deleteBook': return excluirLivro(dados.id);
      case 'catalogacaoDoLivro': return catalogacaoDoLivro(dados.livroID);
      case 'adicionarEdicao': return adicionarEdicao(dados);
      case 'adicionarExemplar': return adicionarExemplar(dados);
      case 'atualizarExemplar': return atualizarExemplar(dados);
      case 'adicionarLeitura': return adicionarLeitura(dados);
      case 'atualizarEdicao': return atualizarEdicao(dados);
      case 'atualizarProgressoLeitura': return atualizarProgressoLeitura(dados);
      case 'transicaoLeitura': return transicaoLeitura(dados);
      case 'registrarEventoLeitura': return registrarEventoLeitura(dados);
      case 'excluirEventoLeitura': return excluirEventoLeitura(dados);
      case 'adicionarConteudo': return adicionarConteudo(dados);
      case 'atualizarConteudo': return atualizarConteudo(dados);
      case 'excluirConteudo': return excluirConteudo(dados);
      case 'adicionarColecaoLivro': return adicionarColecaoLivro(dados);
      case 'atualizarColecaoLivro': return atualizarColecaoLivro(dados);
      case 'excluirColecaoLivro': return excluirColecaoLivro(dados);
      case 'adicionarRelacaoObra': return adicionarRelacaoObra(dados);
      case 'excluirRelacaoObra': return excluirRelacaoObra(dados);
      case 'updateSession': return atualizarSessao(dados.id, dados.sessao);
      case 'setLivroAtual': return setLivroAtual(dados.livroID);
      case 'calendario': return obterCalendarioLeitura(dados.ano, dados.mes);
      case 'resumoAno': return obterResumoAno(dados.ano);
      case 'resumoMes': return obterResumoMes(dados.ano, dados.mes);
      case 'cardDia': return obterCardDia(dados.data);
      case 'proxyImage': return proxyImagem(dados.url);
      case 'listarLocais': return listarLocais();
      case 'sessoesDosLocais': return sessoesDosLocais();
      case 'salvarCoordenadaLocal': return salvarCoordenadaLocal(dados.local, dados.coordenada);
      case 'deleteSession': return excluirSessao(dados.id);
      case 'heatmapRecente': return obterHeatmapRecente(dados.dias);
      case 'heatmapAno': return obterHeatmapAno(dados.ano);
      case 'insightsAvancados': return obterInsightsAvancados();
      case 'percepcoes': return obterPercepcoes();
      case 'timelineAtividades': return obterTimelineAtividades(dados.antesDe, dados.limite, dados.livroID);
      case 'buscarPalavra': return buscarPalavra(dados.palavra);
      case 'bingoEstado': return bingoObterEstado();
      case 'bingoSortear': return bingoSortear(dados.tema, dados.textos);
      case 'bingoConcluir': return bingoConcluir(dados.id, dados.livroId);
      case 'bingoDesfazerConclusao': return bingoDesfazerConclusao(dados.id);
      case 'auditoriaCatalogacao': return auditoriaCatalogacao();
      case 'auditoriaIgnorar': return auditoriaIgnorar(dados);
      case 'auditoriaDesignorar': return auditoriaDesignorar(dados);
      case 'auditoriaAplicarGrafia': return auditoriaAplicarGrafia(dados);
      default: return { erro: 'Ação desconhecida' };
    }
  }

  async function executar(dados) {
    pendentes++;
    despacharStatus('salvando');
    try {
      const resultado = await processar(dados);
      pendentes = Math.max(0, pendentes - 1);
      if (pendentes === 0) despacharStatus('sincronizado');
      return resultado;
    } catch (e) {
      pendentes = Math.max(0, pendentes - 1);
      despacharStatus('erro');
      return { erro: e.message };
    }
  }

  let _verificandoConquistas = false;
  let _verificacaoConquistasPendente = false;
  function _agendarVerificacaoConquistas() {
    if (_verificandoConquistas) { _verificacaoConquistasPendente = true; return; }
    _verificandoConquistas = true;
    verificarConquistas('acao')
      .catch((e) => console.warn('Verificação de conquistas falhou:', e))
      .finally(() => {
        _verificandoConquistas = false;
        if (_verificacaoConquistasPendente) {
          _verificacaoConquistasPendente = false;
          _agendarVerificacaoConquistas();
        }
      });
  }

  async function enviar(dados) {
    const acao = dados && dados.acao;
    const cacheavel = ACOES_CACHEAVEIS.has(acao);
    const chave = cacheavel ? chaveCache(dados) : null;

    if (cacheavel) {
      const entrada = cache.get(chave);
      if (entrada && (Date.now() - entrada.timestamp) < CACHE_TTL_MS) return entrada.promise;
    }

    const promise = executar(dados);

    if (cacheavel) {
      cache.set(chave, { timestamp: Date.now(), promise });
      promise.catch(() => cache.delete(chave));
    } else {
      promise.then(() => { cache.clear(); _timelineEventosCache.clear(); }).catch(() => {});
      // Aviso de conquista: depois de qualquer ação que pode fechar uma
      // conquista, verifica em segundo plano (sem atrasar o salvamento) e
      // dispara 'conquistas:novas' se algo foi concluído. Uma verificação
      // por vez; se outra ação chegar no meio, roda de novo ao terminar.
      const ACOES_QUE_PODEM_CONQUISTAR = new Set([
        'addBook', 'updateBook', 'addSession', 'updateSession', 'addNote',
        'saveGoal', 'transicaoLeitura', 'adicionarLeitura', 'atualizarProgressoLeitura',
        'adicionarEdicao', 'atualizarEdicao', 'adicionarExemplar', 'atualizarExemplar',
        'adicionarColecaoLivro', 'atualizarColecaoLivro', 'moveToLibrary', 'bingoConcluir'
      ]);
      if (ACOES_QUE_PODEM_CONQUISTAR.has(acao)) {
        promise.then((resultado) => {
          if (resultado && resultado.erro) return;
          _agendarVerificacaoConquistas();
        }).catch(() => {});
      }
    }
    return promise;
  }

  async function testarConexao() {
    try {
      const { error } = await sb.from('livros').select('id').limit(1);
      return error ? { status: 'erro', message: error.message } : { status: 'ok' };
    } catch (e) {
      return { status: 'erro', message: 'Sem comunicação.' };
    }
  }

  return { enviar, testarConexao, _locaisRetrospectiva };
})();
