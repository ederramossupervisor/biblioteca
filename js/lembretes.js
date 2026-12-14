const Lembretes = (() => {
  const pad = n => String(n).padStart(2, '0');
  const quando = iso => {
    const d = new Date(iso);
    return `${Utils.fmtData(Utils.paraISO(d))} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const itemHtml = l => {
    const d = new Date(l.data_hora);
    const passou = !l.enviado_em && d < new Date();
    return `
      <li class="item" data-id="${l.id}">
        <div class="data-bloco" aria-hidden="true"><strong>${pad(d.getHours())}</strong><span>${pad(d.getMinutes())}</span></div>
        <div class="item-corpo" data-acao="editar" role="button" tabindex="0">
          <div class="item-titulo">${Utils.esc(l.titulo)}</div>
          <div class="item-meta">
            <span><i class="bi bi-bell"></i> ${quando(l.data_hora)}</span>
            ${l.descricao ? `<span>${Utils.esc(l.descricao)}</span>` : ''}
            ${l.enviado_em ? '<span class="chip chip-ok"><i class="bi bi-check2"></i> Enviado</span>' : ''}
            ${passou ? '<span class="chip chip-alerta">Aguardando envio</span>' : ''}
          </div>
        </div>
      </li>`;
  };

  const formulario = (l, aoMudar) => {
    const novo = !l;
    const d = l ? new Date(l.data_hora) : null;
    const proxima = new Date(Date.now() + 3600000);
    const el = Modal.abrir({
      titulo: novo ? 'Novo lembrete' : 'Editar lembrete',
      corpo: `
        <form id="f-lem" novalidate>
          <label class="form-label" for="fl2-titulo">Lembrete</label>
          <input id="fl2-titulo" name="titulo" class="form-control mb-3" required value="${Utils.esc(l?.titulo)}">
          <div class="row g-3 mb-3">
            <div class="col-7">
              <label class="form-label" for="fl2-data">Data</label>
              <input id="fl2-data" name="data" type="date" class="form-control" required value="${Utils.paraISO(d ?? proxima)}">
            </div>
            <div class="col-5">
              <label class="form-label" for="fl2-hora">Hora</label>
              <input id="fl2-hora" name="hora" type="time" class="form-control" required value="${d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${pad(proxima.getHours())}:00`}">
            </div>
          </div>
          <label class="form-label" for="fl2-desc">Detalhes (aparecem na notificação)</label>
          <input id="fl2-desc" name="descricao" class="form-control" value="${Utils.esc(l?.descricao)}">
        </form>`,
      aoSalvar: async root => {
        const f = root.querySelector('#f-lem');
        if (!f.titulo.value.trim() || !f.data.value || !f.hora.value) { Utils.toast('Informe o lembrete, a data e a hora.', 'erro'); return false; }
        const dados = {
          titulo: f.titulo.value.trim(),
          descricao: f.descricao.value.trim() || null,
          data_hora: new Date(`${f.data.value}T${f.hora.value}`).toISOString(),
          enviado_em: null
        };
        const { error } = novo
          ? await Db.client.from('lembretes').insert(dados)
          : await Db.client.from('lembretes').update(dados).eq('id', l.id);
        if (error) throw error;
        Utils.toast(novo ? 'Lembrete criado.' : 'Lembrete atualizado.');
        aoMudar();
      },
      aoExcluir: novo ? null : async () => {
        const { error } = await Db.client.from('lembretes').delete().eq('id', l.id);
        if (error) throw error;
        Utils.toast('Lembrete excluído.');
        aoMudar();
      }
    });
    setTimeout(() => el.querySelector('#fl2-titulo')?.focus(), 300);
  };

  const TEXTO_ESTADO = {
    'nao-suportado': 'Este navegador não oferece notificações. No Android use o Chrome; no computador, Chrome ou Edge.',
    'bloqueado': 'As notificações estão bloqueadas para este site. Libere no cadeado ao lado do endereço e volte aqui.',
    'ativo': 'Ativadas neste aparelho.',
    'inativo': 'Desativadas neste aparelho.'
  };

  const opcoes = (de, ate, atual, sufixo) =>
    Array.from({ length: ate - de + 1 }, (_, i) => de + i)
      .map(n => `<option value="${n}" ${n === atual ? 'selected' : ''}>${sufixo(n)}</option>`).join('');

  const render = async view => {
    const [cfgR, lemR, est] = await Promise.all([
      Db.client.from('config_notificacoes').select('*').single(),
      Db.client.from('lembretes').select('*').order('data_hora', { ascending: true }),
      Notificacoes.estado()
    ]);
    if (cfgR.error) throw cfgR.error;
    if (lemR.error) throw lemR.error;
    const cfg = cfgR.data;
    const pendentes = lemR.data.filter(l => !l.enviado_em);
    const enviados = lemR.data.filter(l => l.enviado_em).sort((a, b) => b.data_hora.localeCompare(a.data_hora)).slice(0, 10);

    view.innerHTML = `
      <div class="cabecalho"><h1>Lembretes e avisos</h1></div>

      <section class="cartao">
        <h2 class="secao">Notificações neste aparelho</h2>
        <p class="mb-2 ${est === 'ativo' ? 'texto-ok' : ''}">${TEXTO_ESTADO[est]}</p>
        <div class="d-flex gap-2 flex-wrap">
          ${est === 'inativo' ? '<button class="btn btn-primary" id="np-ativar"><i class="bi bi-bell"></i> Ativar notificações</button>' : ''}
          ${est === 'ativo' ? '<button class="btn btn-outline-primary" id="np-testar"><i class="bi bi-send"></i> Enviar teste</button><button class="btn btn-light" id="np-desativar">Desativar</button>' : ''}
        </div>
      </section>

      <section class="cartao">
        <h2 class="secao">Quais avisos você recebe</h2>
        <div class="linha-config">
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" role="switch" id="c-resumo" ${cfg.resumo_ativo ? 'checked' : ''}>
            <label class="form-check-label" for="c-resumo">Resumo do dia: visitas e tarefas de hoje</label>
          </div>
          <select id="c-hora" class="form-select form-select-sm" aria-label="Horário do resumo">${opcoes(5, 12, cfg.resumo_hora, n => `${n}h`)}</select>
        </div>
        <div class="linha-config">
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" role="switch" id="c-veiculo" ${cfg.veiculo_ativo ? 'checked' : ''}>
            <label class="form-check-label" for="c-veiculo">Visita sem veículo solicitado</label>
          </div>
          <select id="c-veiculo-dias" class="form-select form-select-sm" aria-label="Antecedência do alerta de veículo">${opcoes(1, 7, cfg.veiculo_dias, n => `${n} ${n === 1 ? 'dia' : 'dias'} antes`)}</select>
        </div>
        <div class="linha-config">
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" role="switch" id="c-prazos" ${cfg.prazos_ativo ? 'checked' : ''}>
            <label class="form-check-label" for="c-prazos">Tarefas atrasadas e com prazo chegando</label>
          </div>
          <select id="c-prazos-dias" class="form-select form-select-sm" aria-label="Antecedência do prazo das tarefas">${opcoes(1, 5, cfg.prazos_dias, n => `${n} ${n === 1 ? 'dia' : 'dias'} antes`)}</select>
        </div>
        <div class="linha-config">
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" role="switch" id="c-vespera" ${cfg.vespera_ativo ? 'checked' : ''}>
            <label class="form-check-label" for="c-vespera">Fim do dia: visitas de amanhã e se falta o veículo</label>
          </div>
          <select id="c-fimdia-hora" class="form-select form-select-sm" aria-label="Horário do aviso do fim do dia">${opcoes(12, 21, cfg.fimdia_hora, n => `${n}h`)}</select>
        </div>
        <div class="linha-config">
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" role="switch" id="c-semnota" ${cfg.semnota_ativo ? 'checked' : ''}>
            <label class="form-check-label" for="c-semnota">Fim do dia: visitas de ontem e hoje sem nota</label>
          </div>
        </div>
        <div class="linha-config">
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" role="switch" id="c-semana" ${cfg.semana_ativo ? 'checked' : ''}>
            <label class="form-check-label" for="c-semana">Resumo da semana, nas segundas-feiras</label>
          </div>
          <select id="c-semana-hora" class="form-select form-select-sm" aria-label="Horário do resumo da semana">${opcoes(5, 12, cfg.semana_hora, n => `${n}h`)}</select>
        </div>
        <div class="linha-config">
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" role="switch" id="c-lembretes" ${cfg.lembretes_ativo ? 'checked' : ''}>
            <label class="form-check-label" for="c-lembretes">Lembretes avulsos, na data e hora marcadas</label>
          </div>
        </div>
        <p class="small text-secondary mt-2 mb-0">O resumo da manhã e o aviso do fim do dia chegam, cada um, em uma só notificação, no horário escolhido. A checagem roda a cada 15 minutos.</p>
      </section>

      <div class="cabecalho mt-4">
        <h2 class="secao m-0">Lembretes avulsos</h2>
        <button class="btn btn-primary" id="novo-lem"><i class="bi bi-plus-lg"></i> Novo lembrete</button>
      </div>
      ${pendentes.length ? `<ul class="lista" id="lem-pendentes">${pendentes.map(itemHtml).join('')}</ul>` : Utils.vazio('Nenhum lembrete agendado.', 'Use “Novo lembrete” para marcar um aviso com data e hora.')}
      ${enviados.length ? `<details class="mt-3"><summary class="secao">Enviados recentemente <span class="contagem">${enviados.length}</span></summary><ul class="lista">${enviados.map(itemHtml).join('')}</ul></details>` : ''}`;

    const recarregar = () => render(view);

    // Aparelho
    const executar = (id, fn, msgOk) => {
      const b = view.querySelector(id);
      if (!b) return;
      b.onclick = async () => {
        b.disabled = true;
        try { await fn(); if (msgOk) Utils.toast(msgOk); recarregar(); } catch (e) { Utils.erro(e); b.disabled = false; }
      };
    };
    executar('#np-ativar', Notificacoes.ativar, 'Notificações ativadas.');
    executar('#np-desativar', Notificacoes.desativar, 'Notificações desativadas neste aparelho.');
    executar('#np-testar', Notificacoes.testar, 'Teste enviado. A notificação deve chegar em instantes.');

    // Preferências (salvam ao mudar)
    const salvarCfg = async () => {
      const dados = {
        resumo_ativo: view.querySelector('#c-resumo').checked,
        resumo_hora: Number(view.querySelector('#c-hora').value),
        veiculo_ativo: view.querySelector('#c-veiculo').checked,
        veiculo_dias: Number(view.querySelector('#c-veiculo-dias').value),
        prazos_ativo: view.querySelector('#c-prazos').checked,
        prazos_dias: Number(view.querySelector('#c-prazos-dias').value),
        lembretes_ativo: view.querySelector('#c-lembretes').checked,
        vespera_ativo: view.querySelector('#c-vespera').checked,
        semnota_ativo: view.querySelector('#c-semnota').checked,
        fimdia_hora: Number(view.querySelector('#c-fimdia-hora').value),
        semana_ativo: view.querySelector('#c-semana').checked,
        semana_hora: Number(view.querySelector('#c-semana-hora').value)
      };
      const { error } = await Db.client.from('config_notificacoes').update(dados).not('user_id', 'is', null);
      if (error) Utils.erro(error); else Utils.toast('Preferências salvas.');
    };
    ['#c-resumo', '#c-hora', '#c-veiculo', '#c-veiculo-dias', '#c-prazos', '#c-prazos-dias', '#c-lembretes', '#c-vespera', '#c-semnota', '#c-fimdia-hora', '#c-semana', '#c-semana-hora']
      .forEach(s => view.querySelector(s).addEventListener('change', salvarCfg));

    // Lembretes avulsos
    view.querySelector('#novo-lem').onclick = () => formulario(null, recarregar);
    view.querySelectorAll('.item').forEach(li => {
      const l = lemR.data.find(x => x.id === li.dataset.id);
      const corpo = li.querySelector('[data-acao="editar"]');
      const abrirEdicao = () => formulario(l, recarregar);
      corpo.addEventListener('click', abrirEdicao);
      corpo.addEventListener('keydown', e => { if (e.key === 'Enter') abrirEdicao(); });
    });
  };

  return { render, itemHtml };
})();
