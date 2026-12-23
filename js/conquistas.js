// Aviso de conquista concluída: escuta o evento 'conquistas:novas'
// disparado pelo API depois de gravar conquistas recém-merecidas no
// banco, e mostra um modal celebrativo discreto, dispensável. Como a
// conclusão fica persistida, o aviso aparece uma única vez por
// conquista, em qualquer aparelho.
const Conquistas = (() => {
  let fila = [];
  let mostrando = false;

  function esc(texto) {
    return (typeof Util !== 'undefined' && Util.escapeHTML)
      ? Util.escapeHTML(texto || '')
      : String(texto || '').replace(/[&<>"']/g, (c) => ({
          '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
  }

  function mostrar(novas, origem) {
    if (!Array.isArray(novas) || novas.length === 0) return;
    fila.push({ novas, origem: origem || 'acao' });
    processarFila();
  }

  function processarFila() {
    if (mostrando || fila.length === 0) return;
    mostrando = true;
    const { novas, origem } = fila.shift();

    const varias = novas.length > 1;
    const titulo = origem === 'abertura' && varias
      ? `Você já conquistou ${novas.length} novas conquistas!`
      : (varias ? `${novas.length} conquistas desbloqueadas!` : 'Conquista desbloqueada!');
    const subtitulo = origem === 'abertura' && varias
      ? 'Elas foram reconhecidas a partir do seu histórico de leitura.'
      : '';

    const itens = novas.map((c) => `
      <li class="conquista-aviso-item">
        <span class="conquista-aviso-icone"><i class="fas ${esc(c.icone || 'fa-trophy')}"></i></span>
        <span class="conquista-aviso-texto">
          <strong>${esc(c.nome)}</strong>
          <small>${esc(c.descricao)}</small>
        </span>
      </li>`).join('');

    let overlay = document.getElementById('conquista-aviso-overlay');
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.id = 'conquista-aviso-overlay';
    overlay.className = 'conquista-aviso-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', titulo);
    overlay.innerHTML = `
      <div class="conquista-aviso-cartao">
        <div class="conquista-aviso-trofeu"><i class="fas fa-trophy"></i></div>
        <h2>${esc(titulo)}</h2>
        ${subtitulo ? `<p class="conquista-aviso-subtitulo">${esc(subtitulo)}</p>` : ''}
        <ul class="conquista-aviso-lista">${itens}</ul>
        <div class="conquista-aviso-botoes">
          <button type="button" class="btn btn-outline-secondary" id="conquista-aviso-fechar">Continuar</button>
          <button type="button" class="btn btn-primary" id="conquista-aviso-ver">Ver conquistas</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const fechar = () => {
      overlay.remove();
      mostrando = false;
      processarFila();
    };
    overlay.querySelector('#conquista-aviso-fechar').addEventListener('click', fechar);
    overlay.querySelector('#conquista-aviso-ver').addEventListener('click', () => {
      fechar();
      if (typeof activatePageGlobal === 'function') activatePageGlobal('metas');
    });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) fechar(); });
    const btnFechar = overlay.querySelector('#conquista-aviso-fechar');
    if (btnFechar) btnFechar.focus();
  }

  // Na abertura do app (já logado), reconhece conquistas já merecidas
  // pelo histórico — inclusive as do catálogo novo — num resumo único,
  // sem enxurrada de avisos. Depois disso, só ações novas avisam.
  let aberturaVerificada = false;
  async function verificarAoAbrir() {
    if (aberturaVerificada) return;
    aberturaVerificada = true;
    try {
      await API.enviar({ acao: 'checkAchievements', origem: 'abertura' });
    } catch (e) {
      console.warn('Verificação inicial de conquistas falhou:', e);
    }
  }

  window.addEventListener('conquistas:novas', (e) => {
    const detalhe = e.detail || {};
    mostrar(detalhe.novas, detalhe.origem);
  });

  return { mostrar, verificarAoAbrir };
})();
