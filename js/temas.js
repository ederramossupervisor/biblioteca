// Temas completos da calixteca (02/01/2027): cores, fontes, formas,
// badges e texturas — ver css/temas.css. A escolha fica salva por
// usuário em `configuracoes` (chave temaCompleto), com cópia local
// (preferência separada por conta) para aplicar sem flash ao abrir.
// Tema padrão de quem nunca escolheu: 'atual' (o de sempre, com o
// claro/escuro que já existia).
const Temas = (() => {
  const LISTA = [
    { id: 'atual', nome: 'Atual', escuro: null, corBarra: '#46543F' },
    { id: 'biblioteca', nome: 'Biblioteca antiga', escuro: true, corBarra: '#241811' },
    { id: 'papel', nome: 'Papel e tinta', escuro: false, corBarra: '#F4ECD9' },
    { id: 'meia-noite', nome: 'Meia-noite', escuro: true, corBarra: '#0B1226' },
    { id: 'mar', nome: 'Mar e sal', escuro: true, corBarra: '#0E2E35' },
    { id: 'sertao', nome: 'Sertão', escuro: false, corBarra: '#F6E7C6' },
    { id: 'jardim', nome: 'Jardim', escuro: false, corBarra: '#F2F6E7' },
    { id: 'noir', nome: 'Noir', escuro: true, corBarra: '#101010' },
    { id: 'cordel', nome: 'Cordel', escuro: false, corBarra: '#F3E2B8' },
    { id: 'ficcao', nome: 'Ficção científica antiga', escuro: true, corBarra: '#0B2B33' },
    { id: 'vitral', nome: 'Vitral', escuro: true, corBarra: '#1D1030' },
    { id: 'cafe', nome: 'Café', escuro: false, corBarra: '#F6EBDD' },
    { id: 'outono', nome: 'Outono', escuro: false, corBarra: '#F7E8D2' },
    { id: 'aurora', nome: 'Aurora', escuro: false, corBarra: '#FFF1E6' }
  ];
  // Paleta dos cartazes desenhados em canvas (vídeo da retrospectiva).
  const POSTER = {
    atual: { fundoTopo: '#46543F', fundoBase: '#2B2721', texto: '#FFFEFB', textoSuave: '#E7EBE3', textoFraco: '#C9D2C2', dourado: '#E3B341', cartao: 'rgba(255,254,251,0.09)', borda: 'rgba(255,254,251,0.16)', fonteTitulo: "Georgia, serif", fonteTexto: "system-ui, sans-serif" },
    biblioteca: { fundoTopo: '#4A3319', fundoBase: '#241811', texto: '#FBF3DC', textoSuave: '#F1E4C8', textoFraco: '#D8C39A', dourado: '#E7C766', cartao: 'rgba(255,240,205,0.07)', borda: 'rgba(201,162,39,0.5)', fonteTitulo: "'Cormorant Garamond', Georgia, serif", fonteTexto: "'Lora', Georgia, serif" },
    papel: { fundoTopo: '#F9F1DE', fundoBase: '#F1E6CC', texto: '#211C15', textoSuave: '#3A332A', textoFraco: '#5F5546', dourado: '#A63D2A', cartao: 'rgba(255,253,244,0.75)', borda: 'rgba(33,28,21,0.55)', fonteTitulo: "'Special Elite', 'Courier Prime', monospace", fonteTexto: "system-ui, sans-serif" },
    'meia-noite': { fundoTopo: '#16213F', fundoBase: '#0B1226', texto: '#FFFFFF', textoSuave: '#EAF0FF', textoFraco: '#B9C8E8', dourado: '#FFD479', cartao: 'rgba(27,42,74,0.55)', borda: 'rgba(143,183,255,0.35)', fonteTitulo: "'Montserrat', system-ui, sans-serif", fonteTexto: "'Nunito', system-ui, sans-serif" },
    mar: { fundoTopo: '#17424B', fundoBase: '#0E2E35', texto: '#FBF3DC', textoSuave: '#F2E8D5', textoFraco: '#CFE0D8', dourado: '#EBC987', cartao: 'rgba(242,232,213,0.07)', borda: 'rgba(217,179,106,0.55)', fonteTitulo: "'IM Fell English', Georgia, serif", fonteTexto: "'Lora', Georgia, serif" },
    sertao: { fundoTopo: '#F8EBCB', fundoBase: '#EFD9AC', texto: '#3B2413', textoSuave: '#4A2E18', textoFraco: '#6E5133', dourado: '#9A4A1F', cartao: 'rgba(252,242,218,0.8)', borda: 'rgba(154,74,31,0.6)', fonteTitulo: "'Rye', Georgia, serif", fonteTexto: "'Vollkorn', Georgia, serif" },
    jardim: { fundoTopo: '#F6F9EC', fundoBase: '#E8F0D8', texto: '#24351F', textoSuave: '#33482B', textoFraco: '#55684C', dourado: '#4E7A3A', cartao: 'rgba(252,254,246,0.85)', borda: 'rgba(127,163,95,0.55)', fonteTitulo: "'Marcellus', Georgia, serif", fonteTexto: "'Nunito', system-ui, sans-serif" },
    noir: { fundoTopo: '#262626', fundoBase: '#101010', texto: '#FFFFFF', textoSuave: '#F2F0EA', textoFraco: '#C9C4B8', dourado: '#E88A8A', cartao: 'rgba(30,30,30,0.85)', borda: 'rgba(232,227,216,0.7)', fonteTitulo: "'Oswald', system-ui, sans-serif", fonteTexto: "system-ui, sans-serif" },
    cordel: { fundoTopo: '#F7E8C4', fundoBase: '#EFD9A8', texto: '#1E1608', textoSuave: '#33270F', textoFraco: '#5C4A26', dourado: '#B3401E', cartao: 'rgba(251,240,210,0.85)', borda: 'rgba(30,22,8,0.8)', fonteTitulo: "'Alfa Slab One', Georgia, serif", fonteTexto: "'Vollkorn', Georgia, serif" },
    ficcao: { fundoTopo: '#12414C', fundoBase: '#0B2B33', texto: '#FFF6E3', textoSuave: '#FFF3DC', textoFraco: '#BFE3DE', dourado: '#FF9E45', cartao: 'rgba(16,58,68,0.75)', borda: 'rgba(55,208,196,0.55)', fonteTitulo: "'Audiowide', system-ui, sans-serif", fonteTexto: "'Space Grotesk', system-ui, sans-serif" },
    vitral: { fundoTopo: '#3A1C5C', fundoBase: '#1D1030', texto: '#FBF3DC', textoSuave: '#F6EAD2', textoFraco: '#D8C7E8', dourado: '#E3B341', cartao: 'rgba(42,23,69,0.75)', borda: 'rgba(227,179,65,0.6)', fonteTitulo: "'Pirata One', Georgia, serif", fonteTexto: "'Lora', Georgia, serif" },
    cafe: { fundoTopo: '#FBF1E2', fundoBase: '#F1E0C8', texto: '#3A2415', textoSuave: '#4A2F1B', textoFraco: '#7A5A40', dourado: '#A66A33', cartao: 'rgba(255,249,240,0.88)', borda: 'rgba(166,106,51,0.55)', fonteTitulo: "'Quicksand', system-ui, sans-serif", fonteTexto: "'Nunito', system-ui, sans-serif" },
    outono: { fundoTopo: '#FBEED6', fundoBase: '#F3DDB8', texto: '#40260F', textoSuave: '#523214', textoFraco: '#7A5636', dourado: '#A64B1F', cartao: 'rgba(253,243,226,0.88)', borda: 'rgba(166,75,31,0.55)', fonteTitulo: "'Fraunces', Georgia, serif", fonteTexto: "'Lora', Georgia, serif" },
    aurora: { fundoTopo: '#FFE9D6', fundoBase: '#FFD9DC', texto: '#4A2430', textoSuave: '#5C3040', textoFraco: '#8A5A66', dourado: '#C24355', cartao: 'rgba(255,251,246,0.88)', borda: 'rgba(217,93,106,0.5)', fonteTitulo: "'Comfortaa', system-ui, sans-serif", fonteTexto: "'Nunito', system-ui, sans-serif" }
  };

  function valido(id) { return LISTA.some((t) => t.id === id); }
  function atual() {
    const id = document.documentElement.dataset.tema;
    return valido(id) ? id : 'atual';
  }
  function poster() { return POSTER[atual()] || POSTER.atual; }

  function aplicar(id) {
    if (!valido(id)) id = 'atual';
    const tema = LISTA.find((t) => t.id === id);
    document.documentElement.dataset.tema = id;
    if (document.body) {
      if (id === 'atual') {
        // Volta ao claro/escuro que a pessoa já tinha escolhido.
        let escuro = false;
        try { escuro = !!(typeof Util !== 'undefined' && Util.getPreference('darkMode', false)); } catch (e) { /* sem Util ainda */ }
        document.body.classList.toggle('dark-mode', escuro);
        document.body.classList.toggle('light-mode', !escuro);
      } else {
        document.body.classList.toggle('dark-mode', !!tema.escuro);
        document.body.classList.toggle('light-mode', !tema.escuro);
        // A cor primária manual/sazonal é do tema Atual; nos outros,
        // quem manda é a paleta do tema.
        document.documentElement.style.removeProperty('--primary');
      }
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', tema.corBarra);
    document.querySelectorAll('[data-tema-opcao]').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.temaOpcao === id ? 'true' : 'false');
    });
    // Gráficos (Chart.js) herdam a cor do texto do tema.
    try {
      if (typeof Chart !== 'undefined' && document.body) {
        const cor = getComputedStyle(document.body).getPropertyValue('--text-secondary').trim();
        if (cor) Chart.defaults.color = cor;
      }
    } catch (e) { /* gráfico é opcional */ }
    window.dispatchEvent(new CustomEvent('calixteca:tema-alterado', {
      detail: { tema: id, escuro: document.body ? document.body.classList.contains('dark-mode') : !!tema.escuro }
    }));
    return id;
  }

  async function escolher(id) {
    aplicar(id);
    try { Util.setPreference('temaCompleto', id); } catch (e) { /* local é cache */ }
    try {
      await API.enviar({ acao: 'saveConfig', chave: 'temaCompleto', valor: id });
      const status = document.getElementById('temas-status');
      if (status) status.textContent = 'Tema salvo na sua conta.';
    } catch (e) {
      const status = document.getElementById('temas-status');
      if (status) status.textContent = 'Tema aplicado neste aparelho; salvar na conta falhou agora.';
    }
  }

  // Ao abrir: cópia local já foi aplicada pelo script no <head> (sem
  // flash). Aqui a conta manda: se ela tem um tema, ele prevalece;
  // se nunca escolheu e há escolha local, ela sobe para a conta.
  async function sincronizarConta() {
    try {
      const config = await API.enviar({ acao: 'getConfigs' });
      if (!config || config.erro) return;
      if (valido(config.temaCompleto)) {
        if (config.temaCompleto !== atual()) aplicar(config.temaCompleto);
        try { Util.setPreference('temaCompleto', config.temaCompleto); } catch (e) { /* ignora */ }
      } else if (atual() !== 'atual') {
        await API.enviar({ acao: 'saveConfig', chave: 'temaCompleto', valor: atual() });
      }
    } catch (e) { /* offline: vale a cópia local */ }
  }

  function ligarSeletor() {
    document.querySelectorAll('[data-tema-opcao]').forEach((btn) => {
      if (btn.dataset.temaLigado) return;
      btn.dataset.temaLigado = '1';
      btn.addEventListener('click', () => escolher(btn.dataset.temaOpcao));
    });
    aplicar(atual()); // marca o aria-pressed certo
  }

  // Aplica já a cópia local (o <head> já pôs o data-tema; aqui entram
  // body/meta/seletor) e sincroniza com a conta quando o app abrir.
  try {
    const salvo = (typeof Util !== 'undefined') ? Util.getPreference('temaCompleto', null) : null;
    aplicar(valido(salvo) ? salvo : atual());
  } catch (e) { aplicar(atual()); }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ligarSeletor);
  } else {
    ligarSeletor();
  }

  return { LISTA, atual, aplicar, escolher, sincronizarConta, poster };
})();
