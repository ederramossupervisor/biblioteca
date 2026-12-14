// Roteiro/checklist das visitas às escolas. O conteúdo fica em roteiro-conteudo.js
const Roteiro = (() => {
  const ROT = RoteiroConteudo.ROTEIROS;
  const SELECAO = '*, escolas(nome)';
  const SITUACOES = [
    { v: 'ok', rotulo: 'Conforme', icone: 'bi-check-lg' },
    { v: 'nc', rotulo: 'Não conforme', icone: 'bi-x-lg' },
    { v: 'na', rotulo: 'Não se aplica', icone: 'bi-dash-lg' }
  ];
  const DEBOUNCE_MS = 700;

  let aberto = null;          // roteiro aberto (linha do banco)
  let soPendentes = false;
  let temporizador = null;

  const chaveSujo = id => `roteiro-sujo:${id}`;

  const traduzir = e => {
    if (e?.code === '42P01' || /roteiros_visita/.test(e?.message ?? '')) {
      return new Error('Falta criar a tabela "roteiros_visita" no Supabase. Rode o arquivo supabase/migrations/20261211_roteiros_visita.sql.');
    }
    return e;
  };

  // ---------- Contagens ----------
  const contar = (tipo, respostas) => {
    const itens = RoteiroConteudo.itensDe(ROT[tipo]);
    const c = { total: itens.length, ok: 0, nc: 0, na: 0 };
    itens.forEach(i => { const s = respostas?.[i.id]?.s; if (c[s] !== undefined) c[s]++; });
    c.feitos = c.ok + c.nc + c.na;
    return c;
  };

  const tituloDe = r => `${ROT[r.tipo]?.curto ?? 'Roteiro'}${r.escolas?.nome ? ` · ${Utils.escolaCurta(r.escolas.nome)}` : ''}`;

  // ---------- Banco ----------
  const listar = async () => {
    const { data, error } = await Db.client.from('roteiros_visita').select(SELECAO)
      .order('data', { ascending: false }).order('created_at', { ascending: false }).limit(40);
    if (error) throw traduzir(error);
    return data;
  };

  const criar = async ({ tipo, escola_id, agendamento_id, data }) => {
    const { data: linha, error } = await Db.client.from('roteiros_visita')
      .insert({ tipo, escola_id: escola_id || null, agendamento_id: agendamento_id || null, data: data || Utils.hojeISO() })
      .select(SELECAO).single();
    if (error) throw traduzir(error);
    return linha;
  };

  const gravar = async r => {
    const { error } = await Db.client.from('roteiros_visita')
      .update({ respostas: r.respostas, concluido: r.concluido, updated_at: new Date().toISOString() }).eq('id', r.id);
    if (error) throw error;
    try { localStorage.removeItem(chaveSujo(r.id)); } catch (_) {}
  };

  // Guarda no aparelho na hora e envia ao banco logo depois (funciona mesmo com sinal fraco na escola)
  const agendarGravacao = r => {
    try { localStorage.setItem(chaveSujo(r.id), JSON.stringify({ respostas: r.respostas, concluido: r.concluido })); } catch (_) {}
    clearTimeout(temporizador);
    temporizador = setTimeout(() => gravar(r).catch(() => Utils.toast('Sem conexão: o roteiro foi guardado neste aparelho.', 'erro')), DEBOUNCE_MS);
  };

  const aplicarSujo = r => {
    try {
      const s = JSON.parse(localStorage.getItem(chaveSujo(r.id)));
      if (s) { r.respostas = s.respostas ?? r.respostas; r.concluido = s.concluido ?? r.concluido; gravar(r).catch(() => {}); }
    } catch (_) {}
    return r;
  };

  // ---------- Resumo e tarefa ----------
  const resumo = r => {
    const def = ROT[r.tipo];
    const itens = RoteiroConteudo.itensDe(def);
    const c = contar(r.tipo, r.respostas);
    const linha = i => `- ${i.texto}${r.respostas[i.id]?.o ? `\n  Obs.: ${r.respostas[i.id].o}` : ''}`;
    const por = s => itens.filter(i => r.respostas[i.id]?.s === s);
    const nc = por('nc');
    const faltam = itens.filter(i => !r.respostas[i.id]?.s);
    const obsOk = por('ok').filter(i => r.respostas[i.id]?.o);
    return [
      `${def.nome}`,
      `${r.escolas?.nome ? `Escola: ${r.escolas.nome}\n` : ''}Data: ${Utils.fmtData(r.data)}`,
      `Conformes: ${c.ok} · Não conformes: ${c.nc} · Não se aplica: ${c.na} · Não verificados: ${c.total - c.feitos}`,
      nc.length ? `NÃO CONFORMIDADES\n${nc.map(linha).join('\n')}` : 'Nenhuma não conformidade registrada.',
      obsOk.length ? `OBSERVAÇÕES EM ITENS CONFORMES\n${obsOk.map(linha).join('\n')}` : '',
      faltam.length ? `NÃO VERIFICADOS\n${faltam.map(i => `- ${i.texto}`).join('\n')}` : ''
    ].filter(Boolean).join('\n\n');
  };

  const criarTarefa = r => {
    const itens = RoteiroConteudo.itensDe(ROT[r.tipo]).filter(i => r.respostas[i.id]?.s === 'nc');
    if (!itens.length) { Utils.toast('Nenhuma não conformidade marcada.', 'erro'); return; }
    const nome = Utils.escolaCurta(r.escolas?.nome);
    Tarefas.nova({
      titulo: `Providências - ${nome || ROT[r.tipo].curto} - ${Utils.fmtData(r.data).slice(0, 5)}`,
      descricao: `${itens.map(i => `- ${i.texto}${r.respostas[i.id]?.o ? ` (${r.respostas[i.id].o})` : ''}`).join('\n')}\n\nOrigem: roteiro de visita de ${Utils.fmtData(r.data)}`,
      escola_id: r.escola_id,
      prazo: Tarefas.prazoSugerido(r.data),
      agendamento_id: r.agendamento_id
    });
  };

  // ---------- Tela: roteiro aberto ----------
  const itemHtml = (i, resp) => {
    const s = resp?.s;
    const obs = resp?.o ?? '';
    return `
      <li class="rot-item ${s ? 'resp' : ''} ${s === 'nc' ? 'nc' : ''}" data-id="${i.id}">
        <div class="rot-texto">${Utils.esc(i.texto)}</div>
        <div class="rot-botoes" role="group" aria-label="Situação do item">
          ${SITUACOES.map(x => `<button type="button" class="rot-b rot-${x.v} ${s === x.v ? 'sel' : ''}" data-s="${x.v}" aria-pressed="${s === x.v}"><i class="bi ${x.icone}"></i><span>${x.rotulo}</span></button>`).join('')}
          <button type="button" class="rot-b rot-nota" data-acao="obs" aria-label="Observação do item" title="Observação"><i class="bi bi-chat-left-text"></i></button>
        </div>
        <input type="text" class="form-control form-control-sm rot-obs" data-obs aria-label="Observação" placeholder="Observação (o que encontrou, o que combinou)" value="${Utils.esc(obs)}" ${s === 'nc' || obs ? '' : 'hidden'}>
      </li>`;
  };

  const detalhe = (view, r) => {
    const def = ROT[r.tipo];
    const topo = () => {
      const c = contar(r.tipo, r.respostas);
      const pct = Math.round(c.feitos / c.total * 100);
      view.querySelector('#rot-prog-texto').innerHTML = `<strong>${c.feitos} de ${c.total}</strong> itens verificados${c.nc ? ` · <span class="texto-alerta">${c.nc} não conforme${c.nc > 1 ? 's' : ''}</span>` : ''}`;
      const barra = view.querySelector('#rot-barra');
      barra.style.width = `${pct}%`;
      barra.parentElement.setAttribute('aria-valuenow', pct);
      def.secoes.forEach(s => {
        const feitos = s.itens.filter(i => r.respostas[i.id]?.s).length;
        const ncs = s.itens.filter(i => r.respostas[i.id]?.s === 'nc').length;
        const el = view.querySelector(`[data-secao="${s.id}"] .rot-sec-cont`);
        if (el) el.innerHTML = `${feitos}/${s.itens.length}${ncs ? ` <span class="chip chip-alerta">${ncs} NC</span>` : ''}`;
      });
    };

    view.innerHTML = `
      <div class="cabecalho">
        <div>
          <a href="#roteiro" id="rot-voltar" class="small"><i class="bi bi-arrow-left"></i> Roteiros</a>
          <h1>${Utils.esc(def.nome)}</h1>
          <p class="mb-0 text-secondary">${Utils.esc(r.escolas?.nome ?? 'Sem escola')} · ${Utils.fmtData(r.data)}${r.concluido ? ' · <span class="chip chip-ok">Concluído</span>' : ''}</p>
        </div>
      </div>
      <p class="small text-secondary">${Utils.esc(def.quando)} <span class="text-nowrap">Fonte: ${Utils.esc(def.fonte)}.</span></p>
      ${def.rascunho ? `<div class="alert alert-warning small py-2"><i class="bi bi-exclamation-triangle"></i> ${Utils.esc(RoteiroConteudo.AVISO_RASCUNHO)}</div>` : ''}

      <div class="rot-prog" aria-live="polite">
        <div id="rot-prog-texto"></div>
        <div class="progress" role="progressbar" aria-label="Itens verificados" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="progress-bar" id="rot-barra"></div></div>
        <label class="small mt-2 d-block"><input type="checkbox" class="form-check-input" id="rot-so-pend" ${soPendentes ? 'checked' : ''}> Mostrar só os itens ainda não verificados</label>
      </div>

      <div id="rot-secoes" class="${soPendentes ? 'so-pendentes' : ''}">
        ${def.secoes.map((s, n) => `
          <details class="rot-secao" data-secao="${s.id}" ${n < 3 || s.itens.some(i => r.respostas[i.id]?.s) ? 'open' : ''}>
            <summary><span class="rot-sec-titulo">${Utils.esc(s.titulo)}</span><span class="rot-sec-cont"></span></summary>
            <ul class="rot-lista">${s.itens.map(i => itemHtml(i, r.respostas[i.id])).join('')}</ul>
          </details>`).join('')}
      </div>

      <div class="rot-rodape">
        <button class="btn btn-light" id="rot-copiar"><i class="bi bi-clipboard"></i> Copiar resumo</button>
        <button class="btn btn-light" id="rot-tarefa"><i class="bi bi-clipboard-plus"></i> Tarefa das não conformidades</button>
        <button class="btn ${r.concluido ? 'btn-light' : 'btn-primary'}" id="rot-concluir">${r.concluido ? 'Reabrir roteiro' : 'Concluir roteiro'}</button>
        <button class="btn btn-outline-danger ms-auto" id="rot-excluir" aria-label="Excluir roteiro"><i class="bi bi-trash"></i></button>
      </div>`;

    topo();

    view.querySelector('#rot-voltar').onclick = e => { e.preventDefault(); aberto = null; render(view); };
    view.querySelector('#rot-so-pend').onchange = e => {
      soPendentes = e.target.checked;
      view.querySelector('#rot-secoes').classList.toggle('so-pendentes', soPendentes);
    };

    const resp = id => (r.respostas[id] ??= {});
    const limpar = id => { const x = r.respostas[id]; if (x && !x.s && !x.o) delete r.respostas[id]; };

    const secoes = view.querySelector('#rot-secoes');
    secoes.addEventListener('click', e => {
      const li = e.target.closest('.rot-item');
      const b = e.target.closest('button');
      if (!li || !b) return;
      const id = li.dataset.id;
      const obs = li.querySelector('[data-obs]');
      if (b.dataset.acao === 'obs') { obs.hidden = !obs.hidden; if (!obs.hidden) obs.focus(); return; }
      const novo = b.dataset.s;
      const x = resp(id);
      x.s = x.s === novo ? undefined : novo;       // tocar de novo desmarca
      if (!x.s) delete x.s;
      limpar(id);
      li.classList.toggle('resp', !!r.respostas[id]?.s);
      li.classList.toggle('nc', x.s === 'nc');
      li.querySelectorAll('[data-s]').forEach(bt => { const on = bt.dataset.s === r.respostas[id]?.s; bt.classList.toggle('sel', on); bt.setAttribute('aria-pressed', on); });
      if (x.s === 'nc') { obs.hidden = false; obs.focus(); }
      else if (!obs.value.trim()) obs.hidden = true;
      topo();
      agendarGravacao(r);
    });
    secoes.addEventListener('input', e => {
      if (!e.target.matches('[data-obs]')) return;
      const id = e.target.closest('.rot-item').dataset.id;
      const v = e.target.value.trim();
      if (v) resp(id).o = v; else if (r.respostas[id]) { delete r.respostas[id].o; limpar(id); }
      agendarGravacao(r);
    });

    view.querySelector('#rot-copiar').onclick = () => Utils.copiar(resumo(r));
    view.querySelector('#rot-tarefa').onclick = () => criarTarefa(r);
    view.querySelector('#rot-concluir').onclick = async () => {
      const c = contar(r.tipo, r.respostas);
      if (!r.concluido && c.feitos < c.total && !confirm(`Ainda há ${c.total - c.feitos} item(ns) sem verificação. Concluir mesmo assim?`)) return;
      r.concluido = !r.concluido;
      try { clearTimeout(temporizador); await gravar(r); Utils.toast(r.concluido ? 'Roteiro concluído.' : 'Roteiro reaberto.'); detalhe(view, r); } catch (err) { r.concluido = !r.concluido; Utils.erro(err); }
    };
    view.querySelector('#rot-excluir').onclick = async () => {
      if (!confirm('Excluir este roteiro? Essa ação não pode ser desfeita.')) return;
      try {
        clearTimeout(temporizador);
        const { error } = await Db.client.from('roteiros_visita').delete().eq('id', r.id);
        if (error) throw error;
        try { localStorage.removeItem(chaveSujo(r.id)); } catch (_) {}
        aberto = null; Utils.toast('Roteiro excluído.'); render(view);
      } catch (err) { Utils.erro(err); }
    };
  };

  // ---------- Tela: lista ----------
  const formularioNovo = (preset = {}, aoCriar) => {
    const grupos = [...new Set(Object.values(ROT).map(d => d.grupo))];
    Modal.abrir({
      titulo: 'Novo roteiro de visita',
      rotuloSalvar: 'Começar',
      corpo: `
        <form id="f-rot" novalidate>
          <label class="form-label" for="fr-tipo">Tipo de visita</label>
          <select id="fr-tipo" name="tipo" class="form-select mb-3">
            ${grupos.map(g => `<optgroup label="${Utils.esc(g)}">${Object.entries(ROT).filter(([, d]) => d.grupo === g).map(([id, d]) =>
              `<option value="${id}" ${id === (preset.tipo ?? 'est_execucao') ? 'selected' : ''}>${Utils.esc(d.nome)}</option>`).join('')}</optgroup>`).join('')}
          </select>
          <p class="small text-secondary mb-3" id="fr-quando"></p>
          <label class="form-label" for="fr-escola">Escola</label>
          <select id="fr-escola" name="escola_id" class="form-select mb-3">${App.opcoesEscolas(preset.escola_id, 'Nenhuma')}</select>
          <label class="form-label" for="fr-data">Data da visita</label>
          <input id="fr-data" name="data" type="date" class="form-control" value="${preset.data ?? Utils.hojeISO()}">
        </form>`,
      aoSalvar: async root => {
        const f = root.querySelector('#f-rot');
        const nova = await criar({ tipo: f.tipo.value, escola_id: f.escola_id.value, agendamento_id: preset.agendamento_id, data: f.data.value });
        aberto = nova;
        aoCriar(nova);
      }
    });
    const el = document.getElementById('modal');
    const f = el.querySelector('#f-rot');
    const mostrar = () => { el.querySelector('#fr-quando').textContent = ROT[f.tipo.value].quando; };
    f.tipo.onchange = mostrar;
    mostrar();
  };

  const lista = async view => {
    const dados = (await listar()).filter(r => ROT[r.tipo]);   // ignora tipos que não existem mais
    view.innerHTML = `
      <div class="cabecalho">
        <h1>Roteiro de visita</h1>
        <button class="btn btn-primary" id="rot-novo"><i class="bi bi-plus-lg"></i> Novo roteiro</button>
      </div>
      <p class="text-secondary">Checklist do que conferir antes, durante e depois da visita, baseado nos Cadernos Formativos da GENPRO. Marque cada item na escola e, no fim, gere o resumo ou uma tarefa com as pendências.</p>
      ${dados.length ? `<ul class="lista">${dados.map(r => {
        const c = contar(r.tipo, r.respostas);
        return `<li class="item" data-id="${r.id}">
          <div class="data-bloco" aria-label="${Utils.fmtData(r.data)}"><strong>${r.data.slice(8, 10)}</strong><span>${Utils.MESES_CURTOS[Number(r.data.slice(5, 7)) - 1]}</span></div>
          <div class="item-corpo" data-acao="abrir" role="button" tabindex="0">
            <div class="item-titulo">${Utils.esc(tituloDe(r))}</div>
            <div class="item-meta">
              <span>${c.feitos}/${c.total} itens</span>
              ${c.nc ? `<span class="chip chip-alerta">${c.nc} não conforme${c.nc > 1 ? 's' : ''}</span>` : ''}
              ${r.concluido ? '<span class="chip chip-ok">Concluído</span>' : '<span class="chip chip-tipo">Em andamento</span>'}
            </div>
          </div></li>`;
      }).join('')}</ul>` : Utils.vazio('Nenhum roteiro ainda.', 'Use “Novo roteiro” ou o botão de checklist em uma visita da Agenda.')}`;

    const abrir = id => { aberto = aplicarSujo(dados.find(r => r.id === id)); render(view); };
    view.querySelector('#rot-novo').onclick = () => formularioNovo({}, () => render(view));
    view.querySelectorAll('.item').forEach(li => {
      const corpo = li.querySelector('[data-acao="abrir"]');
      corpo.onclick = () => abrir(li.dataset.id);
      corpo.onkeydown = e => { if (e.key === 'Enter') abrir(li.dataset.id); };
    });
  };

  const render = async view => {
    if (aberto) detalhe(view, aberto); else await lista(view);
  };

  // Roteiro certo para a VT do Circuito (null se a visita não for VT ou a VT não tiver roteiro)
  const tipoDaVisita = async ag => {
    if (!ag.vt_id) return null;
    const { data, error } = await Db.client.from('cronograma_vts').select('tematica, cronograma_etapas(nome)').eq('id', ag.vt_id).maybeSingle();
    if (error || !data) return null;
    return RoteiroConteudo.tipoDaVt(data.cronograma_etapas?.nome, data.tematica);
  };

  // Chamado pelo botão de checklist de uma visita da Agenda
  const daVisita = async ag => {
    const ir = () => { location.hash === '#roteiro' ? App.recarregar() : (location.hash = '#roteiro'); };
    try {
      const { data, error } = await Db.client.from('roteiros_visita').select(SELECAO).eq('agendamento_id', ag.id).order('created_at').limit(1);
      if (error) throw traduzir(error);
      if (data[0]) { aberto = aplicarSujo(data[0]); ir(); return; }
      const tipo = await tipoDaVisita(ag);
      if (tipo) {   // VT do Circuito: já abre o roteiro daquela VT, sem perguntar
        aberto = await criar({ tipo, escola_id: ag.escola_id, agendamento_id: ag.id, data: ag.data });
        ir(); return;
      }
      formularioNovo({ escola_id: ag.escola_id, data: ag.data, agendamento_id: ag.id }, ir);
    } catch (e) { Utils.erro(e); }
  };

  // Guia somente leitura do que fazer em uma VT (usado na tela do Circuito)
  const guiaDaVt = (etapaNome, tematica) => {
    const tipo = RoteiroConteudo.tipoDaVt(etapaNome, tematica);
    const def = ROT[tipo];
    if (!def) { Utils.toast('Ainda não há roteiro para esta VT.', 'erro'); return; }
    Modal.abrir({
      titulo: `${etapaNome} · ${tematica}`,
      corpo: `
        <p class="small text-secondary">${Utils.esc(def.quando)} Fonte: ${Utils.esc(def.fonte)}.</p>
        ${def.rascunho ? `<div class="alert alert-warning small py-2">${Utils.esc(RoteiroConteudo.AVISO_RASCUNHO)}</div>` : ''}
        ${def.secoes.map(s => `<h3 class="h6 mt-3">${Utils.esc(s.titulo)}</h3><ul class="small ps-3">${s.itens.map(i => `<li class="mb-1">${Utils.esc(i.texto)}</li>`).join('')}</ul>`).join('')}
        <p class="small text-secondary mb-0">Para marcar os itens durante a visita, use o botão de checklist na visita da Agenda.</p>`,
      rodape: '<button type="button" class="btn btn-primary" data-bs-dismiss="modal">Fechar</button>'
    });
  };

  // Liga o botão de checklist nos itens da Agenda
  const ligarVisitas = (container, itens) => {
    container.querySelectorAll('.item-agenda').forEach(li => {
      const a = itens.find(x => x.id === li.dataset.id);
      const btn = li.querySelector('[data-acao="roteiro"]');
      if (!a || !btn) return;
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        btn.disabled = true;
        try { await daVisita(a); } finally { btn.disabled = false; }
      });
    });
  };

  // Ao sair da tela, a próxima entrada mostra a lista
  window.addEventListener('hashchange', () => { if (location.hash !== '#roteiro') aberto = null; });

  return { render, daVisita, ligarVisitas, guiaDaVt };
})();
