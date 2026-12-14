const Edocs = (() => {
  const TIPOS_BASE = ['Processo AEE', 'Cuidador', 'Calendário Letivo', 'Credenciamento Escolar'];
  const NOVO = '__novo__';
  let cache = [];
  const f = { busca: '', escola: '', tipo: '' };

  const carregar = async () => {
    const { data, error } = await Db.client.from('edocs').select('*, escolas(nome)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  };

  // Tipos padrão + os que você já criou
  const tipos = () => [...new Set([...TIPOS_BASE, ...cache.map(d => d.tipo)])];

  const filtrar = () => {
    const termo = f.busca.trim().toLowerCase();
    return cache.filter(d =>
      (!f.escola || d.escola_id === f.escola) &&
      (!f.tipo || d.tipo === f.tipo) &&
      (!termo || d.numero.toLowerCase().includes(termo) || (d.nome_arquivo || '').toLowerCase().includes(termo))
    );
  };

  const itemHtml = d => `
    <li class="item" data-id="${d.id}">
      <a class="item-corpo link-corpo" href="${Utils.esc(d.link)}" target="_blank" rel="noopener noreferrer">
        <div class="item-titulo">${Utils.esc(d.numero)} <i class="bi bi-box-arrow-up-right"></i></div>
        ${d.nome_arquivo ? `<div class="item-meta"><span><i class="bi bi-file-earmark-text"></i> ${Utils.esc(d.nome_arquivo)}</span></div>` : ''}
        <div class="item-meta">
          <span class="chip chip-tipo">${Utils.esc(d.tipo)}</span>
          <span>${Utils.esc(Utils.escolaCurta(d.escolas?.nome))}</span>
        </div>
      </a>
      <div class="acoes">
        <button class="btn btn-sm btn-light" data-acao="copiar" aria-label="Copiar número ${Utils.esc(d.numero)}" title="Copiar número"><i class="bi bi-clipboard"></i></button>
        <button class="btn btn-sm btn-light" data-acao="editar" aria-label="Editar ${Utils.esc(d.numero)}" title="Editar"><i class="bi bi-pencil"></i></button>
      </div>
    </li>`;

  const formulario = (d, aoMudar) => {
    const novo = !d;
    const el = Modal.abrir({
      titulo: novo ? 'Novo E-Docs' : 'Editar E-Docs',
      corpo: `
        <form id="f-edoc" novalidate>
          <label class="form-label" for="fe-escola">Escola</label>
          <select id="fe-escola" name="escola_id" class="form-select mb-3" required>${App.opcoesEscolas(d?.escola_id, 'Selecione a escola')}</select>

          <label class="form-label" for="fe-tipo">Tipo</label>
          <select id="fe-tipo" name="tipo" class="form-select mb-2" required>
            <option value="">Selecione o tipo</option>
            ${tipos().map(t => `<option value="${Utils.esc(t)}" ${t === d?.tipo ? 'selected' : ''}>${Utils.esc(t)}</option>`).join('')}
            <option value="${NOVO}">Novo tipo…</option>
          </select>
          <input id="fe-novo-tipo" name="novo_tipo" class="form-control mb-3" placeholder="Nome do novo tipo" hidden>

          <label class="form-label" for="fe-numero">Número do documento</label>
          <input id="fe-numero" name="numero" class="form-control mb-3" required value="${Utils.esc(d?.numero)}">

          <label class="form-label" for="fe-arquivo">Nome do arquivo <span class="text-muted">(opcional)</span></label>
          <input id="fe-arquivo" name="nome_arquivo" class="form-control mb-3" placeholder="Ex.: Parecer AEE - João.pdf" value="${Utils.esc(d?.nome_arquivo)}">

          <label class="form-label" for="fe-link">Link</label>
          <input id="fe-link" name="link" type="url" class="form-control" placeholder="https://" required value="${Utils.esc(d?.link)}">
        </form>`,
      aoSalvar: async root => {
        const form = root.querySelector('#f-edoc');
        const tipo = form.tipo.value === NOVO ? form.novo_tipo.value.trim() : form.tipo.value;
        if (!form.escola_id.value) { form.escola_id.focus(); Utils.toast('Selecione a escola.', 'erro'); return false; }
        if (!tipo) { (form.tipo.value === NOVO ? form.novo_tipo : form.tipo).focus(); Utils.toast('Informe o tipo.', 'erro'); return false; }
        if (!form.numero.value.trim()) { form.numero.focus(); Utils.toast('Informe o número do documento.', 'erro'); return false; }
        if (!form.link.value.trim()) { form.link.focus(); Utils.toast('Informe o link.', 'erro'); return false; }
        let link = form.link.value.trim();
        if (!/^https?:\/\//i.test(link)) link = `https://${link}`;
        const dados = { escola_id: form.escola_id.value, tipo, numero: form.numero.value.trim(), nome_arquivo: form.nome_arquivo.value.trim() || null, link };
        const { error } = novo
          ? await Db.client.from('edocs').insert(dados)
          : await Db.client.from('edocs').update(dados).eq('id', d.id);
        if (error) throw error;
        Utils.toast(novo ? 'E-Docs salvo.' : 'E-Docs atualizado.');
        aoMudar();
      },
      aoExcluir: novo ? null : async () => {
        const { error } = await Db.client.from('edocs').delete().eq('id', d.id);
        if (error) throw error;
        Utils.toast('E-Docs excluído.');
        aoMudar();
      }
    });

    const selTipo = el.querySelector('#fe-tipo');
    const campoNovo = el.querySelector('#fe-novo-tipo');
    selTipo.addEventListener('change', () => {
      campoNovo.hidden = selTipo.value !== NOVO;
      if (!campoNovo.hidden) campoNovo.focus();
    });
    setTimeout(() => el.querySelector('#fe-escola')?.focus(), 300);
  };

  const render = async box => {
    cache = await carregar();
    box.innerHTML = `
      <div class="barra-aba"><button class="btn btn-primary" id="novo-edoc"><i class="bi bi-plus-lg"></i> Novo E-Docs</button></div>
      <div class="filtros">
        <input id="fe-busca" type="search" class="form-control form-control-sm" placeholder="Buscar por número ou nome do arquivo" value="${Utils.esc(f.busca)}" aria-label="Buscar por número ou nome do arquivo">
        <select id="fe-f-escola" class="form-select form-select-sm" aria-label="Escola">${App.opcoesEscolas(f.escola, 'Todas as escolas')}</select>
        <select id="fe-f-tipo" class="form-select form-select-sm" aria-label="Tipo">
          <option value="">Todos os tipos</option>
          ${tipos().map(t => `<option value="${Utils.esc(t)}" ${t === f.tipo ? 'selected' : ''}>${Utils.esc(t)}</option>`).join('')}
        </select>
      </div>
      <div id="edoc-lista"></div>`;

    const recarregar = () => render(box);
    const desenhar = () => {
      const lista = filtrar();
      const area = box.querySelector('#edoc-lista');
      area.innerHTML = lista.length
        ? `<ul class="lista">${lista.map(itemHtml).join('')}</ul>`
        : Utils.vazio(cache.length ? 'Nada encontrado.' : 'Nenhum E-Docs ainda.', cache.length ? 'Ajuste a busca ou os filtros.' : 'Use “Novo E-Docs” para guardar o link e o número de um processo.');
      area.querySelectorAll('.item').forEach(li => {
        const d = cache.find(x => x.id === li.dataset.id);
        li.querySelector('[data-acao="editar"]').onclick = () => formulario(d, recarregar);
        li.querySelector('[data-acao="copiar"]').onclick = async () => {
          try { await navigator.clipboard.writeText(d.numero); Utils.toast('Número copiado.'); }
          catch { Utils.toast('Não foi possível copiar.', 'erro'); }
        };
      });
    };

    box.querySelector('#novo-edoc').onclick = () => formulario(null, recarregar);
    box.querySelector('#fe-busca').oninput = e => { f.busca = e.target.value; desenhar(); };
    box.querySelector('#fe-f-escola').onchange = e => { f.escola = e.target.value; desenhar(); };
    box.querySelector('#fe-f-tipo').onchange = e => { f.tipo = e.target.value; desenhar(); };
    desenhar();
  };

  return { render };
})();
