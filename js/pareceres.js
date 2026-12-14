const Pareceres = (() => {
  const TEMAS = [
    'Atividade de Pesquisa', 'Circuito de Gestão', 'Coordenação Escolar', 'Cuidador', 'Eletivas',
    'Justificativa', 'Localização Provisória', 'Manifestação', 'Parecer', 'PCA', 'Projeto',
    'Regularização AEE', 'Viagem Pedagógica'
  ];
  let cache = [];
  const f = { busca: '', escola: '', tema: '', ano: '' };

  const carregar = async () => {
    const { data, error } = await Db.client.from('pareceres').select('*, escolas(nome)')
      .order('data_documento', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  };

  const anos = () => [...new Set(cache.map(p => p.data_documento.slice(0, 4)))].sort().reverse();

  const filtrar = () => {
    const termo = f.busca.trim().toLowerCase();
    return cache.filter(p =>
      (!f.escola || p.escola_id === f.escola) &&
      (!f.tema || p.tema === f.tema) &&
      (!f.ano || p.data_documento.startsWith(f.ano)) &&
      (!termo || `${p.titulo} ${p.observacao ?? ''} ${p.nome_arquivo}`.toLowerCase().includes(termo))
    );
  };

  const itemHtml = p => `
    <li class="item" data-id="${p.id}">
      <div class="item-corpo" data-acao="editar" role="button" tabindex="0">
        <div class="item-titulo">${Utils.esc(p.titulo)}</div>
        <div class="item-meta">
          <span>${Utils.esc(Utils.escolaCurta(p.escolas?.nome))}</span>
          <span class="chip chip-tipo">${Utils.esc(p.tema)}</span>
          <span><i class="bi bi-calendar3"></i> ${Utils.fmtData(p.data_documento)}</span>
          <span>${Drive.tamanho(p.tamanho)}</span>
        </div>
        ${p.observacao ? `<div class="ementa">${Utils.esc(p.observacao)}</div>` : ''}
      </div>
      ${Drive.botoesHtml(p.titulo)}
    </li>`;

  const formulario = (p, aoMudar) => {
    const novo = !p;
    const el = Modal.abrir({
      titulo: novo ? 'Novo parecer' : 'Editar parecer',
      corpo: `
        <form id="f-par" novalidate>
          ${Drive.campoArquivo(novo, p?.nome_arquivo)}
          <label class="form-label" for="fp-titulo">Título</label>
          <input id="fp-titulo" name="titulo" class="form-control mb-1" value="${Utils.esc(p?.titulo)}">
          <p class="small text-secondary mb-3">Se deixar em branco, usa o nome do arquivo.</p>
          <div class="row g-3 mb-3">
            <div class="col-12 col-sm-6">
              <label class="form-label" for="fp-escola">Escola</label>
              <select id="fp-escola" name="escola_id" class="form-select" required>${App.opcoesEscolas(p?.escola_id, 'Selecione a escola')}</select>
            </div>
            <div class="col-12 col-sm-6">
              <label class="form-label" for="fp-tema">Tema</label>
              <select id="fp-tema" name="tema" class="form-select" required>
                <option value="">Selecione o tema</option>
                ${TEMAS.map(t => `<option value="${Utils.esc(t)}" ${t === p?.tema ? 'selected' : ''}>${Utils.esc(t)}</option>`).join('')}
              </select>
            </div>
          </div>
          <label class="form-label" for="fp-data">Data do documento</label>
          <input id="fp-data" name="data_documento" type="date" class="form-control mb-3" value="${p?.data_documento ?? Utils.hojeISO()}">
          <label class="form-label" for="fp-obs">Observações</label>
          <textarea id="fp-obs" name="observacao" class="form-control" rows="2">${Utils.esc(p?.observacao)}</textarea>
        </form>`,
      aoSalvar: async root => {
        const form = root.querySelector('#f-par');
        const arquivo = form.arquivo.files[0];
        if (novo && !arquivo) { Utils.toast('Escolha o arquivo.', 'erro'); return false; }
        if (!form.escola_id.value) { form.escola_id.focus(); Utils.toast('Selecione a escola.', 'erro'); return false; }
        if (!form.tema.value) { form.tema.focus(); Utils.toast('Selecione o tema.', 'erro'); return false; }

        const escolaNome = form.escola_id.selectedOptions[0].text;
        const caminho = ['Pareceres', escolaNome, form.tema.value];
        const nomeBase = (arquivo?.name ?? p?.nome_arquivo ?? '').replace(/\.[^.]+$/, '');
        const dados = {
          titulo: form.titulo.value.trim() || nomeBase || 'Sem título',
          escola_id: form.escola_id.value,
          tema: form.tema.value,
          data_documento: form.data_documento.value || Utils.hojeISO(),
          observacao: form.observacao.value.trim() || null
        };

        let enviado = null;
        if (arquivo) {
          Utils.toast('Enviando para o Drive…');
          enviado = await Drive.enviar(arquivo, caminho);
          Object.assign(dados, { drive_file_id: enviado.id, nome_arquivo: enviado.nome, mime_type: enviado.mime, tamanho: enviado.tamanho });
        }

        const { error } = novo
          ? await Db.client.from('pareceres').insert(dados)
          : await Db.client.from('pareceres').update(dados).eq('id', p.id);
        if (error) {
          if (enviado) Drive.excluir(enviado.id).catch(() => {});
          throw error;
        }

        if (!novo && enviado) {
          Drive.excluir(p.drive_file_id).catch(() => {});
        } else if (!novo && (p.escola_id !== dados.escola_id || p.tema !== dados.tema)) {
          // escola ou tema mudou sem trocar o arquivo: leva o arquivo para a pasta certa
          Drive.mover(p.drive_file_id, caminho).catch(() =>
            Utils.toast('Dados salvos, mas o arquivo não foi movido no Drive (atualize o Code.gs).', 'erro'));
        }
        Utils.toast(novo ? 'Parecer salvo.' : 'Parecer atualizado.');
        aoMudar();
      },
      aoExcluir: novo ? null : async () => {
        const { error } = await Db.client.from('pareceres').delete().eq('id', p.id);
        if (error) throw error;
        Drive.excluir(p.drive_file_id).catch(() => Utils.toast('Registro excluído, mas o arquivo ficou no Drive.', 'erro'));
        Utils.toast('Parecer excluído.');
        aoMudar();
      }
    });
    setTimeout(() => el.querySelector('#f-arquivo')?.focus(), 300);
  };

  const render = async view => {
    cache = await carregar();
    view.innerHTML = `
      <div class="cabecalho">
        <h1>Pareceres pedagógicos</h1>
        <div class="d-flex flex-wrap gap-2">
          <button class="btn btn-light" id="lote-par"><i class="bi bi-files"></i> Importar em lote</button>
          <button class="btn btn-primary" id="novo-par"><i class="bi bi-plus-lg"></i> Novo parecer</button>
        </div>
      </div>
      <div class="filtros">
        <input id="fp-busca" type="search" class="form-control form-control-sm" placeholder="Buscar por título ou observação" value="${Utils.esc(f.busca)}" aria-label="Buscar">
        <select id="fp-f-escola" class="form-select form-select-sm" aria-label="Escola">${App.opcoesEscolas(f.escola, 'Todas as escolas')}</select>
        <select id="fp-f-tema" class="form-select form-select-sm" aria-label="Tema">
          <option value="">Todos os temas</option>
          ${TEMAS.map(t => `<option value="${Utils.esc(t)}" ${t === f.tema ? 'selected' : ''}>${Utils.esc(t)}</option>`).join('')}
        </select>
        <select id="fp-f-ano" class="form-select form-select-sm" aria-label="Ano">
          <option value="">Todos os anos</option>
          ${anos().map(a => `<option value="${a}" ${a === f.ano ? 'selected' : ''}>${a}</option>`).join('')}
        </select>
      </div>
      <p class="small text-secondary" id="par-contagem"></p>
      <div id="par-lista"></div>`;

    const recarregar = () => render(view);
    const desenhar = () => {
      const lista = filtrar();
      view.querySelector('#par-contagem').textContent = cache.length ? `${lista.length} de ${cache.length}` : '';
      const area = view.querySelector('#par-lista');
      area.innerHTML = lista.length
        ? `<ul class="lista">${lista.map(itemHtml).join('')}</ul>`
        : Utils.vazio(cache.length ? 'Nada encontrado.' : 'Nenhum parecer ainda.', cache.length ? 'Ajuste a busca ou os filtros.' : 'Use “Novo parecer” para enviar o primeiro documento.');
      area.querySelectorAll('.item').forEach(li => {
        const p = cache.find(x => x.id === li.dataset.id);
        const corpo = li.querySelector('[data-acao="editar"]');
        const abrirEdicao = () => formulario(p, recarregar);
        corpo.addEventListener('click', abrirEdicao);
        corpo.addEventListener('keydown', e => { if (e.key === 'Enter') abrirEdicao(); });
        Drive.ligarBotoes(li, p);
      });
    };

    view.querySelector('#novo-par').onclick = () => formulario(null, recarregar);
    view.querySelector('#lote-par').onclick = () => LotePareceres.abrir(recarregar);

    // Arrastar arquivos para a tela abre a importação em lote já com eles
    // (atribuição direta, para não acumular handlers a cada render)
    const temArquivos = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const ativa = () => location.hash === '#pareceres';
    view.ondragover = e => { if (ativa() && temArquivos(e)) { e.preventDefault(); view.classList.add('arrastando'); } };
    view.ondragleave = e => { if (!e.relatedTarget || !view.contains(e.relatedTarget)) view.classList.remove('arrastando'); };
    view.ondrop = e => {
      view.classList.remove('arrastando');
      if (!ativa() || !temArquivos(e)) return;
      e.preventDefault();
      LotePareceres.abrir(recarregar, [...e.dataTransfer.files]);
    };

    view.querySelector('#fp-busca').oninput = e => { f.busca = e.target.value; desenhar(); };
    [['escola', '#fp-f-escola'], ['tema', '#fp-f-tema'], ['ano', '#fp-f-ano']].forEach(([k, sel]) => {
      view.querySelector(sel).onchange = e => { f[k] = e.target.value; desenhar(); };
    });
    desenhar();
  };

  return { render, existentes: () => cache, TEMAS };
})();
