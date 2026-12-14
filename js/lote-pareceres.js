// Importação de vários pareceres de uma vez: tipo, escola e assunto vêm do nome do arquivo
// Padrão do nome: Tipo_Escola_Assunto (a escola pode estar em qualquer posição, ou faltar)
const LotePareceres = (() => {
  const MAX_ARQUIVOS = 30;
  // nomes de arquivo que não batem exatamente com o nome do tema
  const APELIDOS = { 'localizacao': 'Localização Provisória', 'localizacao provisoria': 'Localização Provisória' };

  let linhas = [];
  let escolas = [];

  const injetarEstilo = () => {
    if (document.getElementById('estilo-lote-par')) return;
    const st = document.createElement('style');
    st.id = 'estilo-lote-par';
    st.textContent = `
      .dropzone { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 28px 16px; margin-bottom: 8px;
        border: 2px dashed var(--line); border-radius: 8px; text-align: center; cursor: pointer; color: var(--ink-2); background: var(--surface); }
      .dropzone i { font-size: 2rem; line-height: 1; }
      .dropzone.sobre { border-color: currentColor; color: var(--ink); }
      .modal-body.sobre { outline: 2px dashed var(--ink-2); outline-offset: -8px; }
      #view.arrastando { outline: 2px dashed var(--ink-2); outline-offset: -6px; }`;
    document.head.appendChild(st);
  };

  const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[:;,.]/g, ' ').replace(/\s+/g, ' ').trim();

  const acharTema = seg => {
    const n = norm(seg);
    if (!n) return '';
    if (APELIDOS[n]) return APELIDOS[n];
    const temas = Pareceres.TEMAS;
    return temas.find(t => norm(t) === n)
      || temas.find(t => n.length >= 5 && (norm(t).startsWith(n) || n.startsWith(norm(t))))
      || '';
  };

  const acharEscola = seg => {
    const n = norm(seg);
    if (!n) return null;
    return escolas.find(e => norm(e.nome) === n)
      || escolas.find(e => n.includes(norm(e.nome)) || (n.length >= 8 && norm(e.nome).includes(n)))
      || null;
  };

  const analisar = arquivo => {
    const base = arquivo.name.replace(/\.[^.]+$/, '').trim();
    const partes = base.split('_').map(p => p.trim()).filter(Boolean);
    const avisos = [];

    const tema = acharTema(partes[0]);
    if (!tema) avisos.push('Tipo não reconhecido no início do nome. Escolha o tema.');

    const resto = partes.slice(1);
    let escola = null;
    const iEscola = resto.findIndex(seg => (escola = acharEscola(seg)) !== null);
    if (iEscola < 0) { escola = null; avisos.push('Escola não encontrada no nome. Escolha a escola.'); }
    else resto.splice(iEscola, 1);

    return {
      titulo: base,
      tema,
      escola_id: escola?.id ?? '',
      assunto: resto.join(' – '),
      avisos
    };
  };

  const marcarDuplicados = () => {
    const existentes = new Set(Pareceres.existentes().map(p => norm(p.nome_arquivo)));
    const vistos = new Set();
    linhas.forEach(l => {
      if (l.status === 'ok') return;
      const k = norm(l.arquivo.name);
      l.duplicado = existentes.has(k) || vistos.has(k);
      vistos.add(k);
    });
  };

  const opcoesEscolas = sel =>
    `<option value="">Escola…</option>` +
    escolas.map(e => `<option value="${e.id}" ${e.id === sel ? 'selected' : ''}>${Utils.esc(e.nome)}</option>`).join('');

  const opcoesTemas = sel =>
    `<option value="">Tema…</option>` +
    Pareceres.TEMAS.map(t => `<option value="${Utils.esc(t)}" ${t === sel ? 'selected' : ''}>${Utils.esc(t)}</option>`).join('');

  const linhaHtml = (l, i) => `
    <div class="lote-item" data-i="${i}">
      <div class="lote-topo">
        <label class="d-flex align-items-start gap-2 mb-0">
          <input type="checkbox" class="form-check-input mt-1" data-campo="incluir" ${l.incluir ? 'checked' : ''} aria-label="Incluir ${Utils.esc(l.arquivo.name)}">
          <span class="lote-arquivo">${Utils.esc(l.arquivo.name)}</span>
        </label>
        <span class="lote-estado" data-estado></span>
      </div>
      <input class="form-control form-control-sm mb-2" data-campo="titulo" placeholder="Título" aria-label="Título" value="${Utils.esc(l.titulo)}">
      <div class="row g-2">
        <div class="col-12 col-md-4"><select class="form-select form-select-sm" data-campo="escola_id" aria-label="Escola">${opcoesEscolas(l.escola_id)}</select></div>
        <div class="col-7 col-md-4"><select class="form-select form-select-sm" data-campo="tema" aria-label="Tema">${opcoesTemas(l.tema)}</select></div>
        <div class="col-5 col-md-4"><input type="date" class="form-control form-control-sm" data-campo="data_documento" aria-label="Data do documento" value="${Utils.esc(l.data_documento)}"></div>
      </div>
      <div class="lote-avisos">
        ${l.duplicado ? '<span class="texto-alerta"><i class="bi bi-exclamation-triangle"></i> Já existe um parecer com este nome de arquivo.</span>' : ''}
        ${l.avisos.map(a => `<span>${Utils.esc(a)}</span>`).join('')}
      </div>
    </div>`;

  const pintarEstado = (el, i) => {
    const l = linhas[i];
    const box = el.querySelector(`.lote-item[data-i="${i}"]`);
    if (!box) return;
    box.classList.toggle('lote-ok', l.status === 'ok');
    box.classList.toggle('lote-erro', l.status === 'erro');
    const est = box.querySelector('[data-estado]');
    est.textContent = { pendente: '', enviando: 'Enviando…', ok: '✓ Salvo', erro: `Erro: ${l.erro}` }[l.status] ?? '';
    est.className = `lote-estado ${l.status === 'erro' ? 'texto-alerta' : l.status === 'ok' ? 'texto-ok' : ''}`;
    if (l.status === 'ok') box.querySelectorAll('input, select').forEach(c => { c.disabled = true; });
  };

  const abrir = async (aoConcluir, arquivosIniciais = []) => {
    injetarEstilo();
    linhas = [];
    let salvouAlgo = false;

    try {
      const { data, error } = await Db.client.from('escolas').select('*').eq('ativa', true).order('nome');
      if (error) throw error;
      escolas = data;
    } catch (e) { Utils.erro(e); return; }

    const el = Modal.abrir({
      titulo: 'Importar pareceres em lote',
      corpo: `
        <div id="lote-corpo">
          <label class="dropzone" id="lote-drop" for="lote-arquivos">
            <i class="bi bi-cloud-arrow-up"></i>
            <strong>Arraste os arquivos aqui</strong>
            <span class="small">ou clique para escolher (até ${MAX_ARQUIVOS})</span>
          </label>
          <input id="lote-arquivos" type="file" class="d-none" multiple>
          <p class="small text-secondary mb-0">O sistema lê o nome de cada arquivo (<strong>Tipo_Escola_Assunto</strong>) para sugerir tema, escola e título. Você revisa tudo antes de salvar.</p>
        </div>`,
      rodape: `
        <button type="button" class="btn btn-light" data-bs-dismiss="modal" id="lote-fechar">Fechar</button>
        <button type="button" class="btn btn-primary" id="lote-salvar" disabled>Salvar</button>`
    });

    el.querySelector('.modal-dialog').classList.add('modal-xl');
    el.addEventListener('hidden.bs.modal', () => {
      el.querySelector('.modal-dialog').classList.remove('modal-xl');
      const mb = el.querySelector('.modal-body');
      mb.ondragover = mb.ondragleave = mb.ondrop = null;
      mb.classList.remove('sobre');
      if (salvouAlgo) aoConcluir();
    }, { once: true });

    const corpo = el.querySelector('#lote-corpo');
    const btnSalvar = el.querySelector('#lote-salvar');

    const atualizarBotao = () => {
      const n = linhas.filter(l => l.incluir && l.status !== 'ok').length;
      btnSalvar.disabled = n === 0;
      btnSalvar.textContent = n ? `Salvar ${n} arquivo${n > 1 ? 's' : ''}` : 'Salvar';
    };

    const aplicarATodos = (campo, valor, seletor) => {
      linhas.forEach((l, i) => {
        if (l.status === 'ok') return;
        l[campo] = valor;
        const c = corpo.querySelector(`.lote-item[data-i="${i}"] ${seletor}`);
        if (c) c.value = valor;
      });
    };

    const desenharRevisao = () => {
      marcarDuplicados();
      corpo.innerHTML = `
        <div class="row g-2 align-items-end mb-3">
          <div class="col-12 col-md-5">
            <label class="form-label small mb-1" for="lote-escola-todas">Escola para todos</label>
            <select id="lote-escola-todas" class="form-select form-select-sm">${opcoesEscolas('')}</select>
          </div>
          <div class="col-7 col-md-4">
            <label class="form-label small mb-1" for="lote-data-todas">Data para todos</label>
            <input id="lote-data-todas" type="date" class="form-control form-control-sm" value="${Utils.hojeISO()}">
          </div>
          <div class="col-5 col-md-3"><button type="button" class="btn btn-sm btn-light w-100" id="lote-aplicar">Aplicar a todos</button></div>
        </div>
        <div id="lote-linhas">${linhas.map(linhaHtml).join('')}</div>`;
      linhas.forEach((_, i) => pintarEstado(el, i));
      atualizarBotao();

      corpo.querySelector('#lote-aplicar').onclick = () => {
        const escola = corpo.querySelector('#lote-escola-todas').value;
        const data = corpo.querySelector('#lote-data-todas').value;
        if (escola) aplicarATodos('escola_id', escola, '[data-campo="escola_id"]');
        if (data) aplicarATodos('data_documento', data, '[data-campo="data_documento"]');
      };

      const area = corpo.querySelector('#lote-linhas');
      const atualizarCampo = e => {
        const campo = e.target.dataset.campo;
        if (!campo) return;
        const l = linhas[Number(e.target.closest('.lote-item').dataset.i)];
        l[campo] = campo === 'incluir' ? e.target.checked : e.target.value;
        atualizarBotao();
      };
      area.addEventListener('input', atualizarCampo);
      area.addEventListener('change', atualizarCampo);
    };

    // 1) receber os arquivos (botão, arrastar ou vindos da tela) e ler os nomes
    const processar = lista => {
      const novos = [...lista].filter(a => a.size > 0 || a.name);
      if (!novos.length) return;
      const jaTem = new Set(linhas.map(l => `${l.arquivo.name}|${l.arquivo.size}`));
      const unicos = novos.filter(a => !jaTem.has(`${a.name}|${a.size}`));
      const vagas = MAX_ARQUIVOS - linhas.length;
      if (unicos.length > vagas) Utils.toast(`Limite de ${MAX_ARQUIVOS} arquivos por vez. Os excedentes foram ignorados.`, 'erro');
      const novasLinhas = unicos.slice(0, Math.max(vagas, 0)).map(a => ({
        arquivo: a, incluir: true, status: 'pendente', erro: '', duplicado: false,
        data_documento: Utils.hojeISO(), ...analisar(a)
      }));
      if (!novasLinhas.length) return;
      linhas = linhas.concat(novasLinhas);
      marcarDuplicados();
      novasLinhas.forEach(l => { if (l.duplicado) l.incluir = false; });
      desenharRevisao();
    };

    el.querySelector('#lote-arquivos').addEventListener('change', e => processar(e.target.files));

    const alvo = el.querySelector('.modal-body');
    const temArquivos = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
    alvo.ondragover = e => {
      if (!temArquivos(e)) return;
      e.preventDefault();
      alvo.classList.add('sobre');
      el.querySelector('#lote-drop')?.classList.add('sobre');
    };
    alvo.ondragleave = e => {
      if (e.relatedTarget && alvo.contains(e.relatedTarget)) return;
      alvo.classList.remove('sobre');
      el.querySelector('#lote-drop')?.classList.remove('sobre');
    };
    alvo.ondrop = e => {
      if (!temArquivos(e)) return;
      e.preventDefault();
      alvo.classList.remove('sobre');
      el.querySelector('#lote-drop')?.classList.remove('sobre');
      processar(e.dataTransfer.files);
    };

    if (arquivosIniciais.length) processar(arquivosIniciais);

    // 2) salvar um por vez, sem parar nos erros
    btnSalvar.onclick = async () => {
      const fila = linhas.map((l, i) => ({ l, i })).filter(({ l }) => l.incluir && l.status !== 'ok');
      btnSalvar.disabled = true;
      el.querySelector('#lote-fechar').disabled = true;
      let ok = 0, falhas = 0;

      for (const { l, i } of fila) {
        const titulo = String(l.titulo).trim();
        const escola = escolas.find(x => x.id === l.escola_id);
        if (!titulo || !escola || !l.tema) {
          l.status = 'erro'; l.erro = 'informe título, escola e tema'; falhas++; pintarEstado(el, i); continue;
        }
        l.status = 'enviando'; l.erro = ''; pintarEstado(el, i);
        let enviado = null;
        try {
          enviado = await Drive.enviar(l.arquivo, ['Pareceres', escola.nome, l.tema]);
          const { error } = await Db.client.from('pareceres').insert({
            titulo, escola_id: escola.id, tema: l.tema,
            data_documento: l.data_documento || Utils.hojeISO(),
            observacao: null,
            drive_file_id: enviado.id, nome_arquivo: enviado.nome, mime_type: enviado.mime, tamanho: enviado.tamanho
          });
          if (error) throw error;
          l.status = 'ok'; ok++; salvouAlgo = true;
        } catch (err) {
          if (enviado) Drive.excluir(enviado.id).catch(() => {});
          l.status = 'erro'; l.erro = err.message || 'falha ao salvar'; falhas++;
        }
        pintarEstado(el, i);
      }

      el.querySelector('#lote-fechar').disabled = false;
      atualizarBotao();
      Utils.toast(falhas ? `${ok} salvo(s), ${falhas} com erro. Corrija e tente de novo.` : `${ok} parecer(es) salvo(s).`, falhas ? 'erro' : 'ok');
      if (!falhas) el.querySelector('#lote-fechar').textContent = 'Concluir';
    };
  };

  return { abrir };
})();
