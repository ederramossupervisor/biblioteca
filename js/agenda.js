const Agenda = (() => {
  let aba = 'proximas';
  let lista = [];
  const selecionados = new Set();
  const TIPOS = ['Circuito de Gestão', 'Reunião', 'Formação', 'Outro'];
  // Agendamentos antigos (sem a coluna preenchida) contam como "precisa de veículo"
  const precisaVeiculo = a => a.precisa_veiculo !== false;

  const carregar = async () => {
    const hoje = Utils.hojeISO();
    let q = Db.client.from('agendamentos').select('*, escolas(nome)');
    q = aba === 'proximas'
      ? q.gte('data', hoje).order('data', { ascending: true }).order('hora_inicio', { ascending: true })
      : q.lt('data', hoje).order('data', { ascending: false }).order('hora_inicio', { ascending: false }).limit(60);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  };

  // temNota: true/false mostra se a visita já tem nota; undefined não mostra nada. compacto: sem controles de veículo
  const itemHtml = (a, { selecionavel = false, marcado = false, temNota, compacto = false } = {}) => {
    const d = Utils.paraData(a.data);
    const veic = precisaVeiculo(a);
    return `
      <li class="item item-agenda ${a.cancelado ? 'item-cancelado' : ''}" data-id="${a.id}">
        ${selecionavel && !compacto && !a.cancelado && veic ? `<input class="form-check-input item-check" type="checkbox" ${marcado ? 'checked' : ''} aria-label="Incluir no e-mail de veículo">` : ''}
        <div class="data-bloco" aria-label="${Utils.fmtData(a.data)}">
          <strong>${String(d.getDate()).padStart(2, '0')}</strong>
          <span>${Utils.MESES_CURTOS[d.getMonth()]}</span>
        </div>
        <div class="item-corpo" data-acao="editar" role="button" tabindex="0">
          <div class="item-titulo">${Utils.esc(Utils.escolaCurta(a.escolas?.nome))}</div>
          <div class="item-meta">
            <span><i class="bi bi-clock"></i> ${Utils.fmtHora(a.hora_inicio)} às ${Utils.fmtHora(a.hora_fim)}</span>
            <span>${Utils.esc(a.finalidade)}</span>
            <span class="chip">${Utils.esc(a.tipo)}</span>
            ${a.data === Utils.hojeISO() ? '<span class="chip chip-destaque">Hoje</span>' : ''}
            ${a.cancelado ? '<span class="chip chip-cancelado"><i class="bi bi-x-circle"></i> Cancelado</span>' : ''}
            ${temNota === true && !a.cancelado ? '<span class="chip chip-ok"><i class="bi bi-journal-check"></i> Com nota</span>' : ''}
            ${temNota === false && !a.cancelado ? '<span class="chip chip-alerta"><i class="bi bi-journal-x"></i> Sem nota</span>' : ''}
            ${!compacto && !veic && !a.cancelado ? '<span class="chip"><i class="bi bi-car-front"></i> Sem veículo</span>' : ''}
            ${!compacto && veic && a.veiculo_solicitado && !a.cancelado ? '<span class="chip chip-ok"><i class="bi bi-check2"></i> Veículo solicitado</span>' : ''}
          </div>
        </div>
        <button type="button" class="btn-nota ${temNota ? 'tem-nota' : ''}" data-acao="nota" title="Nota desta visita" aria-label="Nota desta visita"><i class="bi ${temNota ? 'bi-journal-check' : 'bi-journal-text'}"></i></button>
        ${a.cancelado ? '' : '<button type="button" class="btn-nota" data-acao="roteiro" title="Roteiro/checklist desta visita" aria-label="Roteiro desta visita"><i class="bi bi-list-check"></i></button>'}
        ${a.cancelado ? '' : '<button type="button" class="btn-nota" data-acao="tarefa" title="Criar tarefa desta visita" aria-label="Criar tarefa desta visita"><i class="bi bi-clipboard-plus"></i></button>'}
        ${compacto || a.cancelado || !veic ? '' : `<button type="button" class="btn-veiculo ${a.veiculo_solicitado ? 'ok' : 'pendente'}" data-acao="veiculo"
          title="${a.veiculo_solicitado ? 'Veículo solicitado (clique para desmarcar)' : 'Veículo ainda não solicitado (clique para marcar como solicitado)'}"
          aria-label="${a.veiculo_solicitado ? 'Veículo solicitado' : 'Veículo não solicitado'}" aria-pressed="${!!a.veiculo_solicitado}">
          <i class="bi bi-car-front-fill"></i>
        </button>`}
      </li>`;
  };

  // Liga o botão de carro (marca/desmarca veículo solicitado) nos itens de um container
  const ligarVeiculo = (container, itens, aoMudar) => {
    container.querySelectorAll('.item-agenda').forEach(li => {
      const a = itens.find(x => x.id === li.dataset.id);
      const btn = li.querySelector('[data-acao="veiculo"]');
      if (!a || !btn) return;
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        btn.disabled = true;
        try {
          const { error } = await Db.client.from('agendamentos')
            .update({ veiculo_solicitado: !a.veiculo_solicitado }).eq('id', a.id);
          if (error) throw error;
          Utils.toast(a.veiculo_solicitado ? 'Veículo desmarcado.' : 'Veículo marcado como solicitado.');
          aoMudar();
        } catch (err) { Utils.erro(err); btn.disabled = false; }
      });
    });
  };

  // Quais visitas já têm nota (no banco ou guardada no aparelho aguardando envio).
  // Devolve null quando não foi possível consultar, para não afirmar o que não se sabe.
  const comNota = async ids => {
    const conjunto = new Set();
    if (ids.length) {
      const { data, error } = await Db.client.from('notas').select('agendamento_id').in('agendamento_id', ids);
      if (error) return null;
      data.forEach(n => conjunto.add(n.agendamento_id));
    }
    (await FilaNotas.listar().catch(() => [])).forEach(p => { if (p.dados?.agendamento_id) conjunto.add(p.dados.agendamento_id); });
    return conjunto;
  };

  // Liga o botão de tarefa: abre o formulário com escola e prazo sugeridos e o que foi anotado na visita
  const ligarTarefas = (container, itens, aoMudar = () => {}) => {
    container.querySelectorAll('.item-agenda').forEach(li => {
      const a = itens.find(x => x.id === li.dataset.id);
      const btn = li.querySelector('[data-acao="tarefa"]');
      if (!a || !btn) return;
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        btn.disabled = true;
        try {
          const { data } = await Db.client.from('notas').select('id, conteudo').eq('agendamento_id', a.id).order('created_at').limit(1);
          const conteudo = (data?.[0]?.conteudo ?? '').trim();
          Tarefas.nova({
            titulo: `Providências - ${Utils.escolaCurta(a.escolas?.nome)} - ${Utils.fmtData(a.data).slice(0, 5)}`,
            descricao: [
              conteudo ? `${conteudo.slice(0, 600)}${conteudo.length > 600 ? '…' : ''}` : '',
              `Origem: visita de ${Utils.fmtData(a.data)}${a.finalidade ? ` (${a.finalidade})` : ''}`
            ].filter(Boolean).join('\n\n'),
            escola_id: a.escola_id,
            prazo: Tarefas.prazoSugerido(a.data),
            // a tarefa fica ligada à visita e, se já existir, à nota dela
            agendamento_id: a.id,
            nota_id: data?.[0]?.id ?? null
          }, aoMudar);
        } catch (err) { Utils.erro(err); } finally { btn.disabled = false; }
      });
    });
  };

  // Liga o botão de nota (abre ou cria a nota da visita)
  const ligarNotas = (container, itens, aoMudar = () => {}) => {
    container.querySelectorAll('.item-agenda').forEach(li => {
      const a = itens.find(x => x.id === li.dataset.id);
      const btn = li.querySelector('[data-acao="nota"]');
      if (!a || !btn) return;
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        btn.disabled = true;
        try { await Notas.daVisita(a, aoMudar); } catch (err) { Utils.erro(err); } finally { btn.disabled = false; }
      });
    });
  };

  const formulario = (a, aoMudar) => {
    const novo = !a;
    const el = Modal.abrir({
      titulo: novo ? 'Novo agendamento' : 'Editar agendamento',
      corpo: `
        <form id="f-ag" novalidate>
          <label class="form-label" for="fa-escola">Escola</label>
          <select id="fa-escola" name="escola_id" class="form-select mb-3" required>${App.opcoesEscolas(a?.escola_id, 'Selecione a escola', true)}</select>
          <div class="row g-3 mb-3">
            <div class="col-12 col-sm-4">
              <label class="form-label" for="fa-data">Data</label>
              <input id="fa-data" name="data" type="date" class="form-control" required value="${a?.data ?? ''}">
            </div>
            <div class="col-6 col-sm-4">
              <label class="form-label" for="fa-ini">Início</label>
              <input id="fa-ini" name="hora_inicio" type="time" class="form-control" required value="${Utils.horaInput(a?.hora_inicio)}">
            </div>
            <div class="col-6 col-sm-4">
              <label class="form-label" for="fa-fim">Fim</label>
              <input id="fa-fim" name="hora_fim" type="time" class="form-control" required value="${Utils.horaInput(a?.hora_fim)}">
            </div>
          </div>
          <label class="form-label" for="fa-vt">VT do Circuito</label>
          <select id="fa-vt" name="vt_id" class="form-select mb-3"><option value="${a?.vt_id ?? ''}">${a?.vt_id ? 'Carregando…' : 'Não é VT do Circuito'}</option></select>
          <label class="form-label" for="fa-fin">Finalidade</label>
          <input id="fa-fin" name="finalidade" class="form-control mb-3" placeholder="Ex.: Execução III" required value="${Utils.esc(a?.finalidade)}">
          <label class="form-label" for="fa-tipo">Tipo</label>
          <input id="fa-tipo" name="tipo" class="form-control mb-3" list="tipos-ag" value="${Utils.esc(a?.tipo ?? 'Circuito de Gestão')}">
          <datalist id="tipos-ag">${TIPOS.map(t => `<option value="${t}">`).join('')}</datalist>
          <label class="form-label" for="fa-obs">Observações</label>
          <textarea id="fa-obs" name="observacoes" class="form-control" rows="2">${Utils.esc(a?.observacoes)}</textarea>
          <div class="form-check mt-3">
            <input id="fa-precisa" name="precisa_veiculo" type="checkbox" class="form-check-input" ${!a || precisaVeiculo(a) ? 'checked' : ''}>
            <label class="form-check-label" for="fa-precisa">Precisa de veículo</label>
          </div>
          <div class="form-check mt-2 ms-4" id="fa-veic-grupo">
            <input id="fa-veic" name="veiculo_solicitado" type="checkbox" class="form-check-input" ${a?.veiculo_solicitado ? 'checked' : ''}>
            <label class="form-check-label" for="fa-veic">Veículo já solicitado</label>
          </div>
          <div class="form-check mt-2">
            <input id="fa-canc" name="cancelado" type="checkbox" class="form-check-input" ${a?.cancelado ? 'checked' : ''}>
            <label class="form-check-label" for="fa-canc">Agendamento cancelado <span class="text-muted">(fica na lista, mas não entra em avisos nem no e-mail de veículo)</span></label>
          </div>
        </form>`,
      aoSalvar: async root => {
        const f = root.querySelector('#f-ag');
        const obrigatorios = ['escola_id', 'data', 'hora_inicio', 'hora_fim', 'finalidade'];
        const falta = obrigatorios.find(n => !f[n].value.trim());
        if (falta) { f[falta].focus(); Utils.toast('Preencha escola, data, horário e finalidade.', 'erro'); return false; }
        if (f.hora_fim.value <= f.hora_inicio.value) { f.hora_fim.focus(); Utils.toast('O horário final deve ser depois do inicial.', 'erro'); return false; }
        const dados = {
          escola_id: f.escola_id.value,
          vt_id: f.vt_id.value || null,
          data: f.data.value,
          hora_inicio: f.hora_inicio.value,
          hora_fim: f.hora_fim.value,
          finalidade: f.finalidade.value.trim(),
          tipo: f.tipo.value.trim() || 'Circuito de Gestão',
          observacoes: f.observacoes.value.trim() || null,
          precisa_veiculo: f.precisa_veiculo.checked,
          veiculo_solicitado: f.precisa_veiculo.checked && f.veiculo_solicitado.checked,
          cancelado: f.cancelado.checked
        };
        const q = novo ? Db.client.from('agendamentos').insert(dados) : Db.client.from('agendamentos').update(dados).eq('id', a.id);
        const { error } = await q;
        if (error) throw error;
        Utils.toast(novo ? 'Agendamento criado.' : 'Agendamento atualizado.');
        aoMudar();
      },
      aoExcluir: novo ? null : async () => {
        const { error } = await Db.client.from('agendamentos').delete().eq('id', a.id);
        if (error) throw error;
        Utils.toast('Agendamento excluído.');
        aoMudar();
      }
    });
    const chkPrecisa = el.querySelector('#fa-precisa');
    const grupoVeic = el.querySelector('#fa-veic-grupo');
    const atualizarVeic = () => { grupoVeic.hidden = !chkPrecisa.checked; };
    chkPrecisa.addEventListener('change', atualizarVeic);
    atualizarVeic();
    Circuito.ligarSelect(el.querySelector('#f-ag'), a?.vt_id);
    setTimeout(() => el.querySelector('#fa-escola')?.focus(), 300);
  };

  const render = async view => {
    lista = await carregar();
    const proximas = aba === 'proximas';
    const idsAtuais = new Set(lista.map(a => a.id));
    [...selecionados].forEach(id => { if (!idsAtuais.has(id)) selecionados.delete(id); });

    // Visitas que já aconteceram (ou acontecem hoje) mostram se têm nota
    const hoje = Utils.hojeISO();
    const notasSet = await comNota(lista.filter(a => a.data <= hoje && !a.cancelado).map(a => a.id)).catch(() => null);
    const temNota = a => (notasSet && a.data <= hoje && !a.cancelado ? notasSet.has(a.id) : undefined);

    view.innerHTML = `
      <div class="cabecalho">
        <h1>Agenda</h1>
        <button class="btn btn-primary" id="novo-ag"><i class="bi bi-plus-lg"></i> Novo agendamento</button>
      </div>
      <div class="abas" role="tablist">
        <button role="tab" class="${proximas ? 'ativa' : ''}" data-aba="proximas" aria-selected="${proximas}">Próximas</button>
        <button role="tab" class="${!proximas ? 'ativa' : ''}" data-aba="anteriores" aria-selected="${!proximas}">Anteriores</button>
      </div>
      ${proximas && lista.length ? `
        <div class="barra-email">
          <button class="btn btn-sm btn-light" id="sel-pendentes">Selecionar sem veículo solicitado</button>
          <button class="btn btn-sm btn-primary" id="gerar-email" ${selecionados.size ? '' : 'disabled'}>
            <i class="bi bi-envelope"></i> Gerar e-mail de veículo <span id="qtd-sel">(${selecionados.size})</span>
          </button>
        </div>` : ''}
      ${lista.length
        ? `<ul class="lista">${lista.map(a => itemHtml(a, { selecionavel: proximas, marcado: selecionados.has(a.id), temNota: temNota(a) })).join('')}</ul>`
        : Utils.vazio(proximas ? 'Nenhuma visita agendada.' : 'Sem registros anteriores.', proximas ? 'Use “Novo agendamento” para marcar uma visita.' : '')}`;

    const recarregar = () => render(view);
    const atualizarBarra = () => {
      const b = view.querySelector('#gerar-email');
      if (!b) return;
      b.disabled = !selecionados.size;
      view.querySelector('#qtd-sel').textContent = `(${selecionados.size})`;
    };

    view.querySelector('#novo-ag').onclick = () => formulario(null, recarregar);
    view.querySelectorAll('.abas button').forEach(b => {
      b.onclick = () => { aba = b.dataset.aba; selecionados.clear(); recarregar(); };
    });

    ligarVeiculo(view, lista, recarregar);
    ligarNotas(view, lista, recarregar);
    ligarTarefas(view, lista);
    Roteiro.ligarVisitas(view, lista);

    view.querySelectorAll('.item').forEach(li => {
      const a = lista.find(x => x.id === li.dataset.id);
      const chk = li.querySelector('.item-check');
      if (chk) chk.addEventListener('change', () => {
        chk.checked ? selecionados.add(a.id) : selecionados.delete(a.id);
        atualizarBarra();
      });
      const corpo = li.querySelector('[data-acao="editar"]');
      const abrirEdicao = () => formulario(a, recarregar);
      corpo.addEventListener('click', abrirEdicao);
      corpo.addEventListener('keydown', e => { if (e.key === 'Enter') abrirEdicao(); });
    });

    const btnSel = view.querySelector('#sel-pendentes');
    if (btnSel) btnSel.onclick = () => {
      selecionados.clear();
      lista.filter(a => precisaVeiculo(a) && !a.veiculo_solicitado && !a.cancelado).forEach(a => selecionados.add(a.id));
      view.querySelectorAll('.item').forEach(li => {
        const chk = li.querySelector('.item-check');
        if (chk) chk.checked = selecionados.has(li.dataset.id);
      });
      atualizarBarra();
    };

    const btnEmail = view.querySelector('#gerar-email');
    if (btnEmail) btnEmail.onclick = () => {
      const ags = lista.filter(a => selecionados.has(a.id));
      if (!ags.length) return;
      Email.abrir(ags, async ids => {
        const { error } = await Db.client.from('agendamentos').update({ veiculo_solicitado: true }).in('id', ids);
        if (error) throw error;
        selecionados.clear();
        recarregar();
      });
    };
  };

  // Abre uma visita pelo identificador (usado pelo link das tarefas)
  const abrirPorId = async (id, aoMudar = () => {}) => {
    const { data, error } = await Db.client.from('agendamentos').select('*, escolas(nome)').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) { Utils.toast('Essa visita não existe mais.', 'erro'); return; }
    formulario(data, aoMudar);
  };

  return { render, itemHtml, ligarVeiculo, ligarNotas, ligarTarefas, comNota, precisaVeiculo, abrirPorId };
})();
