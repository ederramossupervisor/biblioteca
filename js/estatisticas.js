const Estatisticas = (() => {
  /* ==================== VISUAIS (CSS/SVG próprios) ====================
     Os gráficos de Estatísticas não usam mais canvas: cada um vira um
     visual em HTML/CSS/SVG com rótulo, valor e percentual sempre visíveis
     no celular — barras horizontais, colunas, rosca, tendência e rankings.
     A mesma categoria recebe sempre a mesma cor, em todos os gráficos. */
  const PALETA = ['#5C6B5A', '#B07D4F', '#8B4A3D', '#4F6D8B', '#7A6AA0', '#4E8577',
    '#A05C7A', '#8A8B4F', '#5B7FA6', '#B05C4F', '#6B8B5C', '#96705A'];
  function corCategoria(nome) {
    const texto = String(nome || '').toLowerCase();
    let hash = 0;
    for (let i = 0; i < texto.length; i++) hash = (hash * 31 + texto.charCodeAt(i)) >>> 0;
    return PALETA[hash % PALETA.length];
  }
  function fmtNum(n, casas = 0) {
    const v = Number(n) || 0;
    return v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  }
  function fmtPct(parte, total) {
    if (!total) return '0%';
    const pct = (parte / total) * 100;
    return (pct < 10 && pct > 0 ? fmtNum(pct, 1) : fmtNum(Math.round(pct))) + '%';
  }
  function esc(v) { return Util.escapeHTML(String(v ?? '')); }
  function vizVazio(icone, texto) {
    return `<div class="viz-vazio"><i class="fas ${icone}"></i><p>${esc(texto)}</p></div>`;
  }
  function setSub(id, texto) { const el = document.getElementById(id); if (el) el.textContent = texto; }

  const ICONES_HUMOR = {
    'Feliz': 'fa-face-smile', 'Neutro': 'fa-face-meh', 'Triste': 'fa-face-sad-tear',
    'Cansado': 'fa-face-tired', 'Empolgado': 'fa-face-grin-stars', 'Relaxado': 'fa-spa',
    'Reflexivo': 'fa-brain', 'Irritado': 'fa-face-angry', 'Emocionado': 'fa-heart',
    'Confiante': 'fa-face-grin-wide', 'Ansioso': 'fa-face-flushed', 'Entediado': 'fa-face-meh-blank'
  };
  const ICONES_CLIMA = {
    'Calor': 'fa-sun', 'Frio': 'fa-temperature-low', 'Chuvoso': 'fa-cloud-rain',
    'Muito calor': 'fa-temperature-high', 'Muito frio': 'fa-snowflake',
    'Ameno': 'fa-cloud-sun', 'Tempestade': 'fa-bolt'
  };
  const ICONES_PERIODO = {
    'Manhã': 'fa-sun', 'Tarde': 'fa-cloud-sun', 'Noite': 'fa-moon', 'Madrugada': 'fa-star'
  };

  /* Barras horizontais proporcionais: rótulo + valor em cima, trilho embaixo.
     itens: [{ rotulo, valor, exibicao, detalhe?, icone?, cor? }] já ordenados. */
  function barrasHtml(itens, opcoes = {}) {
    const max = Math.max(0, ...itens.map(i => Number(i.valor) || 0));
    if (!itens.length || max <= 0) return vizVazio(opcoes.iconeVazio || 'fa-chart-bar', opcoes.textoVazio || 'Sem dados suficientes ainda.');
    return `<div class="viz-barras">` + itens.map((item, idx) => {
      const pct = Math.max(2, ((Number(item.valor) || 0) / max) * 100);
      const cor = item.cor || corCategoria(item.rotulo);
      const posicao = opcoes.ranking ? `<span class="viz-posicao${idx < 3 ? ' viz-posicao--topo' : ''}">${idx + 1}º</span>` : '';
      const icone = item.icone ? `<span class="viz-chip-icone" style="--viz-cor:${cor}"><i class="fas ${item.icone}"></i></span>` : '';
      return `<div class="viz-barra" title="${esc(item.rotulo)}: ${esc(item.exibicao)}${item.detalhe ? ' · ' + esc(item.detalhe) : ''}">
        <div class="viz-barra-topo">${posicao}${icone}<span class="viz-rotulo">${esc(item.rotulo)}</span>
          <span class="viz-valor">${esc(item.exibicao)}</span></div>
        <div class="viz-trilho"><div class="viz-preenchimento" style="width:${pct.toFixed(1)}%;background:${cor}"></div></div>
        ${item.detalhe ? `<div class="viz-detalhe">${esc(item.detalhe)}</div>` : ''}
      </div>`;
    }).join('') + `</div>`;
  }

  /* Colunas verticais (meses, dias da semana): valor em cima, rótulo embaixo,
     maior coluna em destaque. */
  function colunasHtml(labels, valores, opcoes = {}) {
    const max = Math.max(0, ...valores.map(v => Number(v) || 0));
    if (!labels.length || max <= 0) return vizVazio(opcoes.iconeVazio || 'fa-chart-column', opcoes.textoVazio || 'Sem dados suficientes ainda.');
    const idxMax = valores.indexOf(max);
    const formatar = opcoes.formatar || (v => fmtNum(v));
    return `<div class="viz-colunas" style="--viz-n:${labels.length}">` + labels.map((rotulo, i) => {
      const v = Number(valores[i]) || 0;
      const altura = v > 0 ? Math.max(4, (v / max) * 100) : 0;
      const curto = String(rotulo).replace(/\/\d{2}$/, '');
      return `<div class="viz-coluna${i === idxMax ? ' viz-coluna--destaque' : ''}" title="${esc(rotulo)}: ${esc(formatar(v))}">
        <span class="viz-coluna-valor">${v > 0 ? esc(formatar(v)) : ''}</span>
        <div class="viz-coluna-trilho"><div class="viz-coluna-preenchimento" style="height:${altura.toFixed(1)}%"></div></div>
        <span class="viz-coluna-rotulo">${esc(opcoes.rotuloCurto ? opcoes.rotuloCurto(rotulo) : curto)}</span>
      </div>`;
    }).join('') + `</div>` + (opcoes.rodape ? `<p class="viz-rodape">${esc(opcoes.rodape)}</p>` : '');
  }

  /* Tendência em SVG (área + linha + pontos de pico/último) com resumo. */
  function tendenciaHtml(labels, valores, opcoes = {}) {
    const nums = valores.map(v => Number(v) || 0);
    const max = Math.max(0, ...nums);
    if (!labels.length || max <= 0) return vizVazio(opcoes.iconeVazio || 'fa-chart-line', opcoes.textoVazio || 'Sem dados suficientes ainda.');
    const L = 320, A = 120, padX = 8, padTopo = 14, padBase = 8;
    const passoX = nums.length > 1 ? (L - padX * 2) / (nums.length - 1) : 0;
    const y = v => padTopo + (1 - v / max) * (A - padTopo - padBase);
    const pontos = nums.map((v, i) => [padX + i * passoX, y(v)]);
    const linha = pontos.map((pt, i) => (i ? 'L' : 'M') + pt[0].toFixed(1) + ',' + pt[1].toFixed(1)).join(' ');
    const area = linha + ` L${(L - padX).toFixed(1)},${A - padBase} L${padX},${A - padBase} Z`;
    const idxMax = nums.indexOf(max);
    const formatar = opcoes.formatar || (v => fmtNum(v));
    const marcos = [...new Set([0, Math.floor((labels.length - 1) / 2), labels.length - 1])];
    return `<div class="viz-tendencia">
      <svg viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" aria-hidden="true">
        <path class="viz-area" d="${area}"></path>
        <path class="viz-linha" d="${linha}"></path>
        <circle class="viz-ponto viz-ponto--pico" cx="${pontos[idxMax][0].toFixed(1)}" cy="${pontos[idxMax][1].toFixed(1)}" r="4"></circle>
        <circle class="viz-ponto" cx="${pontos[pontos.length - 1][0].toFixed(1)}" cy="${pontos[pontos.length - 1][1].toFixed(1)}" r="3.5"></circle>
      </svg>
      <div class="viz-eixo">${marcos.map(i => `<span>${esc(String(labels[i]).replace(/\/\d{2}$/, ''))}</span>`).join('')}</div>
      <div class="viz-resumo">
        <span><strong>${esc(formatar(max))}</strong><small>pico · ${esc(labels[idxMax])}</small></span>
        ${opcoes.resumo || ''}
      </div>
    </div>`;
  }

  /* Rosca com total no centro + legenda ranqueada com % (gêneros). */
  function roscaHtml(itens, opcoes = {}) {
    const total = itens.reduce((soma, i) => soma + (Number(i.valor) || 0), 0);
    if (!itens.length || total <= 0) return vizVazio(opcoes.iconeVazio || 'fa-chart-pie', opcoes.textoVazio || 'Sem dados suficientes ainda.');
    const ordenados = itens.slice().sort((a, b) => b.valor - a.valor);
    const R = 52, C = 2 * Math.PI * R;
    let acumulado = 0;
    const fatias = ordenados.map(item => {
      const fracao = (Number(item.valor) || 0) / total;
      const traco = Math.max(0, fracao * C - 2);
      const html = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${item.cor || corCategoria(item.rotulo)}"
        stroke-width="20" stroke-dasharray="${traco.toFixed(1)} ${(C - traco).toFixed(1)}"
        stroke-dashoffset="${(-acumulado * C).toFixed(1)}" transform="rotate(-90 70 70)"><title>${esc(item.rotulo)}: ${fmtNum(item.valor)} (${fmtPct(item.valor, total)})</title></circle>`;
      acumulado += fracao;
      return html;
    }).join('');
    const legenda = ordenados.map(item => `
      <li><span class="viz-ponto-cor" style="background:${item.cor || corCategoria(item.rotulo)}"></span>
        <span class="viz-legenda-rotulo">${esc(item.rotulo)}</span>
        <strong>${fmtNum(item.valor)}</strong><small>${fmtPct(item.valor, total)}</small></li>`).join('');
    return `<div class="viz-rosca">
      <div class="viz-rosca-grafico">
        <svg viewBox="0 0 140 140" role="img" aria-label="Total: ${fmtNum(total)} ${esc(opcoes.unidade || '')}">${fatias}</svg>
        <div class="viz-rosca-centro"><strong>${fmtNum(total)}</strong><small>${esc(opcoes.unidade || 'livros')}</small></div>
      </div>
      <ul class="viz-legenda">${legenda}</ul>
    </div>`;
  }

  // Cards de resumo que mostram skeleton enquanto os dados não chegam —
  // mesmo padrão já usado no dashboard.js, pra não deixar "0" pintado na
  // tela por um instante como se o usuário não tivesse nenhum dado.
  const skeletonIds = ['stat-total-livros', 'stat-total-paginas', 'stat-total-horas', 'stat-velocidade'];
  function mostrarSkeletons() {
    skeletonIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.classList.add('skeleton-placeholder'); el.textContent = '...'; }
    });
  }
  function ocultarSkeletons() {
    skeletonIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.remove('skeleton-placeholder');
    });
  }

  async function init() {
    const page = document.getElementById('page-estatisticas');
    if (!page || !page.classList.contains('active')) return;

    console.log('📊 Carregando estatísticas...');

    // Popula o seletor de ano uma única vez e prende o listener de troca —
    // trocar o ano dispara carregarEstatisticas(ano) de novo, sem recarregar
    // o resto da página.
    popularSeletorDeAno();

    await carregarEstatisticas(anoSelecionado);

    // Insights Avançados (hábitos ultrapersonalizados) — busca à parte pra
    // não atrasar/quebrar o carregamento do restante da tela se algo falhar.
    // Não é escopado por ano (cruza o histórico inteiro de sessões).
    carregarInsightsAvancados();
  }

  /* ==================== SELETOR DE ANO ====================
     Os 4 cards do topo (Total de livros, Páginas, Horas, Velocidade) e todos
     os gráficos abaixo — exceto "Páginas lidas (últimos 30 dias)", que
     continua sempre relativo a hoje — passam a refletir o ano escolhido
     aqui. Reaproveita o mesmo intervalo de anos (desde 2024) que a
     Retrospectiva usa. */
  let seletorAnoPopulado = false;

  function popularSeletorDeAno() {
    const select = document.getElementById('estatisticas-ano-select');
    if (!select) return;

    if (!seletorAnoPopulado) {
      seletorAnoPopulado = true;
      const anoCorrente = new Date().getFullYear();
      const PRIMEIRO_ANO_APP = 2024; // mesmo ajuste usado em retrospectiva.js
      select.innerHTML = '';
      for (let ano = anoCorrente; ano >= Math.min(PRIMEIRO_ANO_APP, anoCorrente); ano--) {
        const opt = document.createElement('option');
        opt.value = ano;
        opt.textContent = ano;
        select.appendChild(opt);
      }
      anoSelecionado = anoCorrente;
      select.value = anoCorrente;
      select.addEventListener('change', () => {
        anoSelecionado = Number(select.value);
        carregarEstatisticas(anoSelecionado);
      });
    } else {
      select.value = anoSelecionado;
    }
  }

  async function carregarEstatisticas(ano) {
    mostrarSkeletons();
    try {
      const dados = await API.enviar({ acao: 'stats', ano });
      if (dados && !dados.erro) {
        // Salva no cache offline (guarda só o último ano visualizado)
        DB.salvarEstatisticas(dados).catch(e => console.warn('Cache stats falhou:', e));
        ocultarSkeletons();
        processarDados(dados);
      } else {
        throw new Error(dados?.erro || 'Dados inválidos');
      }
    } catch (e) {
      console.warn('Falha na API, tentando cache offline...');
      const cached = await DB.obterEstatisticas();
      if (cached) {
        ocultarSkeletons();
        processarDados(cached);
        Util.toast('Modo offline - dados do último acesso.', 'info');
      } else {
        ocultarSkeletons();
        Util.toast('Sem conexão e nenhum dado em cache.', 'danger');
      }
    }
  }

  function processarDados(dados) {
    // Mantém o seletor sincronizado com o que realmente veio do backend
    // (relevante no fallback offline, cujo cache pode ser de outro ano).
    if (dados.ano) {
      anoSelecionado = dados.ano;
      const select = document.getElementById('estatisticas-ano-select');
      if (select) select.value = anoSelecionado;
    }

    atualizarTitulosComAno(anoSelecionado);

    preencherResumo(dados);
    carregarPercepcoes(dados.insights);

    // Visuais principais (CSS/SVG, sem canvas)
    setTimeout(() => {
      try { renderizarFinalizadosMes(dados.finalizadosPorMes); } catch(e) { console.warn(e); }
      try { renderizarPaginasDia(dados.paginasPorDia); } catch(e) { console.warn(e); }
      try { renderizarGeneros(dados.generos); } catch(e) { console.warn(e); }
      try { renderizarSubgeneros(dados.subgeneros); } catch(e) { console.warn(e); }
      try { renderizarDiaSemana(dados.tempoPorDiaSemana); } catch(e) { console.warn(e); }
      try { renderizarVelocidadeMensal(dados.velocidadeMensal); } catch(e) { console.warn(e); }

      // Inicializa o Calendário de Leitura — mantido no mês/ano corrente,
      // independente do ano escolhido no seletor de Estatísticas (o
      // calendário tem navegação própria de mês/ano).
      if (typeof CalendarioLeitura !== 'undefined' && CalendarioLeitura.init) {
        const hoje = new Date();
        CalendarioLeitura.init(hoje.getFullYear(), hoje.getMonth() + 1);
      }

      // Inicializa o mapa de locais
      if (typeof MapaLeitura !== 'undefined' && MapaLeitura.init) {
        MapaLeitura.init();
      }
    }, 100);
    preencherTopAutores(dados.topAutores);
    preencherTopEditoras(dados.topEditoras);
    preencherTopDiasLeitura(dados.topDiasLeitura);
    preencherObrasColecoes(dados);

    console.log('✅ Módulo Estatísticas pronto (ano ' + anoSelecionado + ').');
  }


  function preencherObrasColecoes(dados) {
    const card = document.getElementById('card-obras-colecoes');
    const cont = document.getElementById('obras-colecoes-container');
    if (!card || !cont) return;
    const obras = dados.obras || [];
    const colecoes = dados.colecoes || [];
    if (!obras.length && !colecoes.length) { card.style.display = 'none'; return; }
    card.style.display = '';
    let html = '';
    obras.forEach(o => {
      const pct = o.paginas > 0 ? Math.round((o.paginasLidas / o.paginas) * 100) : 0;
      html += `<div class="mb-3"><div class="d-flex justify-content-between flex-wrap"><strong>${Util.escapeHTML(o.nome)}</strong>` +
        `<span class="text-muted">${o.finalizados} de ${o.total} volumes finalizados · ${o.paginasLidas} de ${o.paginas} páginas (${pct}%)</span></div>` +
        `<div class="d-flex gap-2 flex-wrap mt-2">${o.volumes.map(v => `<div class="text-center" style="width:56px">${v.urlCapa ? `<img src="${v.urlCapa}" alt="Capa do volume ${v.numero}" class="img-fluid rounded shadow-sm" loading="lazy">` : '<i class="fas fa-book fa-2x text-muted"></i>'}<div class="small text-muted">vol. ${v.numero}<br>${Util.escapeHTML(v.status || '')}</div></div>`).join('')}</div>` +
        `<small class="text-muted">Conta como 1 livro lido só quando todos os volumes forem finalizados.</small></div>`;
    });
    colecoes.forEach((c, indiceColecao) => {
      const pct = c.total > 0 ? Math.round((c.lidos / c.total) * 100) : 0;
      const rotuloProximo = c.atual
        ? `Lendo agora: ${c.atual.numero ? 'nº ' + c.atual.numero + ' — ' : ''}${Util.escapeHTML(c.atual.titulo)}`
        : (c.proximo
          ? `Próximo da fila: ${c.proximo.numero ? 'nº ' + c.proximo.numero + ' — ' : ''}${Util.escapeHTML(c.proximo.titulo)}`
          : (c.faltantes && c.faltantes.length
            ? 'Todos os registrados foram lidos; faltam cadastrar os números abaixo.'
            : 'Coleção/série concluída.'));
      html += `<div class="mb-3"><div class="d-flex justify-content-between flex-wrap"><span><strong>${Util.escapeHTML(c.nome)}</strong> <span class="badge bg-info text-dark">coleção/série</span></span>` +
        `<span class="text-muted">${c.lidos} de ${c.total} lidos (${pct}%)${c.lendo ? ' · ' + c.lendo + ' lendo' : ''} · ${c.paginasLidas} de ${c.paginas} páginas</span></div>` +
        `<div class="progress mt-1" style="height:8px" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Progresso de ${Util.escapeHTML(c.nome)}"><div class="progress-bar bg-info" style="width:${pct}%"></div></div>` +
        (c.temOrdemLeitura ? `<div class="btn-group btn-group-sm mt-2" role="group" aria-label="Ordem de ${Util.escapeHTML(c.nome)}">` +
          `<button type="button" class="btn btn-outline-secondary active btn-ordem-colecao" data-colecao="${indiceColecao}" data-ordem="publicacao">Ordem de publicação</button>` +
          `<button type="button" class="btn btn-outline-secondary btn-ordem-colecao" data-colecao="${indiceColecao}" data-ordem="leitura">Ordem de leitura</button></div>` : '') +
        `<div class="d-flex gap-2 flex-wrap mt-2 capas-colecao" data-colecao="${indiceColecao}">${capasColecaoHtml(c.livros || [])}</div>` +
        `<small class="text-muted d-block mt-1">${rotuloProximo}</small>` +
        `${c.faltantes && c.faltantes.length ? `<small class="text-muted d-block">Faltam na coleção: nº ${c.faltantes.join(', nº ')} (de ${c.total}).</small>` : ''}` +
        `<small class="text-muted">Cada livro conta sozinho na contagem do ano.</small></div>`;
    });
    cont.innerHTML = html;
    // Alternar publicação × leitura reordena só as capas daquela coleção.
    cont.querySelectorAll('.btn-ordem-colecao').forEach(btn => {
      btn.addEventListener('click', () => {
        const colecao = colecoes[Number(btn.dataset.colecao)];
        if (!colecao) return;
        const modo = btn.dataset.ordem;
        const valor = (v) => {
          if (modo === 'leitura' && v.ordemLeitura != null) return Number(v.ordemLeitura);
          if (v.ordemPublicacao != null) return Number(v.ordemPublicacao);
          return Number(v.numero) || Infinity;
        };
        const ordenados = (colecao.livros || []).slice().sort((a, b) =>
          (valor(a) - valor(b)) || (a.titulo || '').localeCompare(b.titulo || ''));
        const alvo = cont.querySelector(`.capas-colecao[data-colecao="${btn.dataset.colecao}"]`);
        if (alvo) alvo.innerHTML = capasColecaoHtml(ordenados);
        cont.querySelectorAll(`.btn-ordem-colecao[data-colecao="${btn.dataset.colecao}"]`)
          .forEach(b => b.classList.toggle('active', b === btn));
      });
    });
  }
  function capasColecaoHtml(livrosColecao) {
    return livrosColecao.map(v => `<div class="text-center" style="width:56px">${v.urlCapa ? `<img src="${v.urlCapa}" alt="Capa de ${Util.escapeHTML(v.titulo)}" class="img-fluid rounded shadow-sm" loading="lazy">` : '<i class="fas fa-book fa-2x text-muted"></i>'}<div class="small text-muted">${v.numero ? 'nº ' + v.numero : ''}${v.papel && v.papel !== 'principal' ? '<br>' + Util.escapeHTML(v.papel) : ''}<br>${Util.escapeHTML(v.status || '')}</div></div>`).join('');
  }

  // Atualiza o "(ano)" nos cabeçalhos dos visuais escopados por ano.
  function atualizarTitulosComAno(ano) {
    const ids = [
      'titulo-ano-finalizados-mes',
      'titulo-ano-generos',
      'titulo-ano-subgeneros',
      'titulo-ano-dia-semana',
      'titulo-ano-velocidade',
      'titulo-ano-top-dias'
    ];
    ids.forEach(id => setText(id, `(${ano})`));
  }

  function renderizarFinalizadosMes(dados) {
    const el = document.getElementById('viz-finalizados-mes');
    if (!el || !dados) return;
    const total = dados.valores.reduce((a, b) => a + (Number(b) || 0), 0);
    setSub('sub-finalizados-mes', total > 0
      ? `${fmtNum(total)} ${total === 1 ? 'livro finalizado' : 'livros finalizados'} em ${anoSelecionado}`
      : `Nenhum livro finalizado em ${anoSelecionado} ainda`);
    el.innerHTML = colunasHtml(dados.labels, dados.valores, {
      iconeVazio: 'fa-book', textoVazio: 'Finalize um livro neste ano para ver o ritmo mês a mês.'
    });
  }

  function renderizarPaginasDia(dados) {
    const el = document.getElementById('viz-paginas-dia');
    if (!el || !dados) return;
    const total = dados.valores.reduce((a, b) => a + (Number(b) || 0), 0);
    const diasComLeitura = dados.valores.filter(v => Number(v) > 0).length;
    setSub('sub-paginas-dia', total > 0
      ? `${fmtNum(total)} páginas em ${diasComLeitura} ${diasComLeitura === 1 ? 'dia' : 'dias'} de leitura`
      : 'Últimos 30 dias, dia a dia');
    el.innerHTML = tendenciaHtml(dados.labels, dados.valores, {
      iconeVazio: 'fa-file-alt',
      textoVazio: 'Registre sessões de leitura para ver suas páginas dos últimos 30 dias.',
      formatar: v => fmtNum(v) + ' pág.',
      resumo: `<span><strong>${fmtNum(Math.round(total / 30))} pág.</strong><small>média por dia</small></span>
               <span><strong>${fmtNum(total)} pág.</strong><small>total em 30 dias</small></span>`
    });
  }

  function renderizarGeneros(generos) {
    const el = document.getElementById('viz-generos');
    if (!el) return;
    const itens = (generos || []).map(g => ({ rotulo: g.genero, valor: Number(g.count) || 0 }));
    const total = itens.reduce((a, i) => a + i.valor, 0);
    setSub('sub-generos', total > 0
      ? `${fmtNum(total)} livros finalizados em ${itens.length} ${itens.length === 1 ? 'gênero' : 'gêneros'}`
      : 'Livros finalizados no ano');
    el.innerHTML = roscaHtml(itens, {
      unidade: total === 1 ? 'livro' : 'livros', iconeVazio: 'fa-layer-group',
      textoVazio: 'Nenhum livro finalizado neste ano para distribuir por gênero.'
    });
  }

  function renderizarSubgeneros(subgeneros) {
    const el = document.getElementById('viz-subgeneros');
    if (!el) return;
    const itens = (subgeneros || []).slice().sort((a, b) => b.count - a.count);
    const total = itens.reduce((a, i) => a + (Number(i.count) || 0), 0);
    setSub('sub-subgeneros', total > 0
      ? `${fmtNum(total)} livros com subgênero em ${itens.length} ${itens.length === 1 ? 'subgênero' : 'subgêneros'}`
      : 'Livros finalizados no ano');
    el.innerHTML = barrasHtml(itens.map(i => ({
      rotulo: i.subgenero, valor: Number(i.count) || 0,
      exibicao: `${fmtNum(i.count)} · ${fmtPct(i.count, total)}`
    })), {
      iconeVazio: 'fa-tags',
      textoVazio: 'Nenhum livro finalizado neste ano tem subgênero preenchido.'
    });
  }

  function renderizarDiaSemana(dados) {
    const el = document.getElementById('viz-dia-semana');
    if (!el || !dados) return;
    const totalMin = dados.valores.reduce((a, b) => a + (Number(b) || 0), 0);
    const idxMax = dados.valores.indexOf(Math.max(...dados.valores));
    setSub('sub-dia-semana', totalMin > 0
      ? `${fmtNum(totalMin / 60, 1)} horas no ano · seu dia forte é ${String(dados.labels[idxMax]).toLowerCase()}`
      : 'Minutos de leitura acumulados no ano');
    const curtos = { 'Domingo': 'dom', 'Segunda': 'seg', 'Terça': 'ter', 'Quarta': 'qua', 'Quinta': 'qui', 'Sexta': 'sex', 'Sábado': 'sáb' };
    el.innerHTML = colunasHtml(dados.labels, dados.valores, {
      iconeVazio: 'fa-calendar-week',
      textoVazio: 'Registre sessões neste ano para ver em que dias você mais lê.',
      rotuloCurto: r => curtos[r] || r,
      formatar: v => v >= 60 ? fmtNum(v / 60, 1) + 'h' : fmtNum(v) + 'min'
    });
  }

  function renderizarVelocidadeMensal(dados) {
    const el = document.getElementById('viz-velocidade-mensal');
    if (!el) return;
    if (!dados) { el.innerHTML = vizVazio('fa-gauge-high', 'Sem dados de velocidade neste ano.'); return; }
    const ativos = dados.valores.map((v, i) => ({ v: Number(v) || 0, rotulo: dados.labels[i] })).filter(i => i.v > 0);
    const media = ativos.length ? Math.round(ativos.reduce((a, i) => a + i.v, 0) / ativos.length) : 0;
    setSub('sub-velocidade-mensal', media > 0
      ? `Média de ${fmtNum(media)} páginas por hora nos meses com leitura`
      : 'Páginas por hora, mês a mês');
    el.innerHTML = tendenciaHtml(dados.labels, dados.valores, {
      iconeVazio: 'fa-gauge-high',
      textoVazio: 'Registre sessões com tempo neste ano para ver sua velocidade mês a mês.',
      formatar: v => fmtNum(v) + ' pág/h',
      resumo: `<span><strong>${fmtNum(media)} pág/h</strong><small>média dos meses ativos</small></span>
               <span><strong>${fmtNum(ativos.length)}</strong><small>${ativos.length === 1 ? 'mês com leitura' : 'meses com leitura'}</small></span>`
    });
  }

  function preencherTopAutores(autores) {
    const el = document.getElementById('top-autores');
    if (!el) return;
    el.innerHTML = barrasHtml((autores || []).map(a => ({
      rotulo: a.nome, valor: Number(a.livros) || 0,
      exibicao: `${fmtNum(a.livros)} ${a.livros === 1 ? 'livro' : 'livros'}`
    })), { ranking: true, iconeVazio: 'fa-feather-pointed', textoVazio: 'Nenhum autor com livro finalizado neste ano.' });
  }

  function preencherTopEditoras(editoras) {
    const el = document.getElementById('top-editoras');
    if (!el) return;
    el.innerHTML = barrasHtml((editoras || []).map(e => ({
      rotulo: e.nome, valor: Number(e.livros) || 0,
      exibicao: `${fmtNum(e.livros)} ${e.livros === 1 ? 'livro' : 'livros'}`
    })), { ranking: true, iconeVazio: 'fa-building', textoVazio: 'Nenhuma editora com livro finalizado neste ano.' });
  }

  function preencherTopDiasLeitura(dias) {
    const el = document.getElementById('top-dias-leitura');
    if (!el) return;
    el.innerHTML = barrasHtml((dias || []).map(dia => ({
      rotulo: dia.data, valor: Number(dia.paginas) || 0,
      exibicao: `${fmtNum(dia.paginas)} pág.`, detalhe: dia.diaSemana, cor: corCategoria('dia-leitura')
    })), { ranking: true, iconeVazio: 'fa-ranking-star', textoVazio: 'Nenhum dia de leitura registrado neste ano.' });
  }

  function preencherResumo(d) {
    // Agora "no ano selecionado": totalLivros = livros finalizados no ano,
    // totalPaginas/totalHoras/velocidadeMedia = do ano; ver Code.gs.
    setText('stat-total-livros', d.totalLivros);
    setText('stat-total-paginas', d.totalPaginas);
    setText('stat-total-horas', d.totalHoras);
    setText('stat-velocidade', d.velocidadeMedia);
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  // Percepções em cartões: número grande, contexto e ação tocável.
  // Vêm da ação 'percepcoes' do API (dados reais); se ela falhar, cai
  // nos insights textuais antigos do resumo do ano.
  async function carregarPercepcoes(insightsAntigos) {
    try {
      const cartoes = await API.enviar({ acao: 'percepcoes' });
      if (Array.isArray(cartoes) && cartoes.length > 0) {
        renderizarPercepcoes(cartoes);
        return;
      }
      throw new Error('Sem percepções');
    } catch (e) {
      console.warn('Percepções não carregadas, usando insights do ano:', e);
      criarInsights(insightsAntigos);
    }
  }

  function renderizarPercepcoes(cartoes) {
    const cont = document.getElementById('insights-list');
    if (!cont) return;
    cont.innerHTML = cartoes.map((c, i) => `
      <article class="percepcao-cartao">
        <div class="percepcao-topo">
          <span class="percepcao-icone"><i class="fas ${Util.escapeHTML(c.icone || 'fa-lightbulb')}"></i></span>
          <span class="percepcao-titulo">${Util.escapeHTML(c.titulo || '')}</span>
        </div>
        <div class="percepcao-valor">${Util.escapeHTML(c.valor || '')}</div>
        <p class="percepcao-texto">${Util.escapeHTML(c.texto || '')}</p>
        ${c.acao ? `<button type="button" class="btn btn-sm btn-outline-primary percepcao-acao" data-pagina="${Util.escapeHTML(c.acao.pagina)}">${Util.escapeHTML(c.acao.rotulo)} <i class="fas fa-arrow-right ms-1"></i></button>` : ''}
      </article>`).join('');
    cont.querySelectorAll('.percepcao-acao').forEach(btn => {
      btn.addEventListener('click', () => {
        if (typeof activatePageGlobal === 'function') activatePageGlobal(btn.dataset.pagina);
      });
    });
  }

  function criarInsights(lista) {
    const cont = document.getElementById('insights-list');
    if (!cont) return;
    if (lista && lista.length) {
      cont.innerHTML = lista.map(texto => `
        <article class="percepcao-cartao">
          <div class="percepcao-topo">
            <span class="percepcao-icone"><i class="fas fa-lightbulb"></i></span>
            <span class="percepcao-titulo">Percepção</span>
          </div>
          <p class="percepcao-texto">${Util.escapeHTML(texto)}</p>
        </article>`).join('');
    } else {
      cont.innerHTML = '<p class="text-muted mb-0">Registre sessões de leitura para desbloquear percepções sobre o seu ritmo.</p>';
    }
  }

  /* ==================== INSIGHTS AVANÇADOS (hábitos ultrapersonalizados) ====================
     Não é escopado por ano — cruza o histórico inteiro de sessões (Humor,
     Clima, Local, etc.), então continua igual independente do seletor. */

  async function carregarInsightsAvancados() {
    try {
      const dados = await API.enviar({ acao: 'insightsAvancados' });
      if (dados && !dados.erro) {
        renderizarInsightsAvancados(dados);
      }
    } catch (e) {
      console.warn('Falha ao carregar insights avançados:', e);
    }
  }

  function renderizarInsightsAvancados(dados) {
  // ----- Mensagens textuais personalizadas -----
  const ul = document.getElementById('insights-avancados-list');
  if (ul) {
    if (dados.mensagens && dados.mensagens.length) {
      ul.innerHTML = dados.mensagens.map(texto => `
        <article class="percepcao-cartao">
          <div class="percepcao-topo">
            <span class="percepcao-icone"><i class="fas fa-brain"></i></span>
            <span class="percepcao-titulo">Hábito de leitura</span>
          </div>
          <p class="percepcao-texto">${Util.escapeHTML(texto)}</p>
        </article>`).join('');
    } else {
      ul.innerHTML = '<p class="text-muted mb-0">Registre mais sessões (com Humor, Clima e Local) para desbloquear insights personalizados.</p>';
    }
  }

  // ----- Velocidade por recorte (gênero, período, humor, duração) -----
  function renderizarVelocidade(id, lista, icones, textoVazio) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = barrasHtml((lista || []).map(item => ({
      rotulo: item.chave, valor: Number(item.velocidade) || 0,
      exibicao: `${fmtNum(item.velocidade, 1)} pág/h`,
      detalhe: item.sessoes ? `${fmtNum(item.sessoes)} ${item.sessoes === 1 ? 'sessão' : 'sessões'}` : '',
      icone: icones ? icones[item.chave] : null
    })), { iconeVazio: 'fa-gauge-high', textoVazio });
  }
  renderizarVelocidade('viz-velocidade-genero', dados.velocidadePorGenero, null,
    'Registre ao menos 2 sessões num gênero para comparar velocidades.');
  renderizarVelocidade('viz-velocidade-periodo', dados.velocidadePorPeriodo, ICONES_PERIODO,
    'Registre sessões com horário para ver seu período mais rápido.');
  renderizarVelocidade('viz-velocidade-humor', dados.velocidadePorHumor, ICONES_HUMOR,
    'Registre o humor em ao menos 2 sessões para ver como ele afeta seu ritmo.');
  renderizarVelocidade('viz-velocidade-duracao', dados.velocidadePorDuracao, null,
    'Registre sessões para comparar o rendimento por duração.');

  // ----- Clima: faixa de distribuição + detalhe por clima -----
  (function renderizarClima() {
    const el = document.getElementById('viz-clima');
    if (!el) return;
    const lista = dados.distribuicaoClima || [];
    const totalSessoes = lista.reduce((a, i) => a + (Number(i.sessoes) || 0), 0);
    if (!lista.length || totalSessoes <= 0) {
      el.innerHTML = vizVazio('fa-cloud-sun', 'Registre o clima nas sessões para ver em que tempo você mais lê.');
      return;
    }
    const faixa = lista.map(item => {
      const pct = ((Number(item.sessoes) || 0) / totalSessoes) * 100;
      return `<span style="width:${pct.toFixed(1)}%;background:${corCategoria(item.clima)}" title="${esc(item.clima)}: ${fmtNum(item.sessoes)} sessões (${fmtPct(item.sessoes, totalSessoes)})"></span>`;
    }).join('');
    el.innerHTML = `<div class="viz-faixa" role="img" aria-label="Distribuição das sessões por clima">${faixa}</div>` +
      barrasHtml(lista.map(item => ({
        rotulo: item.clima, valor: Number(item.sessoes) || 0,
        exibicao: `${fmtNum(item.sessoes)} ${item.sessoes === 1 ? 'sessão' : 'sessões'} · ${fmtPct(item.sessoes, totalSessoes)}`,
        detalhe: [
          item.paginas !== undefined ? `${fmtNum(item.paginas)} páginas` : null,
          item.duracaoMedia ? `sessão média de ${fmtNum(item.duracaoMedia)} min` : null
        ].filter(Boolean).join(' · '),
        icone: ICONES_CLIMA[item.clima]
      })), {});
  })();

  // ----- Nota média (escala 0–5) por humor e por gênero -----
  function renderizarNotas(id, lista, campoRotulo, campoBase, rotuloBase, icones, textoVazio) {
    const el = document.getElementById(id);
    if (!el) return;
    const itens = lista || [];
    if (!itens.length) { el.innerHTML = vizVazio('fa-star', textoVazio); return; }
    el.innerHTML = `<div class="viz-barras">` + itens.map(item => {
      const nota = Math.min(5, Math.max(0, Number(item.notaMedia) || 0));
      const cor = corCategoria(item[campoRotulo]);
      const icone = icones && icones[item[campoRotulo]]
        ? `<span class="viz-chip-icone" style="--viz-cor:${cor}"><i class="fas ${icones[item[campoRotulo]]}"></i></span>` : '';
      return `<div class="viz-barra" title="${esc(item[campoRotulo])}: nota média ${fmtNum(nota, 1)} de 5">
        <div class="viz-barra-topo">${icone}<span class="viz-rotulo">${esc(item[campoRotulo])}</span>
          <span class="viz-valor"><i class="fas fa-star viz-estrela"></i> ${fmtNum(nota, 1)}</span></div>
        <div class="viz-trilho"><div class="viz-preenchimento" style="width:${(nota / 5 * 100).toFixed(1)}%;background:${cor}"></div></div>
        <div class="viz-detalhe">${fmtNum(item[campoBase])} ${item[campoBase] === 1 ? rotuloBase[0] : rotuloBase[1]}</div>
      </div>`;
    }).join('') + `</div>`;
  }
  renderizarNotas('viz-nota-humor', dados.notaMediaPorHumor, 'humor', 'sessoes',
    ['sessão', 'sessões'], ICONES_HUMOR,
    'Registre o humor nas sessões e avalie os livros para ver essa relação.');
  renderizarNotas('viz-nota-genero', dados.notaMediaPorGenero, 'genero', 'livros',
    ['livro avaliado', 'livros avaliados'], null,
    'Avalie ao menos 2 livros de um gênero para comparar suas notas.');
  renderizarNotas('viz-nota-criterios', dados.notaMediaPorCriterio, 'criterio', 'livros',
    ['livro avaliado', 'livros avaliados'], null,
    'Avalie escrita, história ou conteúdo e impacto pessoal na ficha de um livro para ver as médias por critério.');

  // ----- Locais: ranking de velocidade -----
  (function renderizarLocais() {
    const el = document.getElementById('viz-local-velocidade');
    if (!el) return;
    el.innerHTML = barrasHtml((dados.velocidadePorLocal || []).map(item => ({
      rotulo: item.local, valor: Number(item.velocidade) || 0,
      exibicao: `${fmtNum(item.velocidade, 1)} pág/h`,
      detalhe: [
        item.sessoes ? `${fmtNum(item.sessoes)} ${item.sessoes === 1 ? 'sessão' : 'sessões'}` : null,
        item.duracaoMedia ? `sessão média de ${fmtNum(item.duracaoMedia)} min` : null
      ].filter(Boolean).join(' · '),
      icone: 'fa-location-dot'
    })), {
      ranking: true, iconeVazio: 'fa-location-dot',
      textoVazio: 'Registre o local em ao menos 2 sessões para descobrir onde você lê mais rápido.'
    });
  })();

  // ----- Abandono por gênero: proporção finalizados × abandonados -----
  (function renderizarAbandono() {
    const el = document.getElementById('viz-abandono-genero');
    if (!el) return;
    const lista = dados.taxaAbandonoPorGenero || [];
    if (!lista.length) {
      el.innerHTML = vizVazio('fa-ban', 'Finalize ou abandone ao menos 2 livros de um gênero para ver essa taxa.');
      return;
    }
    el.innerHTML = `<div class="viz-barras">` + lista.map(item => {
      const fin = Number(item.finalizados) || 0, ab = Number(item.abandonados) || 0;
      const total = fin + ab;
      const pctAb = total ? (ab / total) * 100 : 0;
      return `<div class="viz-barra" title="${esc(item.genero)}: ${fmtNum(fin)} finalizados, ${fmtNum(ab)} abandonados">
        <div class="viz-barra-topo"><span class="viz-rotulo">${esc(item.genero)}</span>
          <span class="viz-valor">${fmtNum(item.taxaAbandono)}% de abandono</span></div>
        <div class="viz-trilho viz-trilho--duplo">
          <div class="viz-preenchimento" style="width:${(100 - pctAb).toFixed(1)}%;background:${corCategoria(item.genero)}"></div>
          <div class="viz-preenchimento viz-preenchimento--abandono" style="width:${pctAb.toFixed(1)}%"></div>
        </div>
        <div class="viz-detalhe">${fmtNum(fin)} ${fin === 1 ? 'finalizado' : 'finalizados'} · ${fmtNum(ab)} ${ab === 1 ? 'abandonado' : 'abandonados'}</div>
      </div>`;
    }).join('') + `</div>
      <p class="viz-legenda-dupla"><span><i class="viz-ponto-cor viz-ponto-cor--genero"></i>finalizados</span>
      <span><i class="viz-ponto-cor viz-ponto-cor--abandono"></i>abandonados</span></p>`;
  })();

  // ----- Dias médios e densidade de anotações por gênero -----
  (function renderizarDiasGenero() {
    const el = document.getElementById('viz-dias-genero');
    if (!el) return;
    el.innerHTML = barrasHtml((dados.diasMediosPorGenero || []).map(item => ({
      rotulo: item.genero, valor: Number(item.diasMedios) || 0,
      exibicao: `${fmtNum(item.diasMedios)} ${item.diasMedios === 1 ? 'dia' : 'dias'}`,
      detalhe: `${fmtNum(item.livros)} ${item.livros === 1 ? 'livro' : 'livros'} com início e fim registrados`
    })), {
      iconeVazio: 'fa-calendar-days',
      textoVazio: 'Registre início e fim de ao menos 2 livros de um gênero para ver o tempo médio.'
    });
  })();
  (function renderizarDensidade() {
    const el = document.getElementById('viz-densidade-anotacoes');
    if (!el) return;
    el.innerHTML = barrasHtml((dados.densidadeAnotacoesPorGenero || []).map(item => ({
      rotulo: item.genero, valor: Number(item.densidade) || 0,
      exibicao: `${fmtNum(item.densidade, 1)} / 100 pág.`
    })), {
      iconeVazio: 'fa-pen-fancy',
      textoVazio: 'Faça anotações e leia ao menos 100 páginas de um gênero para ver a densidade.'
    });
  })();
}

  return { init };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => Estatisticas.init());
} else {
  Estatisticas.init();
}
