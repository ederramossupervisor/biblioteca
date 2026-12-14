// Busca única: notas, pareceres, legislações e modelos
const Busca = (() => {
  const VALIDADE_MS = 60000;      // reaproveita os dados carregados por 1 minuto
  const POR_GRUPO = 8;            // resultados mostrados por grupo, antes de "ver todos"

  let consulta = '';
  let grupoAtivo = '';
  let dados = null;
  let carregadoEm = 0;

  // Ignora acentos e maiúsculas sem mudar o tamanho do texto (para destacar no original)
  const dobrar = s => String(s ?? '').split('').map(c => (c.normalize('NFD')[0] ?? c).toLowerCase()).join('');

  const GRUPOS = [
    {
      id: 'notas', rotulo: 'Notas', icone: 'bi-journal-text',
      campos: n => ({
        titulo: n.titulo,
        corpo: [n.conteudo, ...(n.audios ?? []).map(a => a.transcricao)].filter(Boolean).join('\n'),
        extra: n.escolas?.nome
      })
    },
    {
      id: 'pareceres', rotulo: 'Pareceres', icone: 'bi-file-earmark-text',
      campos: p => ({ titulo: p.titulo, corpo: p.observacao, extra: `${p.tema} ${p.escolas?.nome ?? ''} ${p.nome_arquivo}` })
    },
    {
      id: 'legislacoes', rotulo: 'Legislações', icone: 'bi-bank',
      campos: l => ({ titulo: l.titulo, corpo: l.ementa, extra: `${l.tipo} ${l.numero ?? ''} ${l.ano ?? ''} ${l.tema ?? ''} ${l.nome_arquivo}` })
    },
    {
      id: 'modelos', rotulo: 'Modelos', icone: 'bi-files',
      campos: m => ({ titulo: m.titulo, corpo: m.descricao, extra: `${m.categoria} ${m.nome_arquivo}` })
    }
  ];

  const carregar = async (forcar = false) => {
    if (!forcar && dados && Date.now() - carregadoEm < VALIDADE_MS) return dados;
    const respostas = await Promise.all([
      Db.client.from('notas').select(Notas.SELECAO).order('updated_at', { ascending: false }),
      Db.client.from('pareceres').select('*, escolas(nome)').order('data_documento', { ascending: false }),
      Db.client.from('legislacoes').select('*').order('ano', { ascending: false, nullsFirst: false }),
      Db.client.from('modelos').select('*').order('titulo')
    ]);
    respostas.forEach(r => { if (r.error) throw r.error; });
    dados = { notas: respostas[0].data, pareceres: respostas[1].data, legislacoes: respostas[2].data, modelos: respostas[3].data };
    carregadoEm = Date.now();
    return dados;
  };

  // Todos os termos precisam aparecer; título pesa mais que o resto
  const pontuar = (grupo, reg, termos) => {
    const c = grupo.campos(reg);
    const t = dobrar(c.titulo), b = dobrar(c.corpo), x = dobrar(c.extra);
    let pontos = 0;
    for (const termo of termos) {
      const noTitulo = t.includes(termo), noResto = b.includes(termo) || x.includes(termo);
      if (!noTitulo && !noResto) return 0;
      pontos += (noTitulo ? 3 : 0) + (noResto ? 1 : 0);
    }
    return pontos;
  };

  const buscar = (base, termos) => Object.fromEntries(GRUPOS.map(g => [
    g.id,
    base[g.id].map(reg => ({ reg, pontos: pontuar(g, reg, termos) })).filter(r => r.pontos > 0)
      .sort((a, b) => b.pontos - a.pontos).map(r => r.reg)
  ]));

  const destacar = (texto, termos) => {
    const t = String(texto ?? '');
    const f = dobrar(t);
    const marcado = new Array(t.length).fill(false);
    for (const termo of termos) {
      let i = f.indexOf(termo);
      while (i !== -1) {
        marcado.fill(true, i, i + termo.length);
        i = f.indexOf(termo, i + termo.length);
      }
    }
    let saida = '', aberto = false;
    for (let i = 0; i < t.length; i++) {
      if (marcado[i] && !aberto) { saida += '<mark>'; aberto = true; }
      if (!marcado[i] && aberto) { saida += '</mark>'; aberto = false; }
      saida += Utils.esc(t[i]);
    }
    return aberto ? `${saida}</mark>` : saida;
  };

  // Trecho do texto em volta do primeiro termo encontrado
  const trecho = (texto, termos) => {
    const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    const f = dobrar(t);
    let pos = -1;
    for (const termo of termos) {
      const i = f.indexOf(termo);
      if (i !== -1 && (pos === -1 || i < pos)) pos = i;
    }
    if (pos === -1) return t.length > 140 ? `${t.slice(0, 140)}…` : t;
    const ini = Math.max(0, pos - 50), fim = Math.min(t.length, pos + 110);
    return `${ini > 0 ? '…' : ''}${t.slice(ini, fim)}${fim < t.length ? '…' : ''}`;
  };

  const linha = (g, reg, termos) => {
    const c = g.campos(reg);
    const titulo = destacar(c.titulo, termos);
    const resumo = c.corpo ? `<div class="snippet">${destacar(trecho(c.corpo, termos), termos)}</div>` : '';
    if (g.id === 'notas') {
      return `
        <li class="item resultado" data-g="notas" data-id="${reg.id}">
          <div class="item-corpo" role="button" tabindex="0">
            <div class="item-titulo">${titulo}</div>
            <div class="item-meta">
              ${reg.escolas ? `<span>${Utils.esc(Utils.escolaCurta(reg.escolas.nome))}</span>` : ''}
              ${reg.agendamentos ? `<span><i class="bi bi-calendar-event"></i> Visita ${Utils.fmtData(reg.agendamentos.data).slice(0, 5)}</span>` : ''}
              <span>${Utils.fmtData(reg.updated_at.slice(0, 10))}</span>
            </div>
            ${resumo}
          </div>
        </li>`;
    }
    const meta = {
      pareceres: `<span class="chip chip-tipo">${Utils.esc(reg.tema)}</span><span>${Utils.esc(Utils.escolaCurta(reg.escolas?.nome))}</span><span>${Utils.fmtData(reg.data_documento)}</span>`,
      legislacoes: `<span class="chip chip-tipo">${Utils.esc(`${reg.tipo}${reg.numero ? ` nº ${reg.numero}` : ''}${reg.ano ? `/${reg.ano}` : ''}`)}</span>${reg.tema ? `<span>${Utils.esc(reg.tema)}</span>` : ''}`,
      modelos: `<span class="chip chip-tipo">${Utils.esc(reg.categoria)}</span><span>${Utils.esc(reg.nome_arquivo)}</span>`
    }[g.id];
    return `
      <li class="item resultado" data-g="${g.id}" data-id="${reg.id}">
        <div class="item-corpo" role="button" tabindex="0">
          <div class="item-titulo">${titulo}</div>
          <div class="item-meta">${meta}</div>
          ${resumo}
        </div>
        ${Drive.botoesHtml(reg.titulo)}
      </li>`;
  };

  const render = async view => {
    view.innerHTML = `
      <div class="cabecalho"><h1>Buscar</h1></div>
      <div class="busca-campo">
        <i class="bi bi-search" aria-hidden="true"></i>
        <input id="busca-q" type="search" class="form-control" placeholder="Notas, pareceres, legislações e modelos" autocomplete="off" aria-label="Buscar em notas, pareceres, legislações e modelos" value="${Utils.esc(consulta)}">
      </div>
      <div id="busca-corpo"><div class="carregando">Carregando…</div></div>`;

    const campo = view.querySelector('#busca-q');
    const corpo = view.querySelector('#busca-corpo');
    let base;
    try {
      base = await carregar(true);
    } catch (e) {
      console.error(e);
      corpo.innerHTML = `${Utils.vazio('Não foi possível carregar os dados.', 'Verifique a internet e tente de novo.')}<p class="text-center mt-2"><button class="btn btn-light" id="busca-tentar">Tentar de novo</button></p>`;
      corpo.querySelector('#busca-tentar').onclick = () => render(view);
      return;
    }

    const recarregarDados = async () => { dados = null; await render(view); };

    const desenhar = () => {
      const termos = dobrar(consulta).split(/\s+/).filter(Boolean);
      if (consulta.trim().length < 2) {
        corpo.innerHTML = Utils.vazio('Digite pelo menos 2 letras.',
          `Procura em ${base.notas.length} notas, ${base.pareceres.length} pareceres, ${base.legislacoes.length} legislações e ${base.modelos.length} modelos.`);
        return;
      }
      const achados = buscar(base, termos);
      const total = GRUPOS.reduce((s, g) => s + achados[g.id].length, 0);
      if (!total) {
        corpo.innerHTML = Utils.vazio('Nada encontrado.', 'Tente outras palavras ou menos termos.');
        return;
      }
      if (grupoAtivo && !achados[grupoAtivo]?.length) grupoAtivo = '';

      corpo.innerHTML = `
        <div class="abas" role="tablist">
          <button role="tab" class="${!grupoAtivo ? 'ativa' : ''}" data-grupo="">Tudo <span class="contagem">${total}</span></button>
          ${GRUPOS.filter(g => achados[g.id].length).map(g =>
            `<button role="tab" class="${grupoAtivo === g.id ? 'ativa' : ''}" data-grupo="${g.id}">${g.rotulo} <span class="contagem">${achados[g.id].length}</span></button>`).join('')}
        </div>
        ${GRUPOS.filter(g => achados[g.id].length && (!grupoAtivo || grupoAtivo === g.id)).map(g => {
          const lista = achados[g.id];
          const mostrar = grupoAtivo ? lista : lista.slice(0, POR_GRUPO);
          return `
            <h2 class="secao"><i class="bi ${g.icone}"></i> ${g.rotulo} <span class="contagem">${lista.length}</span></h2>
            <ul class="lista">${mostrar.map(r => linha(g, r, termos)).join('')}</ul>
            ${!grupoAtivo && lista.length > POR_GRUPO ? `<div class="rodape-secao"><span></span><button type="button" class="btn btn-sm btn-link" data-grupo="${g.id}">Ver todos os ${lista.length}</button></div>` : ''}`;
        }).join('')}`;

      corpo.querySelectorAll('[data-grupo]').forEach(b => b.addEventListener('click', () => { grupoAtivo = b.dataset.grupo; desenhar(); }));

      corpo.querySelectorAll('.resultado').forEach(li => {
        const grupo = li.dataset.g;
        const reg = base[grupo].find(x => x.id === li.dataset.id);
        const corpoItem = li.querySelector('.item-corpo');
        const abrir = () => {
          if (grupo === 'notas') Notas.abrir(reg, recarregarDados);
          else Drive.ver(reg.drive_file_id, reg.mime_type, reg.nome_arquivo).catch(Utils.erro);
        };
        corpoItem.addEventListener('click', abrir);
        corpoItem.addEventListener('keydown', e => { if (e.key === 'Enter') abrir(); });
        if (grupo !== 'notas') Drive.ligarBotoes(li, reg);
      });
    };

    let espera;
    campo.addEventListener('input', () => {
      consulta = campo.value;
      clearTimeout(espera);
      espera = setTimeout(desenhar, 150);
    });
    desenhar();
    campo.focus();
  };

  return { render };
})();
