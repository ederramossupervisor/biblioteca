const Notas = (() => {
  let cache = [];
  let pendentes = [];
  let busca = '';
  let filtroEscola = '';

  const SELECAO = '*, escolas(nome), agendamentos(data, finalidade)';
  const CACHE_LOCAL = 'notas-lista';

  const guardarLocal = lista => {
    try { localStorage.setItem(CACHE_LOCAL, JSON.stringify(lista)); } catch (_) {}
  };
  const lerLocal = () => {
    try { return JSON.parse(localStorage.getItem(CACHE_LOCAL)) ?? []; } catch (_) { return []; }
  };

  const carregar = async () => {
    const { data, error } = await Db.client
      .from('notas')
      .select(SELECAO)
      .order('fixada', { ascending: false })
      .order('updated_at', { ascending: false });
    if (error) throw error;
    guardarLocal(data);
    return data;
  };

  const textoNota = (titulo, escola, conteudo) =>
    [titulo.trim(), escola.trim(), conteudo.trim()].filter(Boolean).join('\n\n');

  const rotuloVisita = ag => (ag ? `Visita de ${Utils.fmtData(ag.data)}${ag.finalidade ? ` · ${ag.finalidade}` : ''}` : '');

  const formulario = (n, aoMudar, preset = {}) => {
    const novo = !n;
    const base = n ?? preset;
    const idNota = n?.id ?? crypto.randomUUID();
    const chaveRascunho = `nota-rascunho:${n?.id ?? `novo:${preset.agendamento_id ?? ''}`}`;
    let audio;
    let foto;
    let salvo = false;
    let temporizador;

    const el = Modal.abrir({
      titulo: novo ? 'Nova nota' : 'Editar nota',
      corpo: `
        <form id="f-nota" novalidate>
          <div id="fn-rascunho" class="aviso-rascunho" hidden>
            Rascunho restaurado. <button type="button" class="btn btn-sm btn-link btn-discreto" id="fn-descartar-rascunho">Descartar</button>
          </div>
          <label class="form-label" for="fn-titulo">Título</label>
          <input id="fn-titulo" name="titulo" class="form-control mb-3" required value="${Utils.esc(base.titulo)}">
          <label class="form-label" for="fn-escola">Escola</label>
          <select id="fn-escola" name="escola_id" class="form-select mb-3">${App.opcoesEscolas(base.escola_id, 'Nenhuma')}</select>
          ${base.agendamentos ? `<p class="small text-secondary mb-3"><i class="bi bi-calendar-event"></i> ${Utils.esc(rotuloVisita(base.agendamentos))}</p>` : ''}
          <div class="d-flex justify-content-between align-items-end flex-wrap">
            <label class="form-label" for="fn-conteudo">Anotação</label>
            <div class="acoes-nota">
              <button type="button" class="btn btn-sm btn-link btn-discreto" data-ac="tarefa" title="Criar uma tarefa a partir desta nota"><i class="bi bi-clipboard-plus"></i> Tarefa</button>
              <button type="button" class="btn btn-sm btn-link btn-discreto" data-ac="copiar" title="Copiar a nota"><i class="bi bi-clipboard"></i> Copiar</button>
              <button type="button" class="btn btn-sm btn-link btn-discreto" data-ac="compartilhar" title="Compartilhar"><i class="bi bi-share"></i> Compartilhar</button>
              <button type="button" class="btn btn-sm btn-link btn-discreto" data-ac="pdf" title="Baixar em PDF"><i class="bi bi-filetype-pdf"></i> PDF</button>
              <button type="button" class="btn btn-sm btn-link btn-discreto" data-ac="drive" title="Salvar o PDF no Drive"><i class="bi bi-cloud-arrow-up"></i> Drive</button>
            </div>
          </div>
          <textarea id="fn-conteudo" name="conteudo" class="form-control" rows="6">${Utils.esc(base.conteudo)}</textarea>
          <div id="fn-tarefa" class="mt-3" hidden></div>
          <div class="form-check mt-3">
            <input id="fn-fixada" name="fixada" type="checkbox" class="form-check-input" ${base.fixada ? 'checked' : ''}>
            <label class="form-check-label" for="fn-fixada">Fixar no topo da lista</label>
          </div>
          <div id="fn-audios" class="mt-3"></div>
          <div id="fn-fotos" class="mt-3"></div>
        </form>`,
      aoSalvar: async root => {
        const form = root.querySelector('#f-nota');
        await audio.parar();
        // Nota só de voz ou foto não precisa de título digitado
        if (!form.titulo.value.trim() && (audio.total() || foto.total())) {
          form.titulo.value = `Nota de ${new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
        }
        if (!form.titulo.value.trim()) { form.titulo.focus(); Utils.toast('Informe um título.', 'erro'); return false; }
        const dados = {
          id: idNota,
          titulo: form.titulo.value.trim(),
          escola_id: form.escola_id.value || null,
          conteudo: form.conteudo.value.trim() || null,
          fixada: form.fixada.checked,
          agendamento_id: base.agendamento_id ?? null
        };
        if (audio.pendente() || foto.pendente()) Utils.toast('Enviando anexos…');
        try {
          if (!navigator.onLine) throw new Error('offline');
          dados.audios = await audio.enviar();
          dados.fotos = await foto.enviar();
          await FilaNotas.gravar(dados, novo);
        } catch (e) {
          if (!FilaNotas.eRede(e)) throw e;
          const { id, audios, fotos, ...campos } = dados;
          await FilaNotas.guardar({ id: idNota, novo, dados: { id, ...campos }, audios: audio.exportar(), fotos: foto.exportar() });
          salvo = true;
          limparRascunho();
          Utils.toast('Sem conexão: a nota ficou guardada neste aparelho e será enviada quando a internet voltar.');
          aoMudar();
          return;
        }
        salvo = true;
        limparRascunho();
        audio.confirmar();
        foto.confirmar();
        Utils.toast(novo ? 'Nota criada.' : 'Nota atualizada.');
        aoMudar();
      },
      aoExcluir: novo ? null : async () => {
        const { error } = await Db.client.from('notas').delete().eq('id', n.id);
        if (error) throw error;
        salvo = true;
        limparRascunho();
        AudioNota.apagar(n.audios ?? []);
        FotoNota.apagar(n.fotos ?? []);
        Utils.toast('Nota excluída.');
        aoMudar();
      }
    });

    const form = el.querySelector('#f-nota');
    const campo = form.conteudo;
    const aviso = el.querySelector('#fn-rascunho');

    // ----- Rascunho automático (texto), guardado neste aparelho -----
    const atual = () => ({ titulo: form.titulo.value, escola_id: form.escola_id.value, conteudo: form.conteudo.value, fixada: form.fixada.checked });
    const original = { titulo: base.titulo ?? '', escola_id: base.escola_id ?? '', conteudo: base.conteudo ?? '', fixada: !!base.fixada };
    const igual = (a, b) => a.titulo === b.titulo && a.escola_id === b.escola_id && a.conteudo === b.conteudo && a.fixada === b.fixada;
    const limparRascunho = () => {
      clearTimeout(temporizador);
      try { localStorage.removeItem(chaveRascunho); } catch (_) {}
    };
    const guardarRascunho = () => {
      if (salvo) return;
      const a = atual();
      try {
        if (igual(a, original)) localStorage.removeItem(chaveRascunho);
        else localStorage.setItem(chaveRascunho, JSON.stringify(a));
      } catch (_) {}
    };
    const aplicar = d => {
      form.titulo.value = d.titulo;
      form.escola_id.value = d.escola_id;
      form.conteudo.value = d.conteudo;
      form.fixada.checked = d.fixada;
    };
    try {
      const rasc = JSON.parse(localStorage.getItem(chaveRascunho));
      if (rasc && !igual(rasc, original)) { aplicar(rasc); aviso.hidden = false; }
    } catch (_) {}
    el.querySelector('#fn-descartar-rascunho').onclick = () => { aplicar(original); limparRascunho(); aviso.hidden = true; };
    const agendar = () => { clearTimeout(temporizador); temporizador = setTimeout(guardarRascunho, 400); };
    form.addEventListener('input', agendar);
    form.addEventListener('change', agendar);
    // Cancelar ou fechar pelo X é uma decisão de descartar; tocar fora ou recarregar mantém o rascunho
    el.querySelectorAll('.modal-footer [data-bs-dismiss], .modal-header .btn-close').forEach(b => {
      b.addEventListener('click', () => { if (!audio.pendente() && !foto.pendente()) limparRascunho(); });
    });

    // ----- Anexos -----
    const inserir = texto => {
      campo.value = campo.value.trim() ? `${campo.value.trim()}\n\n${texto}` : texto;
      campo.scrollTop = campo.scrollHeight;
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    };
    audio = AudioNota.montar(el.querySelector('#fn-audios'), n?.audios ?? [], {
      inserir,
      contem: texto => campo.value.includes(texto)
    });
    foto = FotoNota.montar(el.querySelector('#fn-fotos'), n?.fotos ?? [], { inserir });

    // ----- Criar tarefa a partir da nota -----
    const abrirPainelTarefa = () => {
      const titulo = form.titulo.value.trim();
      const conteudo = form.conteudo.value.trim();
      const dataVisita = base.agendamentos?.data;
      Tarefas.painelRapido(el.querySelector('#fn-tarefa'), {
        titulo: titulo ? `Providências: ${titulo}` : 'Providências da nota',
        descricao: [
          conteudo ? `${conteudo.slice(0, 600)}${conteudo.length > 600 ? '…' : ''}` : '',
          `Origem: nota “${titulo || 'sem título'}”${dataVisita ? ` (visita de ${Utils.fmtData(dataVisita)})` : ''}`
        ].filter(Boolean).join('\n\n'),
        escola_id: form.escola_id.value,
        prazo: Tarefas.prazoSugerido(dataVisita),
        // a tarefa fica ligada à nota (se já foi salva) e à visita da nota
        nota_id: novo ? null : n.id,
        agendamento_id: base.agendamento_id ?? null,
        aviso: novo ? 'Salve a nota primeiro se quiser que a tarefa fique ligada a ela.' : ''
      });
    };

    // ----- Copiar, compartilhar, PDF, Drive -----
    const dadosExportar = async comFotos => {
      const f = form;
      const opt = f.escola_id.selectedOptions[0];
      return {
        titulo: f.titulo.value.trim() || 'Nota',
        escola: opt?.value ? opt.textContent : '',
        visita: rotuloVisita(base.agendamentos),
        conteudo: f.conteudo.value,
        audios: audio.total(),
        fotos: comFotos ? await foto.blobs() : []
      };
    };
    el.querySelectorAll('[data-ac]').forEach(b => {
      b.onclick = async () => {
        const ac = b.dataset.ac;
        b.disabled = true;
        try {
          if (ac === 'tarefa') abrirPainelTarefa();
          else if (ac === 'copiar') {
            const d = await dadosExportar(false);
            await Utils.copiar(textoNota(d.titulo === 'Nota' && !form.titulo.value.trim() ? '' : d.titulo, d.escola, d.conteudo));
          } else if (ac === 'compartilhar') await ExportarNota.compartilhar(await dadosExportar(true));
          else if (ac === 'pdf') await ExportarNota.baixarPdf(await dadosExportar(true));
          else if (ac === 'drive') await ExportarNota.salvarNoDrive(await dadosExportar(true));
        } catch (e) { Utils.erro(e); } finally { b.disabled = false; }
      };
    });

    // Evita perder uma gravação ou foto ao tocar fora da janela
    const aoFechar = e => {
      if (!salvo && (audio.pendente() || foto.pendente()) && !confirm('Descartar os anexos que ainda não foram salvos?')) e.preventDefault();
    };
    el.addEventListener('hide.bs.modal', aoFechar);
    el.addEventListener('hidden.bs.modal', () => {
      el.removeEventListener('hide.bs.modal', aoFechar);
      clearTimeout(temporizador);
      audio.encerrar();
    }, { once: true });

    setTimeout(() => el.querySelector('#fn-titulo')?.focus(), 300);
  };

  const cartao = n => `
    <li class="nota ${n.fixada ? 'nota-fixada' : ''}" data-id="${n.id}" role="button" tabindex="0">
      <div class="acoes-card">
        ${n.pendente ? '' : `<button type="button" class="btn btn-sm btn-link btn-discreto" data-ac="fixar" aria-label="${n.fixada ? 'Desafixar nota' : 'Fixar nota'}" aria-pressed="${!!n.fixada}" title="${n.fixada ? 'Desafixar' : 'Fixar no topo'}"><i class="bi ${n.fixada ? 'bi-pin-angle-fill' : 'bi-pin-angle'}"></i></button>`}
        <button type="button" class="btn btn-sm btn-link btn-discreto" data-ac="copiar" aria-label="Copiar nota" title="Copiar"><i class="bi bi-clipboard"></i></button>
      </div>
      <h3>${Utils.esc(n.titulo)}</h3>
      ${n.conteudo ? `<p>${Utils.esc(n.conteudo.slice(0, 220))}${n.conteudo.length > 220 ? '…' : ''}</p>` : ''}
      <div class="item-meta">
        ${n.pendente ? '<span class="chip chip-destaque"><i class="bi bi-cloud-upload"></i> Aguardando envio</span>' : ''}
        ${n.escolas ? `<span>${Utils.esc(Utils.escolaCurta(n.escolas.nome))}</span>` : ''}
        ${n.agendamentos ? `<span><i class="bi bi-calendar-event"></i> Visita ${Utils.fmtData(n.agendamentos.data).slice(0, 5)}</span>` : ''}
        ${n.updated_at ? `<span>${Utils.fmtData(n.updated_at.slice(0, 10))}</span>` : ''}
        ${n.fotos?.length ? `<span><i class="bi bi-camera"></i> ${n.fotos.length}</span>` : ''}
        ${n.audios?.length ? `<span><i class="bi bi-mic"></i> ${n.audios.length} ${n.audios.length > 1 ? 'áudios' : 'áudio'}</span>` : ''}
      </div>
    </li>`;

  const filtrar = lista => {
    const termo = busca.trim().toLowerCase();
    return lista.filter(n =>
      (!filtroEscola || n.escola_id === filtroEscola) &&
      (!termo || `${n.titulo} ${n.conteudo ?? ''}`.toLowerCase().includes(termo))
    );
  };

  // Notas guardadas no aparelho aparecem na lista, marcadas como "aguardando envio"
  const dePendente = p => ({
    id: p.id,
    pendente: true,
    titulo: p.dados.titulo,
    conteudo: p.dados.conteudo,
    escola_id: p.dados.escola_id,
    fixada: p.dados.fixada,
    escolas: p.dados.escola_id ? { nome: App.nomeEscola(p.dados.escola_id) } : null,
    audios: [...p.audios.mantidos, ...p.audios.novos],
    fotos: [...p.fotos.mantidos, ...p.fotos.novos]
  });

  const render = async view => {
    let offline = false;
    if (navigator.onLine) await FilaNotas.sincronizar().catch(console.error);
    try {
      cache = await carregar();
    } catch (e) {
      if (!FilaNotas.eRede(e)) throw e;
      cache = lerLocal();
      offline = true;
    }
    pendentes = await FilaNotas.listar();
    const idsPend = new Set(pendentes.map(p => p.id));
    const todas = () => [
      ...pendentes.map(dePendente),
      ...cache.filter(n => !idsPend.has(n.id))
    ].sort((a, b) => (b.fixada === a.fixada ? 0 : b.fixada ? 1 : -1));

    view.innerHTML = `
      <div class="cabecalho">
        <h1>Notas</h1>
        <button class="btn btn-primary" id="nova-nota"><i class="bi bi-plus-lg"></i> Nova nota</button>
      </div>
      ${offline ? '<div class="aviso-offline"><i class="bi bi-wifi-off"></i> Sem conexão. Mostrando a última lista carregada; novas notas serão enviadas quando a internet voltar.</div>' : ''}
      ${pendentes.length && !offline ? `<div class="aviso-offline"><i class="bi bi-cloud-upload"></i> ${pendentes.length} ${pendentes.length > 1 ? 'notas aguardam' : 'nota aguarda'} envio. <button type="button" class="btn btn-sm btn-link" id="enviar-pendentes">Enviar agora</button></div>` : ''}
      <div class="filtros">
        <input id="busca-nota" type="search" class="form-control form-control-sm" placeholder="Buscar nas notas" value="${Utils.esc(busca)}" aria-label="Buscar nas notas">
        <select id="filtro-escola" class="form-select form-select-sm" aria-label="Filtrar por escola">${App.opcoesEscolas(filtroEscola, 'Todas as escolas')}</select>
      </div>
      <div id="notas-lista"></div>`;

    const recarregar = () => render(view);
    const desenhar = () => {
      const todasAgora = todas();
      const lista = filtrar(todasAgora);
      const box = view.querySelector('#notas-lista');
      box.innerHTML = lista.length
        ? `<ul class="grade-notas">${lista.map(cartao).join('')}</ul>`
        : Utils.vazio(todasAgora.length ? 'Nada encontrado.' : 'Nenhuma nota ainda.', todasAgora.length ? 'Tente outro termo ou escola.' : 'Use “Nova nota” para registrar sua primeira anotação.');
      box.querySelectorAll('.nota').forEach(li => {
        const nota = () => todasAgora.find(x => x.id === li.dataset.id);
        const abrirNota = () => {
          const n = nota();
          if (n.pendente) { Utils.toast('Esta nota será enviada quando houver internet; depois poderá ser editada.'); return; }
          formulario(n, recarregar);
        };
        li.addEventListener('click', abrirNota);
        li.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === li) abrirNota(); });
        li.querySelectorAll('[data-ac]').forEach(b => b.addEventListener('click', async e => {
          e.stopPropagation();
          const n = nota();
          if (b.dataset.ac === 'copiar') {
            Utils.copiar(textoNota(n.titulo, n.escolas?.nome ?? '', n.conteudo ?? ''));
          } else {
            b.disabled = true;
            try {
              const { error } = await Db.client.from('notas').update({ fixada: !n.fixada }).eq('id', n.id);
              if (error) throw error;
              recarregar();
            } catch (err) { Utils.erro(err); b.disabled = false; }
          }
        }));
      });
    };

    view.querySelector('#nova-nota').onclick = () => formulario(null, recarregar);
    view.querySelector('#busca-nota').oninput = e => { busca = e.target.value; desenhar(); };
    view.querySelector('#filtro-escola').onchange = e => { filtroEscola = e.target.value; desenhar(); };
    const btnEnviar = view.querySelector('#enviar-pendentes');
    if (btnEnviar) btnEnviar.onclick = async () => {
      btnEnviar.disabled = true;
      const n = await FilaNotas.sincronizar().catch(() => 0);
      Utils.toast(n ? `${n} ${n > 1 ? 'notas enviadas' : 'nota enviada'}.` : 'Não foi possível enviar agora.', n ? 'ok' : 'erro');
      recarregar();
    };
    desenhar();
  };

  // Abre a nota ligada a uma visita da agenda (ou cria uma, já com escola e data)
  const daVisita = async (ag, aoMudar = () => {}) => {
    const { data, error } = await Db.client.from('notas').select(SELECAO)
      .eq('agendamento_id', ag.id).order('created_at').limit(1);
    if (error) throw error;
    if (data.length) { formulario(data[0], aoMudar); return; }
    formulario(null, aoMudar, {
      titulo: `Visita - ${Utils.escolaCurta(ag.escolas?.nome)} - ${Utils.fmtData(ag.data).slice(0, 5)}`,
      escola_id: ag.escola_id,
      agendamento_id: ag.id,
      agendamentos: { data: ag.data, finalidade: ag.finalidade }
    });
  };

  // Abre uma nota pelo identificador (usado pelo link das tarefas)
  const abrirPorId = async (id, aoMudar = () => {}) => {
    const { data, error } = await Db.client.from('notas').select(SELECAO).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) { Utils.toast('Essa nota não existe mais.', 'erro'); return; }
    formulario(data, aoMudar);
  };

  return { render, daVisita, abrir: (n, aoMudar) => formulario(n, aoMudar), abrirPorId, SELECAO };
})();
