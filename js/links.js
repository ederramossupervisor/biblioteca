const Links = (() => {
  let cache = [];

  const carregar = async () => {
    const { data, error } = await Db.client.from('links').select('*').order('categoria').order('titulo');
    if (error) throw error;
    return data;
  };

  const categorias = () => [...new Set(cache.map(l => l.categoria))];

  const formulario = (l, aoMudar) => {
    const novo = !l;
    const el = Modal.abrir({
      titulo: novo ? 'Novo link' : 'Editar link',
      corpo: `
        <form id="f-link" novalidate>
          <label class="form-label" for="fl-titulo">Nome</label>
          <input id="fl-titulo" name="titulo" class="form-control mb-3" required value="${Utils.esc(l?.titulo)}">
          <label class="form-label" for="fl-url">Endereço</label>
          <input id="fl-url" name="url" type="url" class="form-control mb-3" placeholder="https://" required value="${Utils.esc(l?.url)}">
          <label class="form-label" for="fl-cat">Categoria</label>
          <input id="fl-cat" name="categoria" class="form-control mb-3" list="cats-link" value="${Utils.esc(l?.categoria ?? '')}" placeholder="Ex.: Sistemas, Legislação">
          <datalist id="cats-link">${categorias().map(c => `<option value="${Utils.esc(c)}">`).join('')}</datalist>
          <label class="form-label" for="fl-desc">Descrição</label>
          <input id="fl-desc" name="descricao" class="form-control" value="${Utils.esc(l?.descricao)}">
        </form>`,
      aoSalvar: async root => {
        const f = root.querySelector('#f-link');
        if (!f.titulo.value.trim() || !f.url.value.trim()) { Utils.toast('Informe o nome e o endereço.', 'erro'); return false; }
        let url = f.url.value.trim();
        if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
        const dados = {
          titulo: f.titulo.value.trim(), url,
          categoria: f.categoria.value.trim() || 'Geral',
          descricao: f.descricao.value.trim() || null
        };
        const q = novo ? Db.client.from('links').insert(dados) : Db.client.from('links').update(dados).eq('id', l.id);
        const { error } = await q;
        if (error) throw error;
        Utils.toast(novo ? 'Link criado.' : 'Link atualizado.');
        aoMudar();
      },
      aoExcluir: novo ? null : async () => {
        const { error } = await Db.client.from('links').delete().eq('id', l.id);
        if (error) throw error;
        Utils.toast('Link excluído.');
        aoMudar();
      }
    });
    setTimeout(() => el.querySelector('#fl-titulo')?.focus(), 300);
  };

  const render = async box => {
    cache = await carregar();
    const grupos = cache.reduce((m, l) => ((m[l.categoria] ||= []).push(l), m), {});

    box.innerHTML = `
      <div class="barra-aba"><button class="btn btn-primary" id="novo-link"><i class="bi bi-plus-lg"></i> Novo link</button></div>
      ${cache.length ? Object.entries(grupos).map(([cat, ls]) => `
        <h2 class="secao">${Utils.esc(cat)} <span class="contagem">${ls.length}</span></h2>
        <ul class="lista">${ls.map(l => `
          <li class="item" data-id="${l.id}">
            <a class="item-corpo link-corpo" href="${Utils.esc(l.url)}" target="_blank" rel="noopener noreferrer">
              <div class="item-titulo">${Utils.esc(l.titulo)} <i class="bi bi-box-arrow-up-right"></i></div>
              ${l.descricao ? `<div class="item-meta"><span>${Utils.esc(l.descricao)}</span></div>` : ''}
            </a>
            <button class="btn btn-sm btn-light" data-acao="editar" aria-label="Editar ${Utils.esc(l.titulo)}"><i class="bi bi-pencil"></i></button>
          </li>`).join('')}</ul>`).join('')
        : Utils.vazio('Nenhum link ainda.', 'Use “Novo link” para guardar os sites que você acessa com frequência.')}`;

    const recarregar = () => render(box);
    box.querySelector('#novo-link').onclick = () => formulario(null, recarregar);
    box.querySelectorAll('[data-acao="editar"]').forEach(b => {
      b.onclick = () => formulario(cache.find(x => x.id === b.closest('.item').dataset.id), recarregar);
    });
  };

  return { render };
})();
