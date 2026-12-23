const Estatisticas = (() => {
  const graficos = {};
  let anoSelecionado = new Date().getFullYear();

  // Cores dos gráficos conforme o tema ativo (claro/escuro) — o Chart.js não
  // acompanha as variáveis CSS sozinho, então lemos a classe 'dark-mode' do
  // body e ajustamos os defaults antes de criar/recriar os gráficos.
  function temaEscuro() {
    return document.body.classList.contains('dark-mode');
  }
  function corTextoGrafico() {
    return temaEscuro() ? '#EDE7DA' : '#2B2721';
  }
  function corGradeGrafico() {
    return temaEscuro() ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
  }
  function aplicarTemaGraficos() {
    Chart.defaults.color = corTextoGrafico();
    Chart.defaults.borderColor = corGradeGrafico();
  }

  // Lê uma cor direto das variáveis CSS (variables.css) em vez de hardcoded,
  // pra os gráficos acompanharem o tema (claro/escuro/futuras mudanças de cor).
  function corCSS(varName) {
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim() || '#5C6B5A';
  }
  function corCSSrgba(varName, alpha) {
    const hex = corCSS(varName).replace('#', '');
    const bigint = parseInt(hex, 16);
    if (isNaN(bigint)) return `rgba(92,107,90,${alpha})`;
    const r = (bigint >> 16) & 255, g = (bigint >> 8) & 255, b = bigint & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // Paleta de cores gerada dinamicamente pro gráfico de gêneros — antes era um
  // array fixo de 6 cores, então a partir do 7º gênero cadastrado duas fatias
  // do doughnut ficavam com a cor idêntica. Usando o ângulo áureo, qualquer
  // quantidade de gêneros recebe tons bem distribuídos e nunca repetidos.
  function gerarPaletaGeneros(n) {
    const sat = 32;
    const luz = temaEscuro() ? 58 : 42;
    const cores = [];
    for (let i = 0; i < n; i++) {
      const matiz = (i * 137.508) % 360;
      cores.push(`hsl(${matiz.toFixed(0)}, ${sat}%, ${luz}%)`);
    }
    return cores;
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

    // Prepara containers e cria gráficos
    setTimeout(() => {
      aplicarTemaGraficos();
      prepararContainers();
      try { criarGraficoFinalizadosMes(dados.finalizadosPorMes); } catch(e) { console.warn(e); }
      try { criarGraficoPaginasDia(dados.paginasPorDia); } catch(e) { console.warn(e); }
      try { criarGraficoGeneros(dados.generos); } catch(e) { console.warn(e); }
      try { criarGraficoSubgeneros(dados.subgeneros); } catch(e) { console.warn(e); }
      try { criarGraficoDiaSemana(dados.tempoPorDiaSemana); } catch(e) { console.warn(e); }
      if (dados.velocidadeMensal) {
        try { criarGraficoVelocidadeMensal(dados.velocidadeMensal); } catch(e) { console.warn(e); }
      }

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

  function prepararContainers() {
    document.querySelectorAll('#page-estatisticas .card-body').forEach(cardBody => {
      if (cardBody.querySelector('canvas')) {
        cardBody.style.minHeight = '350px';
        cardBody.style.padding = '1rem';
      }
    });

    const ids = [
      'grafico-finalizados-mes',
      'grafico-paginas-dia',
      'grafico-generos',
      'grafico-subgeneros',
      'grafico-dia-semana',
      'grafico-velocidade-mensal'
    ];
    ids.forEach(id => {
      const canvas = document.getElementById(id);
      if (canvas) {
        const parentWidth = canvas.parentElement.clientWidth || 400;
        canvas.setAttribute('width', parentWidth);
        canvas.setAttribute('height', '250');
        canvas.style.width = '100%';
        canvas.style.height = '250px';
      }
    });
  }

  // Atualiza o "(ano)" nos cabeçalhos dos cards/gráficos escopados por ano —
  // chamado toda vez que os dados de um novo ano chegam, pra manter os
  // títulos sincronizados com o que está sendo exibido.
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

  function criarGraficoFinalizadosMes(dados) {
    const canvas = document.getElementById('grafico-finalizados-mes');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (graficos.finalizadosMes) graficos.finalizadosMes.destroy();
    graficos.finalizadosMes = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: dados.labels,
        datasets: [{
          label: 'Livros finalizados',
          data: dados.valores,
          backgroundColor: corCSSrgba('--primary', 0.75),
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, ticks: { stepSize: 1, color: corTextoGrafico() }, grid: { color: corGradeGrafico() } },
          x: { ticks: { color: corTextoGrafico() }, grid: { color: corGradeGrafico() } }
        }
      }
    });
  }

  function criarGraficoPaginasDia(dados) {
    const canvas = document.getElementById('grafico-paginas-dia');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (graficos.paginasDia) graficos.paginasDia.destroy();
    graficos.paginasDia = new Chart(ctx, {
      type: 'line',
      data: {
        labels: dados.labels,
        datasets: [{
          label: 'Páginas',
          data: dados.valores,
          borderColor: corCSS('--primary'),
          tension: 0.3,
          fill: true,
          backgroundColor: corCSSrgba('--primary', 0.12)
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, ticks: { color: corTextoGrafico() }, grid: { color: corGradeGrafico() } },
          x: { ticks: { color: corTextoGrafico() }, grid: { color: corGradeGrafico() } }
        }
      }
    });
  }

  function criarGraficoGeneros(generos) {
    const canvas = document.getElementById('grafico-generos');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (graficos.generos) graficos.generos.destroy();
    if (!generos || generos.length === 0) return;
    graficos.generos = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: generos.map(g => g.genero),
        datasets: [{
          data: generos.map(g => g.count),
          backgroundColor: gerarPaletaGeneros(generos.length)
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: corTextoGrafico() } } }
      }
    });
  }

  function criarGraficoSubgeneros(subgeneros) {
    const canvas = document.getElementById('grafico-subgeneros');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (graficos.subgeneros) { graficos.subgeneros.destroy(); graficos.subgeneros = null; }
    const vazio = document.getElementById('subgeneros-vazio');
    const temDados = subgeneros && subgeneros.length > 0;
    canvas.style.display = temDados ? '' : 'none';
    if (vazio) vazio.style.display = temDados ? 'none' : '';
    if (!temDados) return;
    graficos.subgeneros = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: subgeneros.map(s => s.subgenero),
        datasets: [{
          data: subgeneros.map(s => s.count),
          backgroundColor: gerarPaletaGeneros(subgeneros.length)
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: corTextoGrafico() } } }
      }
    });
  }

  function criarGraficoDiaSemana(dados) {
    const canvas = document.getElementById('grafico-dia-semana');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (graficos.diaSemana) graficos.diaSemana.destroy();
    graficos.diaSemana = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: dados.labels,
        datasets: [{
          label: 'Minutos',
          data: dados.valores,
          backgroundColor: corCSSrgba('--secondary', 0.75),
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { beginAtZero: true, ticks: { color: corTextoGrafico() }, grid: { color: corGradeGrafico() } },
          x: { ticks: { color: corTextoGrafico() }, grid: { color: corGradeGrafico() } }
        }
      }
    });
  }

  function criarGraficoVelocidadeMensal(dados) {
    const canvas = document.getElementById('grafico-velocidade-mensal');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (graficos.velocidadeMensal) graficos.velocidadeMensal.destroy();
    graficos.velocidadeMensal = new Chart(ctx, {
      type: 'line',
      data: {
        labels: dados.labels,
        datasets: [{
          label: 'Páginas/hora',
          data: dados.valores,
          borderColor: corCSS('--accent'),
          backgroundColor: corCSSrgba('--accent', 0.12),
          tension: 0.3,
          fill: true,
          pointRadius: 5,
          pointHoverRadius: 7
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: {
            beginAtZero: true,
            title: { display: true, text: 'Páginas por hora', color: corTextoGrafico() },
            ticks: { color: corTextoGrafico() },
            grid: { color: corGradeGrafico() }
          },
          x: {
            ticks: { color: corTextoGrafico() },
            grid: { color: corGradeGrafico() }
          }
        },
        plugins: {
          tooltip: {
            callbacks: {
              label: function(context) {
                return context.parsed.y + ' pág/h';
              }
            }
          }
        }
      }
    });
  }

  function preencherTopAutores(autores) {
    const ul = document.getElementById('top-autores');
    if (!ul) return;
    ul.innerHTML = '';
    if (autores && autores.length) {
      autores.forEach(a => {
        const li = document.createElement('li');
        li.className = 'list-group-item d-flex justify-content-between align-items-center';
        li.innerHTML = `${Util.escapeHTML(a.nome)} <span class="badge bg-primary rounded-pill">${a.livros}</span>`;
        ul.appendChild(li);
      });
    } else {
      ul.innerHTML = '<li class="list-group-item text-muted">Nenhum dado</li>';
    }
  }

  function preencherTopEditoras(editoras) {
    const ul = document.getElementById('top-editoras');
    if (!ul) return;
    ul.innerHTML = '';
    if (editoras && editoras.length) {
      editoras.forEach(e => {
        const li = document.createElement('li');
        li.className = 'list-group-item d-flex justify-content-between align-items-center';
        li.innerHTML = `${Util.escapeHTML(e.nome)} <span class="badge bg-secondary rounded-pill">${e.livros}</span>`;
        ul.appendChild(li);
      });
    } else {
      ul.innerHTML = '<li class="list-group-item text-muted">Nenhum dado</li>';
    }
  }

  function preencherTopDiasLeitura(dias) {
    const ul = document.getElementById('top-dias-leitura');
    if (!ul) return;
    ul.innerHTML = '';
    if (dias && dias.length) {
      const medalhas = ['🥇', '🥈', '🥉'];
      dias.forEach((dia, idx) => {
        const li = document.createElement('li');
        li.className = 'list-group-item d-flex justify-content-between align-items-center';
        const prefixo = medalhas[idx] ? medalhas[idx] + ' ' : (idx + 1) + 'º ';
        li.innerHTML = `${prefixo}${Util.escapeHTML(dia.data)} <span class="text-muted small ms-2 me-auto">${Util.escapeHTML(dia.diaSemana)}</span> <span class="badge bg-primary rounded-pill">${dia.paginas} pág.</span>`;
        ul.appendChild(li);
      });
    } else {
      ul.innerHTML = '<li class="list-group-item text-muted">Nenhum dado</li>';
    }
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

  // Aplica o tema atual aos gráficos (cores dos eixos, etc.)
  aplicarTemaGraficos();

  // ----- Gráficos de Velocidade -----
  criarGraficoBarraSimples('grafico-velocidade-genero', dados.velocidadePorGenero, 'pág/h');
  criarGraficoBarraSimples('grafico-velocidade-periodo', dados.velocidadePorPeriodo, 'pág/h');
  criarGraficoBarraSimples('grafico-velocidade-humor', dados.velocidadePorHumor, 'pág/h');
  criarGraficoBarraSimples('grafico-velocidade-duracao', dados.velocidadePorDuracao, 'pág/h');

  // ----- NOVO: Gráfico de Páginas por Clima -----
  const canvasClima = document.getElementById('grafico-paginas-clima');
  if (canvasClima) {
    // Destroi gráfico anterior se existir
    if (graficos['paginasClima']) graficos['paginasClima'].destroy();

    // Verifica se há dados de clima com páginas
    if (dados.distribuicaoClima && dados.distribuicaoClima.length) {
      // Verifica se o objeto contém a propriedade 'paginas' (adicionada no backend)
      const temPaginas = dados.distribuicaoClima.some(item => item.paginas !== undefined);
      if (temPaginas) {
        const ctx = canvasClima.getContext('2d');
        graficos['paginasClima'] = new Chart(ctx, {
          type: 'bar',
          data: {
            labels: dados.distribuicaoClima.map(item => item.clima),
            datasets: [{
              label: 'Páginas lidas',
              data: dados.distribuicaoClima.map(item => item.paginas),
              backgroundColor: corCSSrgba('--primary', 0.7),
              borderRadius: 4
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: function(context) {
                    return context.parsed.y + ' páginas';
                  }
                }
              }
            },
            scales: {
              y: {
                beginAtZero: true,
                ticks: { color: corTextoGrafico() },
                grid: { color: corGradeGrafico() }
              },
              x: {
                ticks: { color: corTextoGrafico() },
                grid: { color: corGradeGrafico() }
              }
            }
          }
        });
      } else {
        // Se o backend ainda não retornou 'paginas', mostra aviso
        canvasClima.parentElement.innerHTML +=
          '<p class="text-muted small">Atualize o backend para exibir páginas por clima.</p>';
      }
    } else {
      // Se não houver dados, limpa o canvas e mostra mensagem
      const ctx = canvasClima.getContext('2d');
      ctx.clearRect(0, 0, canvasClima.width, canvasClima.height);
      canvasClima.parentElement.innerHTML +=
        '<p class="text-muted small">Nenhuma sessão com clima registrado.</p>';
    }
  }

  // ----- Preenchimento das Tabelas -----
  preencherTabela('tabela-clima', dados.distribuicaoClima, r => [r.clima, r.sessoes, `${r.duracaoMedia} min`]);
  preencherTabela('tabela-nota-humor', dados.notaMediaPorHumor, r => [r.humor, r.notaMedia, r.sessoes]);
  preencherTabela('tabela-local-velocidade', dados.velocidadePorLocal, r => [r.local, `${r.velocidade} pág/h`, `${r.duracaoMedia} min`]);
  preencherTabela('tabela-abandono-genero', dados.taxaAbandonoPorGenero, r => [r.genero, r.finalizados, r.abandonados, `${r.taxaAbandono}%`]);
  preencherTabela('tabela-nota-genero', dados.notaMediaPorGenero, r => [r.genero, r.notaMedia, r.livros]);
  preencherTabela('tabela-dias-genero', dados.diasMediosPorGenero, r => [r.genero, `${r.diasMedios} dias`, r.livros]);
  preencherTabela('tabela-densidade-anotacoes', dados.densidadeAnotacoesPorGenero, r => [r.genero, r.densidade]);
}

  // Gráfico de barra genérico pra listas no formato [{ chave, velocidade, sessoes }]
  // vindas do backend — usado pelos 4 recortes de velocidade (gênero, período
  // do dia, humor, duração da sessão).
  function criarGraficoBarraSimples(canvasId, lista, sufixoLabel) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (graficos[canvasId]) graficos[canvasId].destroy();
    if (!lista || lista.length === 0) return;
    const ctx = canvas.getContext('2d');
    graficos[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: lista.map(item => item.chave),
        datasets: [{
          label: sufixoLabel,
          data: lista.map(item => item.velocidade),
          backgroundColor: corCSSrgba('--accent', 0.7),
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function(context) { return context.parsed.y + ' ' + sufixoLabel; }
            }
          }
        },
        scales: {
          y: { beginAtZero: true, ticks: { color: corTextoGrafico() }, grid: { color: corGradeGrafico() } },
          x: { ticks: { color: corTextoGrafico() }, grid: { color: corGradeGrafico() } }
        }
      }
    });
  }

  // Preenche uma <table> pelo ID com uma lista de objetos, usando
  // formatarLinha(item) => array de valores (um por coluna).
  function preencherTabela(tabelaId, lista, formatarLinha) {
    const tabela = document.getElementById(tabelaId);
    if (!tabela) return;
    const tbody = tabela.querySelector('tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!lista || lista.length === 0) {
      const colspan = tabela.querySelectorAll('thead th').length || 1;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td colspan="${colspan}" class="text-muted text-center">Sem dados suficientes ainda</td>`;
      tbody.appendChild(tr);
      return;
    }
    lista.forEach(item => {
      const tr = document.createElement('tr');
      tr.innerHTML = formatarLinha(item).map(v => `<td>${Util.escapeHTML(String(v))}</td>`).join('');
      tbody.appendChild(tr);
    });
  }

  return { init };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => Estatisticas.init());
} else {
  Estatisticas.init();
}
