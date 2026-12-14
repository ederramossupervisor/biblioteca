const Biblioteca = (() => {
  const ABAS = {
    links:       { rotulo: 'Links',        modulo: Links },
    edocs:       { rotulo: 'E-Docs',       modulo: Edocs },
    legislacoes: { rotulo: 'Legislações',  modulo: Legislacoes },
    modelos:     { rotulo: 'Modelos',      modulo: Modelos }
  };
  let aba = 'links';

  const render = async view => {
    view.innerHTML = `
      <div class="cabecalho"><h1>Biblioteca</h1></div>
      <div class="abas" role="tablist">
        ${Object.entries(ABAS).map(([id, a]) =>
          `<button role="tab" class="${id === aba ? 'ativa' : ''}" data-aba="${id}" aria-selected="${id === aba}">${a.rotulo}</button>`).join('')}
      </div>
      <div id="aba-conteudo"><div class="carregando">Carregando…</div></div>`;

    view.querySelectorAll('.abas button').forEach(b => {
      b.onclick = () => { aba = b.dataset.aba; render(view); };
    });
    await ABAS[aba].modulo.render(view.querySelector('#aba-conteudo'));
  };

  return { render };
})();
