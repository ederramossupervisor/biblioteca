const Circuito = (() => {
  let aba = 'painel', etapaSel = null;

  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const db = t => Db.client.from(t);
  const carregar = async () => ok(await db('cronograma_etapas').select('*, cronograma_vts(*)').order('ano').order('ordem'))
    .map(e => ({ ...e, vts: e.cronograma_vts.sort((a, b) => a.ordem - b.ordem).map(v => ({ ...v, numero: v.ordem, tema: v.tematica })) }));
  const escolasAtivas = async () => ok(await db('escolas').select('*').eq('ativa', true).order('nome'));

  const aplica = (vt, esc) => !esc || vt.publico === 'todas' ||
    (vt.publico === 'tempo_integral' ? esc.tempo_integral : esc.prioritaria);

  // Etapa em andamento na data; fora dos períodos, a próxima (ou a última)
  const etapaDa = (etapas, data) =>
    etapas.find(e => data >= e.inicio && data <= e.fim) || etapas.find(e => e.inicio > data) || etapas.at(-1);

  // Preenche o <select> de VT do formulário da agenda
  const ligarSelect = async (form, atual) => {
    const sel = form.vt_id;
    try {
      const [etapas, escolas] = await Promise.all([carregar(), escolasAtivas()]);
      const montar = () => {
        const valor = sel.value;
        const data = form.data.value || Utils.hojeISO();
        const esc = escolas.find(e => e.id === form.escola_id.value);
        const doAno = etapas.filter(e => e.ano === Number(data.slice(0, 4)) || e.vts.some(v => v.id === atual));
        const sugerida = etapaDa(doAno, data);
        sel.innerHTML = '<option value="">Não é VT do Circuito</option>' +
          [sugerida, ...doAno.filter(e => e !== sugerida)].filter(Boolean).map(e =>
            `<optgroup label="${Utils.esc(e.nome)}${e === sugerida ? ' (pela data)' : ''}">${e.vts
              .filter(v => v.id === atual || aplica(v, esc))
              .map(v => `<option value="${v.id}">${Utils.esc(e.nome)} · VT ${v.numero} ${Utils.esc(v.tema)}</option>`).join('')}</optgroup>`).join('');
        sel.value = valor;
        if (sel.selectedIndex < 0) sel.value = '';
      };
      montar();
      form.data.addEventListener('change', montar);
      form.escola_id.addEventListener('change', montar);
    } catch (e) { Utils.erro(e); }
  };

  const visitasDe = async etapa => ok(await db('agendamentos').select('escola_id, vt_id, data')
    .eq('cancelado', false).in('vt_id', etapa.vts.map(v => v.id)).order('data'));

  const situacao = (etapa, vt, esc, visitas) => {
    if (!aplica(vt, esc)) return { chip: '', texto: '—' };
    const hoje = Utils.hojeISO();
    const vs = visitas.filter(v => v.vt_id === vt.id && v.escola_id === esc.id);
    const feita = vs.find(v => v.data < hoje);
    const marcada = vs.find(v => v.data >= hoje);
    const dm = d => Utils.fmtData(d).slice(0, 5);
    if (feita) return { chip: 'chip-ok', texto: `✓ ${dm(feita.data)}`, feita: true };
    if (marcada) return { chip: 'chip-tipo', texto: `Agendada ${dm(marcada.data)}` };
    return etapa.fim < hoje ? { chip: 'chip-cancelado', texto: 'Não feita' } : { chip: '', texto: 'Pendente' };
  };

  // Aviso da tela Hoje: etapa atual terminando em até 14 dias com VTs não realizadas
  const aviso = async () => {
    const hoje = Utils.hojeISO();
    const [etapas, escolas] = await Promise.all([carregar(), escolasAtivas()]);
    const et = etapas.find(e => hoje >= e.inicio && hoje <= e.fim);
    if (!et) return '';
    const dias = Math.round((Utils.paraData(et.fim) - Utils.paraData(hoje)) / 864e5);
    if (dias > 14) return '';
    const visitas = await visitasDe(et);
    const faltam = escolas.flatMap(s => et.vts.filter(v => aplica(v, s) && !situacao(et, v, s, visitas).feita)).length;
    return faltam ? `<p><a class="texto-alerta" href="#circuito"><i class="bi bi-flag"></i> ${Utils.esc(et.nome)} termina em ${dias} dia(s): ${faltam} VT(s) não realizadas</a></p>` : '';
  };

  const painel = async (el, etapas, escolas, view) => {
    const et = etapas.find(e => e.id === etapaSel) || etapaDa(etapas, Utils.hojeISO());
    const visitas = await visitasDe(et);
    const celulas = et.vts.map(v => escolas.map(s => ({ v, s, ...situacao(et, v, s, visitas) })));
    const validas = celulas.flat().filter(c => c.texto !== '—');
    el.innerHTML = `
      <select id="c-etapa" class="form-select mb-2" aria-label="Etapa">${etapas.map(e =>
        `<option value="${e.id}" ${e === et ? 'selected' : ''}>${e.ano} · ${Utils.esc(e.nome)}</option>`).join('')}</select>
      <p>${Utils.fmtData(et.inicio)} a ${Utils.fmtData(et.fim)} · <strong>${validas.filter(c => c.feita).length} de ${validas.length}</strong> realizadas</p>
      <div class="table-responsive"><table class="table align-middle small">
        <thead><tr><th>VT</th>${escolas.map(s => `<th>${Utils.esc(Utils.escolaCurta(s.nome))}</th>`).join('')}</tr></thead>
        <tbody>${et.vts.map((v, i) => `<tr><th><button type="button" class="btn btn-link p-0 text-start fw-bold" data-guia="${v.id}" aria-label="O que fazer na VT ${v.numero}: ${Utils.esc(v.tema)}">${v.numero}. ${Utils.esc(v.tema)} <i class="bi bi-info-circle"></i></button></th>${celulas[i].map(c =>
          `<td><span class="chip ${c.chip}">${c.texto}</span></td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>`;
    el.querySelectorAll('[data-guia]').forEach(b => b.onclick = () => { const v = et.vts.find(x => x.id === b.dataset.guia); Roteiro.guiaDaVt(et.nome, v.tema); });
    el.querySelector('#c-etapa').onchange = e => { etapaSel = e.target.value; render(view); };
  };

  const ajustes = (el, etapas, escolas, view) => {
    const ano = Math.max(...etapas.map(e => e.ano));
    const adm = Conta.ehAdmin();
    const bloq = adm ? '' : 'disabled';
    el.innerHTML = `
      <h2 class="secao">Escolas</h2>
      ${escolas.map(s => `<p><strong>${Utils.esc(Utils.escolaCurta(s.nome))}</strong><br>${[['tempo_integral', 'Tempo integral'], ['prioritaria', 'Prioritária']]
        .map(([c, r]) => `<label class="me-3"><input type="checkbox" class="form-check-input" data-escola="${s.id}" data-campo="${c}" ${s[c] ? 'checked' : ''}> ${r}</label>`).join('')}</p>`).join('')}
      <h2 class="secao">Datas das etapas</h2>
      ${etapas.map(e => `<div class="mb-2" data-etapa="${e.id}"><strong>${e.ano} · ${Utils.esc(e.nome)}</strong>
        <div class="d-flex gap-2"><input type="date" class="form-control" name="inicio" aria-label="Início" value="${e.inicio}" ${bloq}>
        <input type="date" class="form-control" name="fim" aria-label="Fim" value="${e.fim}" ${bloq}></div></div>`).join('')}
      ${adm ? `<button class="btn btn-light" id="c-novo">Criar ${ano + 1} a partir de ${ano}</button>` : '<p class="small text-secondary">As datas das etapas são definidas pela administração.</p>'}`;

    el.onchange = async ev => {
      const t = ev.target;
      try {
        if (t.dataset.escola) ok(await db('escolas').update({ [t.dataset.campo]: t.checked }).eq('id', t.dataset.escola));
        else {
          const box = t.closest('[data-etapa]');
          const [inicio, fim] = ['inicio', 'fim'].map(n => box.querySelector(`[name="${n}"]`).value);
          if (!inicio || !fim || fim < inicio) return Utils.toast('Confira as datas da etapa.', 'erro');
          ok(await db('cronograma_etapas').update({ inicio, fim }).eq('id', box.dataset.etapa));
        }
        Utils.toast('Salvo.');
      } catch (e) { Utils.erro(e); }
    };

    if (adm) el.querySelector('#c-novo').onclick = async ev => {
      ev.target.disabled = true;
      const mais1 = d => `${ano + 1}${d.slice(4)}`.replace('-02-29', '-02-28');
      try {
        const base = etapas.filter(e => e.ano === ano);
        const novas = ok(await db('cronograma_etapas').insert(base.map(e =>
          ({ ano: ano + 1, ordem: e.ordem, nome: e.nome, inicio: mais1(e.inicio), fim: mais1(e.fim) }))).select());
        ok(await db('cronograma_vts').insert(base.flatMap(e => e.vts.map(({ ordem, tematica, publico }) =>
          ({ etapa_id: novas.find(n => n.ordem === e.ordem).id, ordem, tematica, publico })))));
        Utils.toast(`${ano + 1} criado. Ajuste as datas.`);
        render(view);
      } catch (e) { Utils.erro(e); ev.target.disabled = false; }
    };
  };

  const render = async view => {
    const [etapas, escolas] = await Promise.all([carregar(), escolasAtivas()]);
    if (!etapas.length) { view.innerHTML = Utils.vazio('Cronograma vazio.', 'Nenhuma etapa cadastrada no Supabase.'); return; }
    view.innerHTML = `<div class="cabecalho"><h1>Circuito de Gestão</h1></div>
      <div class="abas">${[['painel', 'Acompanhamento'], ['ajustes', 'Cronograma e escolas']].map(([id, r]) =>
        `<button class="${aba === id ? 'ativa' : ''}" data-aba="${id}">${r}</button>`).join('')}</div><div id="c-corpo"></div>`;
    view.querySelectorAll('.abas button').forEach(b => b.onclick = () => { aba = b.dataset.aba; render(view); });
    await (aba === 'painel' ? painel : ajustes)(view.querySelector('#c-corpo'), etapas, escolas, view);
  };

  return { render, ligarSelect, aviso };
})();
