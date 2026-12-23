const Metas = (() => {
  async function init() {
    const page = document.getElementById('page-metas');
    if (!page || !page.classList.contains('active')) return;

    console.log('🎯 Carregando metas...');
    configurarForm();
    await carregarMetas();
    await carregarConquistas();
    console.log('✅ Módulo Metas pronto.');
  }

  function configurarForm() {
    const form = document.getElementById('metas-form');
    document.getElementById('meta-ano').value = new Date().getFullYear();

    // Recalcula o ritmo (dia/semana/mês) enquanto digita
    ['meta-paginas', 'meta-ano'].forEach(id => {
      document.getElementById(id).addEventListener('input', atualizarDerivadas);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!navigator.onLine) {
        Util.toast('Você está offline. Conecte-se para salvar metas.', 'warning');
        return;
      }
      const ano = Number(document.getElementById('meta-ano').value) || new Date().getFullYear();
      const metaPaginas = Number(document.getElementById('meta-paginas').value) || 0;
      const meta = {
        ano,
        metaLivros: Number(document.getElementById('meta-livros').value) || 0,
        metaPaginas,
        // mensal/semanal/diária são sempre derivadas da meta anual de páginas
        ...derivarMetasPaginas(metaPaginas, ano)
      };
      try {
        const resp = await API.enviar({ acao: 'saveGoal', meta });
        if (resp && resp.status === 'ok') {
          Util.toast('Metas salvas!', 'success');
          carregarMetas();
        }
      } catch (err) {
        Util.toast('Erro ao salvar metas: ' + err.message, 'danger');
      }
    });
  }

  // Metas de páginas por dia/semana/mês a partir da meta anual (mesma regra
  // de API.obterMetas: arredonda pra cima; ano bissexto tem 366 dias).
  function derivarMetasPaginas(metaPaginas, ano) {
    const anual = Number(metaPaginas) || 0;
    const diasAno = ((ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0) ? 366 : 365;
    return {
      metaMensal: Math.ceil(anual / 12),
      metaSemanal: Math.ceil((anual * 7) / diasAno),
      metaDiaria: Math.ceil(anual / diasAno),
      diasAno
    };
  }

  function atualizarDerivadas() {
    const anual = Number(document.getElementById('meta-paginas').value) || 0;
    const ano = Number(document.getElementById('meta-ano').value) || new Date().getFullYear();
    const d = derivarMetasPaginas(anual, ano);
    const fmt = (n) => n.toLocaleString('pt-BR');
    document.getElementById('meta-diaria-valor').textContent = fmt(d.metaDiaria);
    document.getElementById('meta-semanal-valor').textContent = fmt(d.metaSemanal);
    document.getElementById('meta-mensal-valor').textContent = fmt(d.metaMensal);
    document.getElementById('metas-derivadas-nota').textContent = anual > 0
      ? `${fmt(anual)} páginas ÷ ${d.diasAno} dias do ano. Semana = 7 dias; mês = 1/12 da meta.`
      : 'Informe a meta de páginas do ano para ver o ritmo necessário.';
  }

  async function carregarMetas() {
    try {
      const resp = await API.enviar({ acao: 'getGoals' });
      if (resp && resp.progresso) {
        DB.salvarMetas(resp.meta).catch(e => console.warn('Cache metas falhou:', e));
        exibirProgresso(resp.meta, resp.progresso);
      }
    } catch (e) {
      console.warn('Falha na API, tentando cache offline...');
      const ano = new Date().getFullYear();
      const cached = await DB.obterMetas(ano);
      if (cached) {
        // Simula um progresso mínimo para exibição
        const progresso = {
          livrosFinalizados: 0,
          paginasLidasAno: 0,
          paginasLidasMes: 0,
          percentualLivros: 0,
          percentualPaginas: 0,
          paginasParaMetaMensal: 0,
          paginasPorDiaNecessarias: 0
        };
        exibirProgresso(cached, progresso);
        Util.toast('Modo offline - metas do último acesso.', 'info');
      }
    }
  }

  function exibirProgresso(meta, prog) {
    document.getElementById('meta-ano').value = meta.ano;
    document.getElementById('meta-livros').value = meta.metaLivros || 0;
    document.getElementById('meta-paginas').value = meta.metaPaginas || 0;
    atualizarDerivadas();

    atualizarAnel('prog-livros', 'prog-livros-label', prog.percentualLivros);
    document.getElementById('texto-prog-livros').textContent =
      `${prog.livrosFinalizados} de ${meta.metaLivros} livros`;

    atualizarAnel('prog-paginas', 'prog-paginas-label', prog.percentualPaginas);
    document.getElementById('texto-prog-paginas').textContent =
      `${prog.paginasLidasAno.toLocaleString('pt-BR')} de ${meta.metaPaginas.toLocaleString('pt-BR')} páginas`;

    const infoMensal = document.getElementById('info-meta-mensal');
    if (!(meta.metaMensal > 0)) {
      infoMensal.textContent = 'Defina a meta de páginas do ano para acompanhar a meta mensal.';
    } else if (prog.paginasParaMetaMensal > 0) {
      infoMensal.textContent =
        `Faltam ${prog.paginasParaMetaMensal.toLocaleString('pt-BR')} páginas para bater a meta mensal ` +
        `(${meta.metaMensal.toLocaleString('pt-BR')}). ` +
        (prog.paginasPorDiaNecessarias > 0
          ? `Leia ${prog.paginasPorDiaNecessarias} ${prog.paginasPorDiaNecessarias === 1 ? 'página' : 'páginas'} por dia.`
          : '');
    } else {
      infoMensal.textContent = 'Meta mensal já batida!';
    }
  }

  // Atualiza um anel de progresso circular (SVG <circle>) via
  // stroke-dasharray/stroke-dashoffset, e escreve a porcentagem no label
  // central sobreposto. idCirculo é o <circle class="progress-ring-fill">;
  // idLabel é o <div class="progress-ring-label"> por cima dele.
  function atualizarAnel(idCirculo, idLabel, percentual) {
    const circulo = document.getElementById(idCirculo);
    const label = document.getElementById(idLabel);
    if (!circulo) return;
    const raio = circulo.r.baseVal.value;
    const circunferencia = 2 * Math.PI * raio;
    const pct = Math.max(0, Math.min(100, percentual || 0));
    circulo.style.strokeDasharray = `${circunferencia} ${circunferencia}`;
    circulo.style.strokeDashoffset = circunferencia * (1 - pct / 100);
    if (label) label.textContent = pct + '%';
  }

  let conquistasCache = [];
  let filtroConquistas = 'todas';

  async function carregarConquistas() {
    let conquistas = [];
    try {
      const resp = await API.enviar({ acao: 'listAchievements' });
      if (Array.isArray(resp)) {
        conquistas = resp;
        DB.salvarConquistas(resp).catch(e => console.warn('Cache conquistas falhou:', e));
      }
    } catch (e) {
      console.warn('Falha na API, tentando cache offline...');
      conquistas = await DB.obterConquistas();
      if (conquistas.length > 0) {
        Util.toast('Modo offline - conquistas do último acesso.', 'info');
      }
    }
    conquistasCache = conquistas;
    renderizarConquistas();

    document.querySelectorAll('.conquistas-filtro').forEach(btn => {
      btn.onclick = () => {
        filtroConquistas = btn.dataset.filtro;
        document.querySelectorAll('.conquistas-filtro').forEach(b =>
          b.classList.toggle('active', b === btn));
        renderizarConquistas();
      };
    });

    document.getElementById('verificar-conquistas-btn').onclick = async () => {
      if (!navigator.onLine) {
        Util.toast('Você está offline. Conecte-se para verificar conquistas.', 'warning');
        return;
      }
      const novas = await API.enviar({ acao: 'checkAchievements', origem: 'manual' });
      if (Array.isArray(novas) && novas.length > 0) {
        // O aviso celebrativo aparece pelo evento 'conquistas:novas'.
        carregarConquistas();
      } else {
        Util.toast('Nenhuma conquista nova por enquanto. Continue lendo!', 'info');
      }
    };
  }

  function fmtNumero(n) {
    return Number(n || 0).toLocaleString('pt-BR');
  }

  function cartaoConquista(c) {
    const obtida = !!c.Obtida;
    const data = obtida && c.DataConquistada
      ? new Date(c.DataConquistada).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })
      : '';
    const progressoTexto = obtida
      ? `Conquistada${data ? ' em ' + data : ''}`
      : `${fmtNumero(c.Progresso)} de ${fmtNumero(c.Meta)} ${Util.escapeHTML(c.Unidade || '')}`;
    return `
      <div class="conquista-card ${obtida ? 'conquistada' : ''}">
        <div class="conquista-badge"><i class="fas ${Util.escapeHTML(c.Icone || 'fa-trophy')}"></i></div>
        <strong class="conquista-nome">${Util.escapeHTML(c.Nome)}</strong>
        <small class="conquista-descricao">${Util.escapeHTML(c['Descrição'] || '')}</small>
        <div class="progress conquista-progresso" role="progressbar"
             aria-valuenow="${c.Percentual || 0}" aria-valuemin="0" aria-valuemax="100"
             aria-label="Progresso de ${Util.escapeHTML(c.Nome)}">
          <div class="progress-bar ${obtida ? 'bg-warning' : ''}" style="width:${c.Percentual || 0}%"></div>
        </div>
        <small class="conquista-progresso-texto ${obtida ? 'text-success fw-bold' : 'text-muted'}">${progressoTexto}</small>
      </div>`;
  }

  function renderizarConquistas() {
    const grid = document.getElementById('conquistas-grid');
    const resumo = document.getElementById('conquistas-resumo');
    const proximas = document.getElementById('conquistas-proximas');
    if (!grid) return;
    const todas = conquistasCache || [];
    const obtidas = todas.filter(c => c.Obtida);
    const pct = todas.length ? Math.round((obtidas.length / todas.length) * 100) : 0;

    if (resumo) {
      resumo.innerHTML = `
        <div class="conquistas-resumo-cartao">
          <div class="conquistas-resumo-numero">${obtidas.length}<span> de ${todas.length}</span></div>
          <div class="conquistas-resumo-texto">
            <strong>conquistas desbloqueadas</strong>
            <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Conquistas desbloqueadas">
              <div class="progress-bar bg-warning" style="width:${pct}%"></div>
            </div>
            <small>${pct}% do catálogo. Novas conquistas avisam na hora em que você as fecha.</small>
          </div>
        </div>`;
    }

    if (proximas) {
      const perto = todas
        .filter(c => !c.Obtida && (c.Percentual || 0) > 0)
        .sort((a, b) => (b.Percentual || 0) - (a.Percentual || 0))
        .slice(0, 3);
      proximas.innerHTML = perto.length ? `
        <h3 class="conquistas-secao-titulo"><i class="fas fa-bullseye me-2"></i>Quase lá</h3>
        <div class="conquistas-grade">${perto.map(cartaoConquista).join('')}</div>` : '';
    }

    const filtradas = todas.filter(c => {
      if (filtroConquistas === 'conquistadas') return !!c.Obtida;
      if (filtroConquistas === 'progresso') return !c.Obtida;
      return true;
    });
    const categorias = [];
    filtradas.forEach(c => {
      const nome = c.Categoria || 'Outras conquistas';
      let grupo = categorias.find(g => g.nome === nome);
      if (!grupo) { grupo = { nome, itens: [] }; categorias.push(grupo); }
      grupo.itens.push(c);
    });
    grid.innerHTML = categorias.length ? categorias.map(g => `
      <h3 class="conquistas-secao-titulo">${Util.escapeHTML(g.nome)}
        <span class="text-muted">· ${g.itens.filter(c => c.Obtida).length} de ${g.itens.length}</span>
      </h3>
      <div class="conquistas-grade">${g.itens.map(cartaoConquista).join('')}</div>`).join('')
      : '<p class="text-muted mb-0">Nenhuma conquista neste filtro ainda.</p>';
  }

  return { init };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => Metas.init());
} else {
  Metas.init();
}
