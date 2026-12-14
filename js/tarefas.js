const Tarefas = (() => {
  let filtroEscola = '';
  let cache = [];
  const ROTULO_PRIORIDADE = { alta: 'Alta', normal: 'Normal', baixa: 'Baixa' };
  const PRAZO_SUGERIDO_DIAS = 7;

  const somarDias = (iso, n) => {
    const d = Utils.paraData(iso);
    d.setDate(d.getDate() + n);
    return Utils.paraISO(d);
  };
  // Prazo sugerido: 7 dias depois de hoje (ou depois da data de referência, se ela ainda não passou)
  const prazoSugerido = referencia => {
    const hoje = Utils.hojeISO();
    return somarDias(referencia && referencia > hoje ? referencia : hoje, PRAZO_SUGERIDO_DIAS);
  };

  const carregar = async () => {
    const { data, error } = await Db.client
      .from('tarefas')
      .select('*, escolas(nome), agendamentos(data)')
      .order('prazo', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  };

  const itemHtml = t => {
    const feita = t.status === 'concluida';
    const atrasada = !feita && t.prazo && t.prazo < Utils.hojeISO();
    return `
      <li class="item ${feita ? 'item-feita' : ''}" data-id="${t.id}">
        <input class="form-check-input item-check" type="checkbox" ${feita ? 'checked' : ''} aria-label="Marcar como concluída">
        <div class="item-corpo" data-acao="editar" role="button" tabindex="0">
          <div class="item-titulo">${Utils.esc(t.titulo)}</div>
          <div class="item-meta">
            ${t.escolas ? `<span>${Utils.esc(Utils.escolaCurta(t.escolas.nome))}</span>` : ''}
            ${t.prazo ? `<span class="${atrasada ? 'texto-alerta' : ''}"><i class="bi bi-calendar3"></i> ${atrasada ? 'Venceu em ' : ''}${Utils.fmtData(t.prazo)}</span>` : ''}
            ${t.prioridade === 'alta' && !feita ? '<span class="chip chip-alerta">Prioridade alta</span>' : ''}
          </div>
        </div>
        ${t.nota_id || t.agendamento_id ? `<div class="acoes-origem">
          ${t.nota_id ? '<button type="button" class="btn-origem" data-origem="nota" title="Abrir a nota de onde saiu esta tarefa" aria-label="Abrir a nota de origem"><i class="bi bi-journal-text"></i> Nota</button>' : ''}
          ${t.agendamento_id ? `<button type="button" class="btn-origem" data-origem="visita" title="Abrir a visita de onde saiu esta tarefa" aria-label="Abrir a visita de origem"><i class="bi bi-calendar-event"></i> Visita${t.agendamentos?.data ? ` ${Utils.fmtData(t.agendamentos.data).slice(0, 5)}` : ''}</button>` : ''}
        </div>` : ''}
      </li>`;
  };

  const alternar = async (id, feita) => {
    const { error } = await Db.client.from('tarefas').update({
      status: feita ? 'concluida' : 'pendente',
      concluida_em: feita ? new Date().toISOString() : null
    }).eq('id', id);
    if (error) throw error;
  };

  // Liga checkbox e clique de edição em uma lista de tarefas
  const ligar = (container, lista, aoMudar) => {
    container.querySelectorAll('.item').forEach(li => {
      const t = lista.find(x => x.id === li.dataset.id);
      if (!t) return;
      // Abre a nota ou a visita de onde a tarefa saiu
      [['nota', id => Notas.abrirPorId(id, aoMudar), t.nota_id], ['visita', id => Agenda.abrirPorId(id, aoMudar), t.agendamento_id]].forEach(([tipo, abrir, id]) => {
        const b = li.querySelector(`[data-origem="${tipo}"]`);
        if (!b) return;
        b.addEventListener('click', async e => {
          e.stopPropagation();
          b.disabled = true;
          try { await abrir(id); } catch (err) { Utils.erro(err); } finally { b.disabled = false; }
        });
      });
      li.querySelector('.item-check').addEventListener('change', async e => {
        try { await alternar(t.id, e.target.checked); aoMudar(); } catch (err) { Utils.erro(err); e.target.checked = !e.target.checked; }
      });
      const corpo = li.querySelector('[data-acao="editar"]');
      const abrirEdicao = () => formulario(t, aoMudar);
      corpo.addEventListener('click', abrirEdicao);
      corpo.addEventListener('keydown', e => { if (e.key === 'Enter') abrirEdicao(); });
    });
  };

  // preset: dados iniciais de uma tarefa nova (por exemplo, vinda de uma nota ou visita)
  const formulario = (t, aoMudar, preset = {}) => {
    const novo = !t;
    const base = t ?? preset;
    const el = Modal.abrir({
      titulo: novo ? 'Nova tarefa' : 'Editar tarefa',
      corpo: `
        <form id="f-tarefa" novalidate>
          <label class="form-label" for="ft-titulo">Tarefa</label>
          <input id="ft-titulo" name="titulo" class="form-control mb-3" required value="${Utils.esc(base.titulo)}">
          <label class="form-label" for="ft-desc">Detalhes</label>
          <textarea id="ft-desc" name="descricao" class="form-control mb-3" rows="3">${Utils.esc(base.descricao)}</textarea>
          <div class="row g-3">
            <div class="col-12 col-sm-6">
              <label class="form-label" for="ft-escola">Escola</label>
              <select id="ft-escola" name="escola_id" class="form-select">${App.opcoesEscolas(base.escola_id, 'Nenhuma')}</select>
            </div>
            <div class="col-6 col-sm-3">
              <label class="form-label" for="ft-prazo">Prazo</label>
              <input id="ft-prazo" name="prazo" type="date" class="form-control" value="${base.prazo ?? ''}">
            </div>
            <div class="col-6 col-sm-3">
              <label class="form-label" for="ft-prio">Prioridade</label>
              <select id="ft-prio" name="prioridade" class="form-select">
                ${Object.entries(ROTULO_PRIORIDADE).map(([v, r]) => `<option value="${v}" ${(base.prioridade ?? 'normal') === v ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </div>
          </div>
        </form>`,
      aoSalvar: async root => {
        const form = root.querySelector('#f-tarefa');
        if (!form.titulo.value.trim()) { form.titulo.focus(); Utils.toast('Informe a tarefa.', 'erro'); return false; }
        const dados = {
          titulo: form.titulo.value.trim(),
          descricao: form.descricao.value.trim() || null,
          escola_id: form.escola_id.value || null,
          prazo: form.prazo.value || null,
          prioridade: form.prioridade.value
        };
        // Tarefa nova vinda de uma nota ou visita guarda de onde saiu
        if (novo) { dados.nota_id = base.nota_id ?? null; dados.agendamento_id = base.agendamento_id ?? null; }
        const q = novo ? Db.client.from('tarefas').insert(dados) : Db.client.from('tarefas').update(dados).eq('id', t.id);
        const { error } = await q;
        if (error) throw error;
        Utils.toast(novo ? 'Tarefa criada.' : 'Tarefa atualizada.');
        aoMudar();
      },
      aoExcluir: novo ? null : async () => {
        const { error } = await Db.client.from('tarefas').delete().eq('id', t.id);
        if (error) throw error;
        Utils.toast('Tarefa excluída.');
        aoMudar();
      }
    });
    setTimeout(() => el.querySelector('#ft-titulo')?.focus(), 300);
  };

  const render = async view => {
    cache = await carregar();
    const lista = filtroEscola ? cache.filter(t => t.escola_id === filtroEscola) : cache;
    const pendentes = lista.filter(t => t.status === 'pendente');
    const feitas = lista.filter(t => t.status === 'concluida')
      .sort((a, b) => (b.concluida_em ?? '').localeCompare(a.concluida_em ?? ''));

    view.innerHTML = `
      <div class="cabecalho">
        <h1>Tarefas</h1>
        <button class="btn btn-primary" id="nova-tarefa"><i class="bi bi-plus-lg"></i> Nova tarefa</button>
      </div>
      <div class="filtros">
        <select id="filtro-escola" class="form-select form-select-sm" aria-label="Filtrar por escola">
          ${App.opcoesEscolas(filtroEscola, 'Todas as escolas')}
        </select>
      </div>
      <h2 class="secao">A fazer <span class="contagem">${pendentes.length}</span></h2>
      ${pendentes.length ? `<ul class="lista" id="lista-pendentes">${pendentes.map(itemHtml).join('')}</ul>` : Utils.vazio('Nenhuma tarefa pendente.', 'Use “Nova tarefa” para registrar o que precisa fazer.')}
      <details class="mt-4" ${feitas.length && !pendentes.length ? 'open' : ''}>
        <summary class="secao">Concluídas <span class="contagem">${feitas.length}</span></summary>
        ${feitas.length ? `<ul class="lista" id="lista-feitas">${feitas.map(itemHtml).join('')}</ul>` : '<p class="text-secondary">Ainda não há tarefas concluídas.</p>'}
      </details>`;

    const recarregar = () => render(view);
    view.querySelector('#nova-tarefa').onclick = () => formulario(null, recarregar);
    view.querySelector('#filtro-escola').onchange = e => { filtroEscola = e.target.value; recarregar(); };
    ligar(view, lista, recarregar);
  };

  // Abre o formulário de tarefa já preenchido (a partir de uma nota ou visita)
  const nova = (preset, aoMudar = () => {}) => formulario(null, aoMudar, preset);

  // Painel de tarefa dentro de outra janela (a janela é uma só: não dá para abrir o formulário por cima)
  const painelRapido = (box, preset, aoCriar = () => {}) => {
    box.hidden = false;
    box.innerHTML = `
      <div class="painel-tarefa">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <strong>Nova tarefa</strong>
          <button type="button" class="btn btn-sm btn-link btn-discreto" data-pt="fechar" aria-label="Fechar painel da tarefa"><i class="bi bi-x-lg"></i></button>
        </div>
        ${preset.aviso ? `<p class="small text-secondary mb-2">${Utils.esc(preset.aviso)}</p>` : ''}
        <label class="form-label small mb-1" for="pt-titulo">Tarefa</label>
        <input id="pt-titulo" class="form-control form-control-sm mb-2" value="${Utils.esc(preset.titulo)}">
        <label class="form-label small mb-1" for="pt-desc">Detalhes</label>
        <textarea id="pt-desc" class="form-control form-control-sm mb-2" rows="3">${Utils.esc(preset.descricao)}</textarea>
        <div class="row g-2 mb-3">
          <div class="col-12 col-sm-6">
            <label class="form-label small mb-1" for="pt-escola">Escola</label>
            <select id="pt-escola" class="form-select form-select-sm">${App.opcoesEscolas(preset.escola_id, 'Nenhuma')}</select>
          </div>
          <div class="col-7 col-sm-3">
            <label class="form-label small mb-1" for="pt-prazo">Prazo</label>
            <input id="pt-prazo" type="date" class="form-control form-control-sm" value="${preset.prazo ?? ''}">
          </div>
          <div class="col-5 col-sm-3">
            <label class="form-label small mb-1" for="pt-prio">Prioridade</label>
            <select id="pt-prio" class="form-select form-select-sm">
              ${Object.entries(ROTULO_PRIORIDADE).map(([v, r]) => `<option value="${v}" ${v === 'normal' ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-primary" data-pt="criar">Criar tarefa</button>
      </div>`;

    const fechar = () => { box.hidden = true; box.innerHTML = ''; };
    box.querySelector('[data-pt="fechar"]').onclick = fechar;
    const criar = box.querySelector('[data-pt="criar"]');
    criar.onclick = async () => {
      const titulo = box.querySelector('#pt-titulo').value.trim();
      if (!titulo) { box.querySelector('#pt-titulo').focus(); Utils.toast('Informe a tarefa.', 'erro'); return; }
      criar.disabled = true;
      try {
        const { error } = await Db.client.from('tarefas').insert({
          titulo,
          descricao: box.querySelector('#pt-desc').value.trim() || null,
          escola_id: box.querySelector('#pt-escola').value || null,
          prazo: box.querySelector('#pt-prazo').value || null,
          prioridade: box.querySelector('#pt-prio').value,
          nota_id: preset.nota_id ?? null,
          agendamento_id: preset.agendamento_id ?? null
        });
        if (error) throw error;
        Utils.toast('Tarefa criada.');
        fechar();
        aoCriar();
      } catch (e) { Utils.erro(e); criar.disabled = false; }
    };
    box.querySelector('#pt-titulo').focus();
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  return { render, itemHtml, ligar, nova, painelRapido, prazoSugerido };
})();
