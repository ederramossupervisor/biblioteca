// Auditoria de catalogação (Etapa 4, ideia 9).
//
// Somente leitura: calcula pendências a partir de livros + camadas
// (obras/edicoes/exemplares/colecoes_livros/emprestimos) do usuário logado
// (RLS) e NADA corrige automaticamente. As únicas escritas são as que o
// usuário pede na tela: ignorar/desfazer uma pendência e aplicar uma grafia
// de autor/editora após confirmação explícita.
//
// `calcular(dados)` é puro (sem DOM/rede) para poder ser testado com dados
// sintéticos e rodado sobre uma exportação somente-leitura.
const AuditoriaCatalogacao = (() => {
  // ---------- normalização / similaridade ----------
  function norm(valor) {
    return String(valor === null || valor === undefined ? '' : valor)
      .trim().replace(/\s+/g, ' ').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[.,;:'"“”‘’()\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function vazio(v) { return v === null || v === undefined || String(v).trim() === ''; }
  function num(v) { const n = Number(v); return isNaN(n) ? 0 : n; }
  function distancia(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 99;
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return dp[a.length][b.length];
  }
  // Grafias "a mesma coisa escrita de dois jeitos": iguais após normalizar
  // caixa/acentos/pontuação, ou quase iguais (distância <= 2, mesmo início).
  function grafiasParecidas(a, b) {
    const na = norm(a), nb = norm(b);
    if (!na || !nb || na === nb) return na === nb && !!na;
    if (na[0] !== nb[0] || Math.min(na.length, nb.length) < 6) return false;
    return distancia(na, nb) <= 2;
  }

  const TIPOS = {
    'sem-autor': 'Sem autor', 'sem-editora': 'Sem editora',
    'sem-ano-edicao': 'Sem ano da edição', 'sem-paginas': 'Sem número de páginas',
    'sem-capa': 'Sem capa', 'sem-genero': 'Sem gênero',
    'sem-subgenero': 'Sem subgênero', 'sem-isbn': 'Sem ISBN',
    'sem-tradutor': 'Edição traduzida sem tradutor',
    'sem-titulo-original': 'Sem título original',
    'sem-ano-primeira-publicacao': 'Sem ano da 1ª publicação',
    'sem-idioma-original': 'Sem idioma original',
    'sem-origem-exemplar': 'Exemplar sem origem',
    'sem-localizacao-exemplar': 'Exemplar sem localização',
    'sem-conservacao-exemplar': 'Exemplar sem conservação',
    'ano-edicao-antes-primeira': 'Ano da edição anterior à 1ª publicação',
    'termino-sem-finalizado': 'Data de término sem status Finalizado',
    'finalizado-sem-termino': 'Finalizado sem data de término',
    'em-leitura-sem-inicio': 'Em leitura/pausa sem data de início',
    'paginas-lidas-excedem': 'Páginas lidas acima do total do livro',
    'nota-nao-finalizado': 'Nota em livro não finalizado',
    'volume-sem-total': 'Volume sem total (ou total sem número)',
    'volume-duplicado': 'Número de volume duplicado na obra',
    'volume-faltante': 'Volume faltante na obra',
    'volume-fora-do-total': 'Volume fora do total da obra',
    'colecao-numero-duplicado': 'Número duplicado na coleção/série',
    'colecao-fora-do-total': 'Número fora do total da coleção/série',
    'emprestimo-sem-exemplar': 'Empréstimo ativo sem livro/exemplar',
    'exemplar-emprestado-sem-emprestimo': 'Exemplar emprestado sem empréstimo ativo',
    'grafia-autor': 'Autor grafado de dois jeitos',
    'grafia-editora': 'Editora grafada de dois jeitos',
    'duplicado-isbn': 'Duplicado provável (mesmo ISBN)',
    'duplicado-titulo-autor': 'Duplicado provável (título + autor)',
    'capa-repetida': 'Mesma capa em livros diferentes'
  };
  const CAMPOS_CHAVE = ['autor', 'editora', 'ano', 'paginas', 'capa', 'genero', 'isbn'];

  function calcular(dados) {
    const livros = (dados && dados.livros) || [];
    const obras = (dados && dados.obras) || [];
    const edicoes = (dados && dados.edicoes) || [];
    const exemplares = (dados && dados.exemplares) || [];
    const colecoes = (dados && dados.colecoes) || [];
    const emprestimos = (dados && dados.emprestimos) || [];
    const ignoradas = new Set(((dados && dados.ignoradas) || [])
      .map(i => (typeof i === 'string' ? i : i.chave)));

    const obraPorLivro = {}, edicaoPorLivro = {}, exemplarPorLivro = {};
    obras.forEach(o => { if (o.livro_origem_id) obraPorLivro[o.livro_origem_id] = o; });
    edicoes.forEach(e => { if (e.livro_id) edicaoPorLivro[e.livro_id] = e; });
    exemplares.forEach(x => { if (x.livro_id) exemplarPorLivro[x.livro_id] = x; });

    const itens = [];
    const add = (tipo, severidade, livro, problema, extra) => {
      const item = Object.assign({
        chave: tipo + ':' + (livro ? livro.id : 'sem-livro') +
          (extra && extra.chaveExtra ? ':' + extra.chaveExtra : ''),
        tipo, rotuloTipo: TIPOS[tipo] || tipo, severidade,
        livroID: livro ? livro.id : null,
        livroTitulo: livro ? (livro.titulo || '(sem título)') : '(sem livro)',
        problema
      }, extra || {});
      delete item.chaveExtra;
      item.ignorada = ignoradas.has(item.chave);
      itens.push(item);
      return item;
    };

    let completosChave = 0;
    livros.forEach(l => {
      const obra = obraPorLivro[l.id] || {};
      const edicao = edicaoPorLivro[l.id] || {};
      const exemplar = exemplarPorLivro[l.id] || null;
      const autor = l.autor || obra.autor;
      const editora = l.editora || edicao.editora;
      const ano = l.ano || edicao.ano;
      const paginas = num(l.numero_paginas) || num(edicao.numero_paginas);
      const capa = l.url_capa || l.imagem_capa || edicao.url_capa || edicao.imagem_capa;
      const genero = l.genero || obra.genero;
      const subgenero = l.subgenero || obra.subgenero;
      const isbn = l.isbn || edicao.isbn;
      const idiomaEdicao = l.idioma || edicao.idioma;
      const idiomaOriginal = obra.idioma_original;

      const chaveOk = { autor: !vazio(autor), editora: !vazio(editora), ano: !vazio(ano),
        paginas: paginas > 0, capa: !vazio(capa), genero: !vazio(genero), isbn: !vazio(isbn) };
      if (CAMPOS_CHAVE.every(c => chaveOk[c])) completosChave++;

      // a) campos faltantes
      if (vazio(autor)) add('sem-autor', 'media', l, 'Autor não informado.');
      if (vazio(editora)) add('sem-editora', 'media', l, 'Editora não informada.');
      if (vazio(ano)) add('sem-ano-edicao', 'media', l, 'Ano da edição não informado.');
      if (!(paginas > 0)) add('sem-paginas', 'media', l, 'Número de páginas não informado.');
      if (vazio(capa)) add('sem-capa', 'media', l, 'Sem capa (nem URL nem imagem).');
      if (vazio(genero)) add('sem-genero', 'media', l, 'Gênero não informado.');
      if (vazio(subgenero)) add('sem-subgenero', 'baixa', l, 'Subgênero não informado.');
      if (vazio(isbn)) add('sem-isbn', 'baixa', l, 'ISBN não informado.');
      const traduzida = !vazio(idiomaOriginal) && !vazio(idiomaEdicao) &&
        norm(idiomaOriginal) !== norm(idiomaEdicao);
      if (traduzida && vazio(edicao.tradutor)) {
        add('sem-tradutor', 'baixa', l,
          `Edição em ${idiomaEdicao} de obra em ${idiomaOriginal}, sem tradutor informado.`);
      }
      if (vazio(obra.titulo_original)) add('sem-titulo-original', 'baixa', l, 'Título original não informado.');
      if (!num(obra.ano_primeira_publicacao)) {
        add('sem-ano-primeira-publicacao', 'baixa', l, 'Ano da 1ª publicação não informado.');
      }
      if (vazio(idiomaOriginal)) add('sem-idioma-original', 'baixa', l, 'Idioma original não informado.');
      if (!exemplar || vazio(exemplar.origem)) {
        add('sem-origem-exemplar', 'baixa', l, 'Origem do exemplar não informada.');
      }
      if (!exemplar || vazio(exemplar.localizacao)) {
        add('sem-localizacao-exemplar', 'baixa', l, 'Localização do exemplar não informada.');
      }
      if (!exemplar || vazio(exemplar.conservacao)) {
        add('sem-conservacao-exemplar', 'baixa', l, 'Conservação do exemplar não informada.');
      }

      // b) inconsistências
      const anoEdicao = num(String(ano || '').match(/\d{4}/)?.[0]);
      const anoPrimeira = num(obra.ano_primeira_publicacao);
      if (anoEdicao && anoPrimeira && anoEdicao < anoPrimeira) {
        add('ano-edicao-antes-primeira', 'alta', l,
          `Edição de ${anoEdicao}, anterior à 1ª publicação (${anoPrimeira}).`);
      }
      const status = String(l.status || '').trim();
      if (!vazio(l.data_termino) && status !== 'Finalizado') {
        add('termino-sem-finalizado', 'alta', l,
          `Tem data de término, mas o status é “${status || '—'}”.`);
      }
      if (status === 'Finalizado' && vazio(l.data_termino)) {
        add('finalizado-sem-termino', 'media', l, 'Finalizado, mas sem data de término.');
      }
      if (['Lendo', 'Relendo', 'Pausado'].includes(status) && vazio(l.data_inicio)) {
        add('em-leitura-sem-inicio', 'media', l, `Status “${status}” sem data de início.`);
      }
      if (paginas > 0 && num(l.paginas_lidas) > paginas) {
        add('paginas-lidas-excedem', 'alta', l,
          `${num(l.paginas_lidas)} páginas lidas num livro de ${paginas}.`);
      }
      if (l.nota !== null && l.nota !== undefined && l.nota !== '' && Number(l.nota) > 0 && status !== 'Finalizado') {
        add('nota-nao-finalizado', 'info', l,
          `Nota ${String(l.nota).replace('.', ',')} registrada com status “${status || '—'}” (só conferindo).`);
      }
      const volNum = num(l.volume_numero), volTotal = num(l.volume_total);
      if ((volNum > 0) !== (volTotal > 0)) {
        add('volume-sem-total', 'media', l,
          volNum > 0 ? `Volume ${volNum} sem total de volumes da obra.`
            : `Total de ${volTotal} volumes sem número deste volume.`);
      }
      if (volNum > 0 && volTotal > 0 && volNum > volTotal) {
        add('volume-fora-do-total', 'alta', l, `Volume ${volNum} de um total de ${volTotal}.`);
      }
    });

    // volumes: duplicado / faltante por obra
    const porObra = {};
    livros.forEach(l => {
      const nome = String(l.obra || '').trim();
      if (!nome || !(num(l.volume_total) > 1 || num(l.volume_numero) > 0)) return;
      const chave = norm(nome);
      (porObra[chave] = porObra[chave] || { nome, volumes: [] }).volumes.push(l);
    });
    Object.values(porObra).forEach(({ nome, volumes }) => {
      const total = Math.max(...volumes.map(v => num(v.volume_total)));
      const vistos = {};
      volumes.forEach(v => {
        const n = num(v.volume_numero);
        if (!n) return;
        if (vistos[n]) {
          add('volume-duplicado', 'alta', v,
            `Volume ${n} de “${nome}” também existe em “${vistos[n].titulo}”.`,
            { livroID2: vistos[n].id, livroTitulo2: vistos[n].titulo });
        } else vistos[n] = v;
      });
      if (total > 1) {
        for (let n = 1; n <= total; n++) {
          if (!vistos[n]) {
            add('volume-faltante', 'media', volumes[0],
              `Falta o volume ${n} de “${nome}” (${total} no total).`,
              { chaveExtra: 'vol-' + n });
          }
        }
      }
    });

    // coleções/séries: número duplicado / fora do total
    const entradasColecao = {}; // chaveNome -> {nome, porLivro:{}}
    const registrarColecao = (livro, nome, numero, total) => {
      const nomeLimpo = String(nome || '').trim().replace(/\s+/g, ' ');
      if (!nomeLimpo || !livro) return;
      const chave = norm(nomeLimpo);
      const col = entradasColecao[chave] ||
        (entradasColecao[chave] = { nome: nomeLimpo, porLivro: {} });
      const anterior = col.porLivro[livro.id];
      col.porLivro[livro.id] = {
        livro,
        numero: numero != null && num(numero) ? num(numero) : (anterior ? anterior.numero : 0),
        total: total != null && num(total) ? num(total) : (anterior ? anterior.total : 0)
      };
    };
    const livroPorId = {};
    livros.forEach(l => { livroPorId[l.id] = l; registrarColecao(l, l.colecao, l.colecao_numero, l.colecao_total); });
    colecoes.forEach(v => registrarColecao(livroPorId[v.livro_id], v.nome, v.numero, v.total));
    Object.values(entradasColecao).forEach(col => {
      const entradas = Object.values(col.porLivro);
      const total = Math.max(0, ...entradas.map(e => e.total || 0));
      const vistos = {};
      entradas.forEach(e => {
        if (!e.numero) return;
        if (vistos[e.numero]) {
          add('colecao-numero-duplicado', 'alta', e.livro,
            `Nº ${e.numero} de “${col.nome}” também existe em “${vistos[e.numero].livro.titulo}”.`,
            { livroID2: vistos[e.numero].livro.id, livroTitulo2: vistos[e.numero].livro.titulo,
              chaveExtra: norm(col.nome) });
        } else vistos[e.numero] = e;
        if (total > 0 && e.numero > total) {
          add('colecao-fora-do-total', 'alta', e.livro,
            `Nº ${e.numero} de “${col.nome}”, cujo total é ${total}.`,
            { chaveExtra: norm(col.nome) });
        }
      });
    });

    // empréstimos
    const ativos = emprestimos.filter(e =>
      ['Emprestado', 'Atrasado'].includes(String(e.status || '').trim()));
    const livroComEmprestimoAtivo = new Set();
    ativos.forEach(e => {
      if (!e.livro_id || !livroPorId[e.livro_id]) {
        add('emprestimo-sem-exemplar', 'alta', null,
          `Empréstimo ativo para “${e.para_quem || '—'}” sem livro/exemplar vinculado.`,
          { chaveExtra: String(e.id || '') });
      } else livroComEmprestimoAtivo.add(e.livro_id);
    });
    livros.forEach(l => {
      const exemplar = exemplarPorLivro[l.id];
      if (exemplar && norm(exemplar.origem) === 'emprestimo' &&
          !livroComEmprestimoAtivo.has(l.id)) {
        add('exemplar-emprestado-sem-emprestimo', 'media', l,
          'Exemplar com origem “empréstimo”, mas sem empréstimo ativo registrado.');
      }
    });

    // c) grafias de autor/editora
    const auditarGrafia = (campo, tipo, pegar) => {
      const variantes = {}; // grafia exata -> [livros]
      livros.forEach(l => {
        const valor = String(pegar(l) || '').trim().replace(/\s+/g, ' ');
        if (valor) (variantes[valor] = variantes[valor] || []).push(l);
      });
      const grafias = Object.keys(variantes);
      const pai = grafias.map((_, i) => i);
      const achar = i => (pai[i] === i ? i : (pai[i] = achar(pai[i])));
      for (let i = 0; i < grafias.length; i++) {
        for (let j = i + 1; j < grafias.length; j++) {
          if (grafiasParecidas(grafias[i], grafias[j])) pai[achar(i)] = achar(j);
        }
      }
      const grupos = {};
      grafias.forEach((g, i) => { (grupos[achar(i)] = grupos[achar(i)] || []).push(g); });
      Object.values(grupos).filter(g => g.length > 1).forEach(grupo => {
        // Canônica sugerida: a mais usada; empate -> a mais completa (acentos/caixa).
        const canonica = grupo.slice().sort((a, b) =>
          variantes[b].length - variantes[a].length ||
          (b.normalize('NFD').length - a.normalize('NFD').length) ||
          b.length - a.length)[0];
        grupo.filter(g => g !== canonica).forEach(outra => {
          variantes[outra].forEach(l => {
            add(tipo, 'media', l,
              `${campo === 'autor' ? 'Autor' : 'Editora'} grafado “${outra}”; ` +
              `nos outros registros aparece “${canonica}”.`,
              { chaveExtra: norm(outra), grafia: { campo, de: outra, para: canonica } });
          });
        });
      });
    };
    auditarGrafia('autor', 'grafia-autor', l => l.autor || (obraPorLivro[l.id] || {}).autor);
    auditarGrafia('editora', 'grafia-editora', l => l.editora || (edicaoPorLivro[l.id] || {}).editora);

    // d) duplicados prováveis (nunca fundir automaticamente)
    const paresVistos = new Set();
    const auditarDuplicados = (tipo, chaveDe, descrever) => {
      const grupos = {};
      livros.forEach(l => {
        const chave = chaveDe(l);
        if (chave) (grupos[chave] = grupos[chave] || []).push(l);
      });
      Object.values(grupos).filter(g => g.length > 1).forEach(grupo => {
        for (let i = 1; i < grupo.length; i++) {
          // Volumes da mesma obra compartilham título/autor (e às vezes o
          // ISBN da caixa): não são duplicados entre si.
          const outro = grupo.slice(0, i).find(o =>
            !(norm(o.obra) && norm(o.obra) === norm(grupo[i].obra)));
          if (!outro) continue;
          const par = [outro.id, grupo[i].id].sort().join('|');
          if (paresVistos.has(par)) continue; // ISBN já apontou este par
          paresVistos.add(par);
          add(tipo, 'alta', grupo[i], descrever(outro, grupo[i]),
            { livroID2: outro.id, livroTitulo2: outro.titulo });
        }
      });
    };
    auditarDuplicados('duplicado-isbn',
      l => { const i = String(l.isbn || (edicaoPorLivro[l.id] || {}).isbn || '')
        .replace(/[^0-9Xx]/g, '').toUpperCase(); return i.length >= 10 ? i : ''; },
      (a) => `Mesmo ISBN de “${a.titulo}” — verificar se é o mesmo livro cadastrado duas vezes.`);
    auditarDuplicados('duplicado-titulo-autor',
      l => { const t = norm(l.titulo), a = norm(l.autor); return t && a ? t + '|' + a : ''; },
      (a, b) => {
        const outraEdicao = norm(a.editora) !== norm(b.editora) ||
          String(a.ano || '') !== String(b.ano || '') ||
          norm(a.isbn) !== norm(b.isbn);
        return outraEdicao
          ? `Mesmo título e autor de “${a.titulo}”, mas editora/ano/ISBN diferem — verificar: pode ser outra edição.`
          : `Mesmo título e autor de “${a.titulo}” — verificar se é duplicado.`;
      });

    // e) capa repetida em livros diferentes (volumes da mesma obra, não)
    const porCapa = {};
    livros.forEach(l => {
      const capa = String(l.url_capa || l.imagem_capa || '').trim();
      if (capa) (porCapa[capa] = porCapa[capa] || []).push(l);
    });
    Object.values(porCapa).filter(g => g.length > 1).forEach(grupo => {
      grupo.forEach(l => {
        const outro = grupo.find(o => o.id !== l.id &&
          !(norm(l.obra) && norm(o.obra) === norm(l.obra)));
        if (!outro) return;
        // Um item por par (no livro de id maior), para não duplicar o aviso.
        if (String(l.id) < String(outro.id)) return;
        add('capa-repetida', 'media', l,
          `Usa a mesma capa de “${outro.titulo}” — verificar se a capa é deste livro mesmo.`,
          { livroID2: outro.id, livroTitulo2: outro.titulo });
      });
    });

    const ordemSev = { alta: 0, media: 1, baixa: 2, info: 3 };
    itens.sort((a, b) => ordemSev[a.severidade] - ordemSev[b.severidade] ||
      a.rotuloTipo.localeCompare(b.rotuloTipo) ||
      a.livroTitulo.localeCompare(b.livroTitulo));
    const ativas = itens.filter(i => !i.ignorada);
    const porTipo = {}, porSeveridade = { alta: 0, media: 0, baixa: 0, info: 0 };
    ativas.forEach(i => {
      porTipo[i.tipo] = (porTipo[i.tipo] || 0) + 1;
      porSeveridade[i.severidade]++;
    });
    return {
      itens, total: ativas.length, totalIgnoradas: itens.length - ativas.length,
      porTipo, porSeveridade, totalLivros: livros.length,
      completosChave,
      percentualCompletos: livros.length
        ? Math.round((completosChave / livros.length) * 100) : 100
    };
  }

  // ---------- tela ----------
  let resultado = null;
  let ligado = false;
  const esc = v => (typeof Util !== 'undefined' && Util.escapeHTML)
    ? Util.escapeHTML(String(v === null || v === undefined ? '' : v))
    : String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const SEV_ROTULO = { alta: 'Alta', media: 'Média', baixa: 'Baixa', info: 'Info' };
  const SEV_CLASSE = { alta: 'bg-danger', media: 'bg-warning text-dark',
    baixa: 'bg-secondary', info: 'bg-info text-dark' };

  async function init() {
    const pagina = document.getElementById('page-auditoria');
    if (!pagina) return;
    if (!ligado) {
      ligado = true;
      ['auditoria-busca', 'auditoria-filtro-tipo', 'auditoria-filtro-severidade',
        'auditoria-mostrar-ignoradas'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', renderizar);
        if (el) el.addEventListener('change', renderizar);
      });
      const btn = document.getElementById('auditoria-atualizar');
      if (btn) btn.addEventListener('click', () => carregar(true));
      const lista = document.getElementById('auditoria-lista');
      if (lista) lista.addEventListener('click', aoClicar);
    }
    await carregar(false);
  }

  async function carregar(forcar) {
    const resumo = document.getElementById('auditoria-resumo');
    if (resumo && !resultado) resumo.innerHTML = '<p class="text-muted">Auditando o acervo…</p>';
    try {
      const resp = await API.enviar({ acao: 'auditoriaCatalogacao' });
      if (!resp || resp.erro) throw new Error((resp && resp.erro) || 'sem resposta');
      resultado = calcular(resp);
      preencherFiltroTipos();
      renderizar();
    } catch (e) {
      if (resumo) resumo.innerHTML =
        `<div class="alert alert-danger">Não consegui auditar agora: ${esc(e.message)}</div>`;
    }
  }

  function preencherFiltroTipos() {
    const select = document.getElementById('auditoria-filtro-tipo');
    if (!select || !resultado) return;
    const atual = select.value;
    const tipos = Object.keys(resultado.porTipo)
      .sort((a, b) => (TIPOS[a] || a).localeCompare(TIPOS[b] || b));
    select.innerHTML = '<option value="">Todos os tipos</option>' + tipos.map(t =>
      `<option value="${esc(t)}">${esc(TIPOS[t] || t)} (${resultado.porTipo[t]})</option>`).join('');
    if (tipos.includes(atual)) select.value = atual;
  }

  function filtrados() {
    if (!resultado) return [];
    const busca = norm(document.getElementById('auditoria-busca')?.value || '');
    const tipo = document.getElementById('auditoria-filtro-tipo')?.value || '';
    const sev = document.getElementById('auditoria-filtro-severidade')?.value || '';
    const mostrarIgnoradas =
      document.getElementById('auditoria-mostrar-ignoradas')?.checked;
    return resultado.itens.filter(i =>
      (mostrarIgnoradas || !i.ignorada) &&
      (!tipo || i.tipo === tipo) &&
      (!sev || i.severidade === sev) &&
      (!busca || norm(i.livroTitulo + ' ' + i.problema + ' ' + i.rotuloTipo).includes(busca)));
  }

  function botoesItem(i) {
    const b = [];
    if (i.livroID) {
      b.push(`<button type="button" class="btn btn-sm btn-outline-primary" data-acao="abrir" data-id="${esc(i.livroID)}">Abrir livro</button>`);
      b.push(`<button type="button" class="btn btn-sm btn-outline-secondary" data-acao="editar" data-id="${esc(i.livroID)}">Editar</button>`);
    }
    if (i.livroID2) {
      b.push(`<button type="button" class="btn btn-sm btn-outline-primary" data-acao="abrir" data-id="${esc(i.livroID2)}">Abrir o outro registro</button>`);
    }
    if (i.grafia) {
      b.push(`<button type="button" class="btn btn-sm btn-outline-success" data-acao="grafia" data-chave="${esc(i.chave)}">Usar grafia “${esc(i.grafia.para)}”</button>`);
    }
    if (i.ignorada) {
      b.push(`<button type="button" class="btn btn-sm btn-outline-warning" data-acao="designorar" data-chave="${esc(i.chave)}">Desfazer ignorar</button>`);
    } else {
      b.push(`<button type="button" class="btn btn-sm btn-outline-secondary" data-acao="ignorar" data-chave="${esc(i.chave)}">Ignorar</button>`);
    }
    return b.join(' ');
  }

  function renderizar() {
    if (!resultado) return;
    const resumo = document.getElementById('auditoria-resumo');
    const lista = document.getElementById('auditoria-lista');
    if (!resumo || !lista) return;
    const s = resultado.porSeveridade;
    resumo.innerHTML = `
      <div class="row g-2 text-center mb-2">
        <div class="col-6 col-md-3"><div class="auditoria-numero">${resultado.total}</div>
          <small class="text-muted">pendências</small></div>
        <div class="col-6 col-md-3"><div class="auditoria-numero">${s.alta} / ${s.media}</div>
          <small class="text-muted">severidade alta / média</small></div>
        <div class="col-6 col-md-3"><div class="auditoria-numero">${s.baixa} / ${s.info}</div>
          <small class="text-muted">baixa / informativas</small></div>
        <div class="col-6 col-md-3"><div class="auditoria-numero">${resultado.percentualCompletos}%</div>
          <small class="text-muted">registros completos nos campos-chave
          (${resultado.completosChave} de ${resultado.totalLivros})</small></div>
      </div>
      <p class="small text-muted mb-0">Campos-chave: autor, editora, ano, páginas, capa,
        gênero e ISBN. ${resultado.totalIgnoradas
          ? `${resultado.totalIgnoradas} pendência(s) ignorada(s) por você.` : ''}
        Nada é corrigido automaticamente.</p>`;

    const itens = filtrados();
    if (!itens.length) {
      lista.innerHTML = '<div class="alert alert-success">Nenhuma pendência neste filtro. 🎉</div>';
      return;
    }
    const grupos = {};
    itens.forEach(i => { (grupos[i.tipo] = grupos[i.tipo] || []).push(i); });
    lista.innerHTML = Object.keys(grupos)
      .sort((a, b) => (TIPOS[a] || a).localeCompare(TIPOS[b] || b))
      .map(tipo => `
        <h2 class="h5 mt-4">${esc(TIPOS[tipo] || tipo)}
          <span class="badge bg-primary">${grupos[tipo].length}</span></h2>
        <div class="list-group">
          ${grupos[tipo].map(i => `
            <div class="list-group-item ${i.ignorada ? 'auditoria-ignorada' : ''}">
              <div class="d-flex justify-content-between align-items-start gap-2">
                <div>
                  <strong>${esc(i.livroTitulo)}</strong>
                  ${i.ignorada ? '<span class="badge bg-secondary">ignorada</span>' : ''}
                  <div class="small">${esc(i.problema)}</div>
                </div>
                <span class="badge ${SEV_CLASSE[i.severidade]}">${SEV_ROTULO[i.severidade]}</span>
              </div>
              <div class="d-flex gap-2 flex-wrap mt-2">${botoesItem(i)}</div>
            </div>`).join('')}
        </div>`).join('');
  }

  async function aoClicar(e) {
    const btn = e.target.closest('button[data-acao]');
    if (!btn || !resultado) return;
    const acao = btn.dataset.acao;
    if (acao === 'abrir') {
      if (typeof Biblioteca !== 'undefined') Biblioteca.abrirDetalhes(btn.dataset.id);
      return;
    }
    if (acao === 'editar') {
      if (typeof Biblioteca !== 'undefined' && Biblioteca.editarPorId) {
        Biblioteca.editarPorId(btn.dataset.id);
      }
      return;
    }
    const item = resultado.itens.find(i => i.chave === btn.dataset.chave);
    if (!item) return;
    btn.disabled = true;
    try {
      if (acao === 'ignorar' || acao === 'designorar') {
        const resp = await API.enviar({ acao: acao === 'ignorar'
          ? 'auditoriaIgnorar' : 'auditoriaDesignorar',
          chave: item.chave, livroID: item.livroID, tipo: item.tipo });
        if (resp && resp.erro) throw new Error(resp.erro);
        await carregar(true);
        Util.toast(acao === 'ignorar' ? 'Pendência ignorada.' : 'Pendência voltou à lista.', 'info');
      } else if (acao === 'grafia' && item.grafia) {
        const confirmou = await Util.confirmar(
          `Trocar “${item.grafia.de}” por “${item.grafia.para}” em todos os seus ` +
          `registros com essa grafia? Isso atualiza livros e a camada correspondente.`,
          { titulo: 'Aplicar grafia', confirmarTexto: 'Aplicar' });
        if (!confirmou) { btn.disabled = false; return; }
        const resp = await API.enviar({ acao: 'auditoriaAplicarGrafia',
          campo: item.grafia.campo, de: item.grafia.de, para: item.grafia.para });
        if (resp && resp.erro) throw new Error(resp.erro);
        await carregar(true);
        Util.toast(`Grafia aplicada em ${resp.atualizados || 0} registro(s).`, 'success');
      }
    } catch (err) {
      btn.disabled = false;
      Util.toast('Erro: ' + err.message, 'danger');
    }
  }

  return { init, calcular, TIPOS };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AuditoriaCatalogacao;
}
