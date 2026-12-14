// Conta do supervisor: cadastro de quem foi convidado, "minhas escolas" e, para o administrador, convites.
const Conta = (() => {
  const sb = () => Db.client;
  const esc = t => Utils.esc(t);
  const norm = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  let perfil = null;       // { user_id, nome, papel, senha_definida, escolas_definidas, email }
  let viewAtual = null;

  const ehAdmin = () => perfil?.papel === 'admin';

  // ---------- Dados ----------
  const carregarPerfil = async () => {
    const { data: u, error: eu } = await sb().auth.getUser();
    if (eu || !u.user) throw eu ?? new Error('Sessão expirada. Entre novamente.');
    const { data, error } = await sb().from('perfis').select('*').eq('user_id', u.user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Seu perfil ainda não foi criado. Avise quem administra o sistema.');
    return { ...data, email: u.user.email };
  };

  const catalogo = async () => {
    const { data, error } = await sb().rpc('listar_catalogo_escolas');
    if (error) throw error;
    return data;
  };

  const minhasIds = async () => {
    const { data, error } = await sb().from('supervisor_escolas').select('escola_id').eq('user_id', perfil.user_id);
    if (error) throw error;
    return data.map(r => r.escola_id);
  };

  // Primeiro inclui as novas, depois tira as removidas (se algo falhar, nada se perde)
  const salvarEscolas = async ids => {
    const atuais = new Set(await minhasIds());
    const adicionar = ids.filter(id => !atuais.has(id));
    const remover = [...atuais].filter(id => !ids.includes(id));
    if (adicionar.length) {
      const { error } = await sb().from('supervisor_escolas').insert(adicionar.map(escola_id => ({ escola_id })));
      if (error) throw error;
    }
    if (remover.length) {
      const { error } = await sb().from('supervisor_escolas').delete().eq('user_id', perfil.user_id).in('escola_id', remover);
      if (error) throw error;
    }
  };

  // ---------- Seletor de escolas (usado no cadastro e na tela de conta) ----------
  const htmlSeletor = () => `
    <input type="search" class="form-control mb-2" data-busca placeholder="Buscar escola" aria-label="Buscar escola">
    <div class="esc-lista" data-lista></div>
    <p class="small text-secondary mt-2 mb-0" data-cont aria-live="polite"></p>`;

  const ligarSeletor = (raiz, itens, marcadas, aoMudar = () => {}) => {
    const sel = new Set(marcadas);
    const lista = raiz.querySelector('[data-lista]');
    const busca = raiz.querySelector('[data-busca]');
    const cont = raiz.querySelector('[data-cont]');
    const contar = () => { cont.textContent = `${sel.size} de ${itens.length} escolas selecionadas`; aoMudar(sel.size); };
    const desenhar = () => {
      const q = norm(busca.value);
      const vis = itens.filter(i => norm(i.nome).includes(q));
      lista.innerHTML = vis.map(i => `
        <label class="esc-op"><input type="checkbox" class="form-check-input" value="${i.id}" ${sel.has(i.id) ? 'checked' : ''}>
        <span>${esc(i.nome)}</span></label>`).join('') || '<p class="text-secondary small p-2 mb-0">Nenhuma escola encontrada.</p>';
      contar();
    };
    lista.addEventListener('change', e => {
      if (e.target.type !== 'checkbox') return;
      e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value);
      contar();
    });
    busca.addEventListener('input', desenhar);
    desenhar();
    return { ids: () => [...sel] };
  };

  // ---------- Cadastro de quem acabou de ser convidado ----------
  const abrirTela = html => {
    document.getElementById('login-view').hidden = true;
    document.getElementById('app-view').hidden = true;
    const v = document.getElementById('onboarding-view');
    v.hidden = false;
    v.innerHTML = html;
    window.scrollTo(0, 0);
    return v;
  };

  const telaSenha = p => new Promise(resolve => {
    const v = abrirTela(`
      <form class="onb-card" id="onb-senha" novalidate>
        <h1>Bem-vindo(a)</h1>
        <p class="text-secondary">Complete seu cadastro para começar a usar o sistema.</p>
        <label class="form-label" for="onb-nome">Seu nome</label>
        <input id="onb-nome" class="form-control mb-3" autocomplete="name" value="${esc(p.nome ?? '')}" required>
        <label class="form-label" for="onb-s1">Crie uma senha (mínimo de 8 caracteres)</label>
        <input id="onb-s1" type="password" class="form-control mb-3" autocomplete="new-password" minlength="8" required>
        <label class="form-label" for="onb-s2">Repita a senha</label>
        <input id="onb-s2" type="password" class="form-control mb-3" autocomplete="new-password" required>
        <p id="onb-erro" class="text-danger small" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary w-100" id="onb-ok">Continuar</button>
        <button type="button" class="btn btn-link w-100 mt-2" id="onb-sair">Sair</button>
      </form>`);
    v.querySelector('#onb-sair').onclick = () => Auth.sair();
    v.querySelector('#onb-senha').addEventListener('submit', async e => {
      e.preventDefault();
      const erro = v.querySelector('#onb-erro');
      const nome = v.querySelector('#onb-nome').value.trim();
      const s1 = v.querySelector('#onb-s1').value;
      const s2 = v.querySelector('#onb-s2').value;
      const aviso = !nome ? 'Informe o seu nome.' : s1.length < 8 ? 'A senha precisa ter ao menos 8 caracteres.' : s1 !== s2 ? 'As senhas não são iguais.' : '';
      erro.hidden = !aviso;
      erro.textContent = aviso;
      if (aviso) return;
      const btn = v.querySelector('#onb-ok');
      btn.disabled = true;
      try {
        const { error } = await sb().auth.updateUser({ password: s1 });
        if (error) throw error;
        const { error: e2 } = await sb().from('perfis').update({ nome, senha_definida: true }).eq('user_id', p.user_id);
        if (e2) throw e2;
        resolve({ ...p, nome, senha_definida: true });
      } catch (err) {
        erro.textContent = err.message;
        erro.hidden = false;
        btn.disabled = false;
      }
    });
  });

  const telaEscolas = p => new Promise(async resolve => {
    let itens;
    try { itens = await catalogo(); } catch (err) { Utils.erro(err); return; }
    const v = abrirTela(`
      <div class="onb-card">
        <h1>Suas escolas</h1>
        <p class="text-secondary">Marque as escolas que você supervisiona. Você poderá mudar isso depois, em Conta.</p>
        ${htmlSeletor()}
        <p id="onb-erro" class="text-danger small mt-2" role="alert" hidden></p>
        <button type="button" class="btn btn-primary w-100 mt-3" id="onb-ok" disabled>Concluir cadastro</button>
        <button type="button" class="btn btn-link w-100 mt-2" id="onb-sair">Sair</button>
      </div>`);
    const btn = v.querySelector('#onb-ok');
    const seletor = ligarSeletor(v, itens, [], n => { btn.disabled = n === 0; });
    v.querySelector('#onb-sair').onclick = () => Auth.sair();
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        perfil = p;                       // salvarEscolas usa o id do perfil
        await salvarEscolas(seletor.ids());
        const { error } = await sb().from('perfis').update({ escolas_definidas: true }).eq('user_id', p.user_id);
        if (error) throw error;
        resolve({ ...p, escolas_definidas: true });
      } catch (err) {
        const erro = v.querySelector('#onb-erro');
        erro.textContent = err.message;
        erro.hidden = false;
        btn.disabled = false;
      }
    };
  });

  // Chamado logo depois do login: conclui o cadastro de quem veio por convite
  const garantir = async () => {
    let p = await carregarPerfil();
    if (!p.senha_definida) p = await telaSenha(p);
    if (!p.escolas_definidas) p = await telaEscolas(p);
    perfil = p;
    const v = document.getElementById('onboarding-view');
    v.hidden = true;
    v.innerHTML = '';
  };

  // ---------- Tela de conta ----------
  const editarEscolas = async () => {
    try {
      const [itens, atuais] = await Promise.all([catalogo(), minhasIds()]);
      let seletor;
      const el = Modal.abrir({
        titulo: 'Minhas escolas',
        corpo: `${htmlSeletor()}<p class="small text-secondary mt-2 mb-0">Visitas, notas e tarefas já registradas continuam salvas. Se você tirar uma escola da lista, o nome dela deixa de aparecer nelas até você marcá-la de novo.</p>`,
        aoSalvar: async () => {
          const ids = seletor.ids();
          if (!ids.length) { Utils.toast('Escolha ao menos uma escola.', 'erro'); return false; }
          await salvarEscolas(ids);
          await App.recarregarEscolas();
          Utils.toast('Escolas atualizadas.');
          if (viewAtual) render(viewAtual);
        }
      });
      seletor = ligarSeletor(el, itens, atuais);
    } catch (e) { Utils.erro(e); }
  };

  const editarDados = () => {
    Modal.abrir({
      titulo: 'Meus dados',
      corpo: `
        <label class="form-label" for="cd-nome">Nome</label>
        <input id="cd-nome" class="form-control mb-3" value="${esc(perfil.nome ?? '')}" autocomplete="name">
        <label class="form-label" for="cd-s1">Nova senha (deixe em branco para manter)</label>
        <input id="cd-s1" type="password" class="form-control mb-3" autocomplete="new-password" minlength="8">
        <label class="form-label" for="cd-s2">Repita a nova senha</label>
        <input id="cd-s2" type="password" class="form-control" autocomplete="new-password">`,
      aoSalvar: async root => {
        const nome = root.querySelector('#cd-nome').value.trim();
        const s1 = root.querySelector('#cd-s1').value;
        const s2 = root.querySelector('#cd-s2').value;
        if (!nome) { Utils.toast('Informe o seu nome.', 'erro'); return false; }
        if (s1 && (s1.length < 8 || s1 !== s2)) { Utils.toast(s1.length < 8 ? 'A senha precisa ter ao menos 8 caracteres.' : 'As senhas não são iguais.', 'erro'); return false; }
        if (s1) { const { error } = await sb().auth.updateUser({ password: s1 }); if (error) throw error; }
        const { error } = await sb().from('perfis').update({ nome }).eq('user_id', perfil.user_id);
        if (error) throw error;
        perfil.nome = nome;
        Utils.toast('Dados salvos.');
        if (viewAtual) render(viewAtual);
      }
    });
  };

  // ---------- Convites (administrador) ----------
  const chamarConvites = async corpo => {
    const { data, error } = await sb().functions.invoke('convidar', { body: corpo });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j?.erro) msg = j.erro; } catch (_) {}
      if (/Failed to send|NetworkError|fetch/i.test(msg)) msg = 'A função "convidar" não respondeu. Confira se ela foi publicada no Supabase.';
      throw new Error(msg);
    }
    return data;
  };

  const statusEquipe = u => u.ativo ? ['chip-ok', 'Ativo'] : u.ultimo_acesso ? ['chip-tipo', 'Cadastro incompleto'] : ['chip-cancelado', 'Convite pendente'];

  const secaoEquipe = async el => {
    el.innerHTML = '<h2 class="secao">Equipe</h2><p class="text-secondary">Carregando…</p>';
    let equipe = [], falha = '';
    try { equipe = (await chamarConvites({ acao: 'listar' })).equipe; } catch (e) { falha = e.message; }
    el.innerHTML = `
      <h2 class="secao">Equipe</h2>
      <form id="conv-form" class="mb-3" novalidate>
        <label class="form-label" for="conv-email">Convidar um supervisor</label>
        <div class="d-flex gap-2 flex-wrap">
          <input id="conv-email" type="email" class="form-control" style="flex:2 1 220px" placeholder="E-mail" autocomplete="off" required>
          <input id="conv-nome" class="form-control" style="flex:1 1 140px" placeholder="Nome (opcional)" autocomplete="off">
          <button type="submit" class="btn btn-primary" id="conv-btn"><i class="bi bi-send"></i> Enviar convite</button>
        </div>
        <p class="small text-secondary mt-2 mb-0">A pessoa recebe um e-mail, cria a senha e escolhe as escolas que supervisiona.</p>
      </form>
      ${falha ? `<p class="text-danger small">${esc(falha)}</p>` : `
        <ul class="lista">${equipe.map(u => {
          const [cls, rot] = statusEquipe(u);
          return `<li class="item"><div class="item-corpo"><div class="item-titulo">${esc(u.nome || u.email)}${u.papel === 'admin' ? ' <span class="chip chip-tipo">Admin</span>' : ''}</div>
            <div class="item-meta"><span>${esc(u.email)}</span><span>${u.escolas} escola${u.escolas === 1 ? '' : 's'}</span><span class="chip ${cls}">${rot}</span></div></div></li>`;
        }).join('')}</ul>`}`;
    el.querySelector('#conv-form').addEventListener('submit', async e => {
      e.preventDefault();
      const email = el.querySelector('#conv-email').value.trim();
      const nome = el.querySelector('#conv-nome').value.trim();
      if (!email) return Utils.toast('Informe o e-mail.', 'erro');
      const btn = el.querySelector('#conv-btn');
      btn.disabled = true;
      try {
        await chamarConvites({ acao: 'convidar', email, nome, redirectTo: location.origin + location.pathname });
        Utils.toast('Convite enviado.');
        secaoEquipe(el);
      } catch (err) { Utils.erro(err); btn.disabled = false; }
    });
  };

  const render = async view => {
    viewAtual = view;
    if (!perfil) perfil = await carregarPerfil();
    const [itens, ids] = await Promise.all([catalogo(), minhasIds()]);
    const minhas = itens.filter(i => ids.includes(i.id));
    view.innerHTML = `
      <div class="cabecalho"><h1>Conta</h1></div>
      <p class="mb-1"><strong>${esc(perfil.nome || 'Sem nome')}</strong>${ehAdmin() ? ' <span class="chip chip-tipo">Administrador</span>' : ''}</p>
      <p class="text-secondary">${esc(perfil.email)}</p>
      <button class="btn btn-light mb-4" id="cta-dados"><i class="bi bi-pencil"></i> Alterar nome ou senha</button>

      <h2 class="secao">Minhas escolas (${minhas.length})</h2>
      <p class="small">${minhas.map(e => esc(e.nome)).join(' · ') || 'Nenhuma escola escolhida.'}</p>
      <button class="btn btn-light mb-4" id="cta-escolas"><i class="bi bi-building"></i> Alterar minhas escolas</button>
      <div id="cta-equipe"></div>`;
    view.querySelector('#cta-dados').onclick = editarDados;
    view.querySelector('#cta-escolas').onclick = editarEscolas;
    if (ehAdmin()) await secaoEquipe(view.querySelector('#cta-equipe'));
  };

  const limpar = () => { perfil = null; viewAtual = null; };

  return { garantir, render, ehAdmin, limpar };
})();
