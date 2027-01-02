// Retrospectiva de leitura — cartaz do ano para postar e vídeo animado.
// Mostra o resumo de um ano (o corrente por padrão, ou outro no seletor),
// com capas dos finalizados, destaques, ritmo e conquistas, usando a ação
// 'resumoAno' do backend (contagem colapsada por obra/ciclo).
// Formatos de imagem: cartaz 4:5 (1080×1350), feed 1:1 (1080×1080) e
// stories 9:16 (1080×1920). O cartaz é desenhado em 540px de largura e
// renderizado em escala 2; a prévia no modal é o mesmo cartaz reduzido.
// O vídeo (escolha do Eder em 27/12/2026) é um modo adicional no mesmo
// modal: sequência de cenas estilo Wrapped desenhada num canvas
// 1080×1920 — a prévia reproduzível é o mesmo desenho que o
// MediaRecorder grava, então prévia e arquivo são idênticos.
// A retrospectiva do mês (autorizada em 27/12/2026, para postar todo
// mês nos stories) reusa o mesmo modal e o mesmo pipeline de vídeo,
// com cenas próprias e o livro atual com progresso; o cartaz segue
// sendo só do ano.
const Retrospectiva = (() => {
  const FORMATOS = {
    cartaz: { rotulo: 'Cartaz 4:5', largura: 540, altura: 675 },
    feed: { rotulo: 'Feed 1:1', largura: 540, altura: 540 },
    stories: { rotulo: 'Stories 9:16', largura: 540, altura: 960 }
  };
  let anoAtualSelecionado = new Date().getFullYear();
  let periodoAtual = 'ano'; // 'ano' ou 'mes'
  let mesSelecionado = null; // { ano, mes } com mes de 1 a 12
  let formatoAtual = 'cartaz';
  let modoAtual = 'cartaz'; // 'cartaz' (imagem) ou 'video' (animado)
  let resumoAtual = null;
  let nomeAtual = ''; // nome no cartaz/vídeo (editável no modal, lembrado no aparelho)
  let citacaoIdAtual = null; // citação favorita escolhida p/ o ano (lembrada no aparelho)
  const cacheCapasProxy = new Map(); // url -> dataUrl (ou null)
  const cacheImagensVideo = new Map(); // url da capa -> HTMLImageElement (ou null)
  const estadoVideo = {
    cenas: [], tempo: 0, tocando: false, gravando: false,
    inicioRelogio: 0, tempoBase: 0, raf: 0, logo: null, ultimoSegundoGravacao: -1,
    inicioGravacao: 0, totalGravacao: 0, motivoCancelamento: ''
  };

  function init() {
    const btn = document.getElementById('btn-ver-retrospectiva');
    if (!btn) return;
    btn.addEventListener('click', () => abrir('ano'));
    const btnMes = document.getElementById('btn-ver-retrospectiva-mes');
    if (btnMes) btnMes.addEventListener('click', () => abrir('mes'));

    const select = document.getElementById('retrospectiva-ano-select');
    if (select) {
      popularSeletorDeAnos(select);
      select.addEventListener('change', () => {
        anoAtualSelecionado = Number(select.value);
        carregar();
      });
    }
    const inputMes = document.getElementById('retrospectiva-mes-input');
    if (inputMes) {
      inputMes.addEventListener('change', () => {
        const escolhido = parseMesInput(inputMes.value);
        if (!escolhido) return;
        mesSelecionado = escolhido;
        carregar();
      });
    }
    const btnBaixar = document.getElementById('btn-baixar-retrospectiva');
    if (btnBaixar) btnBaixar.addEventListener('click', () => {
      if (modoAtual === 'video') gerarVideo('baixar'); else gerarImagem('baixar');
    });
    const btnCompartilhar = document.getElementById('btn-compartilhar-retrospectiva');
    if (btnCompartilhar) btnCompartilhar.addEventListener('click', () => {
      if (modoAtual === 'video') gerarVideo('compartilhar'); else gerarImagem('compartilhar');
    });
    const modalEl = document.getElementById('modal-retrospectiva');
    if (modalEl) modalEl.addEventListener('hidden.bs.modal', () => pararVideo());
    window.addEventListener('resize', ajustarPrevia);

    console.log('✅ Módulo Retrospectiva pronto.');
  }

  function popularSeletorDeAnos(select) {
    const anoCorrente = new Date().getFullYear();
    const PRIMEIRO_ANO_APP = 2024; // ajuste aqui se sua conta for mais antiga
    const anoMaisAntigo = Math.min(PRIMEIRO_ANO_APP, anoCorrente);
    select.innerHTML = '';
    for (let ano = anoCorrente; ano >= anoMaisAntigo; ano--) {
      const opt = document.createElement('option');
      opt.value = ano;
      opt.textContent = ano;
      select.appendChild(opt);
    }
    select.value = anoCorrente;
  }

  // Mês recém-fechado: no início de janeiro, dezembro do ano anterior.
  function mesAnteriorPadrao(hoje) {
    const d = hoje || new Date();
    return d.getMonth() === 0
      ? { ano: d.getFullYear() - 1, mes: 12 }
      : { ano: d.getFullYear(), mes: d.getMonth() };
  }
  function valorMesInput(sel) {
    return sel.ano + '-' + String(sel.mes).padStart(2, '0');
  }
  function parseMesInput(valor) {
    const m = String(valor || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return null;
    const ano = Number(m[1]), mes = Number(m[2]);
    if (mes < 1 || mes > 12) return null;
    const hoje = new Date();
    // Nunca mês futuro: trava no mês corrente.
    if (ano > hoje.getFullYear() || (ano === hoje.getFullYear() && mes > hoje.getMonth() + 1)) {
      return { ano: hoje.getFullYear(), mes: hoje.getMonth() + 1 };
    }
    return { ano, mes };
  }
  function atualizarCabecalhoModal() {
    const titulo = document.getElementById('modalRetrospectivaLabel');
    if (titulo) {
      titulo.innerHTML = '<i class="fas fa-star me-2"></i>' +
        (periodoAtual === 'mes' ? 'Retrospectiva do mês' : 'Retrospectiva do ano');
    }
    const selectAno = document.getElementById('retrospectiva-ano-select');
    if (selectAno) selectAno.hidden = periodoAtual === 'mes';
    const inputMes = document.getElementById('retrospectiva-mes-input');
    if (inputMes) inputMes.hidden = periodoAtual !== 'mes';
  }

  async function abrir(periodo) {
    const modalEl = document.getElementById('modal-retrospectiva');
    if (!modalEl || typeof bootstrap === 'undefined') return;
    periodoAtual = periodo === 'mes' ? 'mes' : 'ano';
    const modal = new bootstrap.Modal(modalEl);
    modal.show();

    if (periodoAtual === 'mes') {
      modoAtual = 'video'; // o mês é vídeo para stories, sem cartaz
      mesSelecionado = mesAnteriorPadrao();
      const inputMes = document.getElementById('retrospectiva-mes-input');
      if (inputMes) {
        const hoje = new Date();
        inputMes.max = valorMesInput({ ano: hoje.getFullYear(), mes: hoje.getMonth() + 1 });
        inputMes.min = '2024-01';
        inputMes.value = valorMesInput(mesSelecionado);
      }
    } else {
      anoAtualSelecionado = new Date().getFullYear();
      const select = document.getElementById('retrospectiva-ano-select');
      if (select) select.value = anoAtualSelecionado;
    }
    atualizarCabecalhoModal();
    await carregar();
  }

  async function carregar() {
    pararVideo();
    const corpo = document.getElementById('retrospectiva-corpo');
    corpo.innerHTML = '<div class="text-center py-5"><span class="spinner-border" role="status"></span></div>';
    definirBotoesAtivos(false);
    atualizarCabecalhoModal();
    try {
      const dados = periodoAtual === 'mes'
        ? { acao: 'resumoMes', ano: mesSelecionado.ano, mes: mesSelecionado.mes }
        : { acao: 'resumoAno', ano: anoAtualSelecionado };
      const resumo = await API.enviar(dados);
      if (!resumo || resumo.erro) throw new Error('Resposta inválida da API');
      resumoAtual = resumo;
      citacaoIdAtual = null; // a escolha é lembrada por período
      carregarCitacaoEscolhida(resumo);
      renderizar(resumo);
    } catch (e) {
      console.warn('Falha ao montar retrospectiva:', e);
      resumoAtual = null;
      corpo.innerHTML = '<p class="text-danger text-center py-4">Não foi possível montar a retrospectiva agora. Verifique sua conexão e tente de novo.</p>';
    }
  }

  function definirBotoesAtivos(ativo) {
    // No modo vídeo sem MediaRecorder, baixar/compartilhar vídeo não
    // funciona — os botões desligam e resta baixar os cartões-imagem.
    const videoIndisponivel = modoAtual === 'video' && !formatoVideoAtual();
    ['btn-baixar-retrospectiva', 'btn-compartilhar-retrospectiva'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = !ativo || videoIndisponivel || estadoVideo.gravando;
    });
    atualizarRotulosRodape();
  }

  function atualizarRotulosRodape() {
    if (estadoVideo.gravando) return; // o botão mostra o progresso
    const baixar = document.getElementById('btn-baixar-retrospectiva');
    if (baixar) {
      baixar.innerHTML = '<i class="fas fa-download"></i> ' +
        (modoAtual === 'video' ? 'Baixar vídeo' : 'Baixar imagem');
    }
    const compartilhar = document.getElementById('btn-compartilhar-retrospectiva');
    if (compartilhar) compartilhar.innerHTML = '<i class="fas fa-share-alt"></i> Compartilhar';
  }

  const esc = (v) => Util.escapeHTML(v === null || v === undefined ? '' : String(v));
  // Títulos/autores podem vir com espaço sobrando no cadastro; sem limpar,
  // sai “O Conde de Monte Cristo ” com espaço antes da aspa de fechamento.
  const limpo = (v) => String(v === null || v === undefined ? '' : v).trim().replace(/\s+/g, ' ');
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('pt-BR');
  const fmt1 = (n) => (Number(n) || 0).toFixed(1).replace('.', ',');
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  // Empate no topo (autores/gêneros do ano): todos os empatados
  // aparecem, não só o primeiro da lista (pedido do Eder em 27/12/2026).
  function nomesDoTopo(top) {
    if (!top) return [];
    const nomes = Array.isArray(top.empatados) && top.empatados.length
      ? top.empatados : [top.nome];
    return nomes.map(limpo).filter(Boolean);
  }
  function juntarNomes(nomes) {
    if (nomes.length <= 1) return nomes[0] || '';
    return nomes.slice(0, -1).join(', ') + ' e ' + nomes[nomes.length - 1];
  }
  function detalheTopo(top) {
    const n = top ? top.count : 0;
    const livros = n + (n === 1 ? ' livro' : ' livros');
    return nomesDoTopo(top).length > 1 ? livros + ' cada' : livros;
  }

  // Citação favorita do vídeo: escolhida por ele entre as citações que
  // anotou, lembrada no aparelho por período. Sem escolha (ou citação
  // apagada depois), a cena simplesmente não entra.
  function chaveCitacao(resumo) {
    if (resumo && resumo.periodo === 'mes') {
      return 'retro-citacao-favorita-' + resumo.ano + '-' +
        String(resumo.mes).padStart(2, '0');
    }
    return 'retro-citacao-favorita-' + (resumo ? resumo.ano : anoAtualSelecionado);
  }
  function carregarCitacaoEscolhida(resumo) {
    try { citacaoIdAtual = localStorage.getItem(chaveCitacao(resumo)) || null; }
    catch (e) { citacaoIdAtual = null; }
    return citacaoIdAtual;
  }
  function salvarCitacaoEscolhida(resumo, id) {
    citacaoIdAtual = id || null;
    try {
      if (id) localStorage.setItem(chaveCitacao(resumo), id);
      else localStorage.removeItem(chaveCitacao(resumo));
    } catch (e) { /* sem memória local, vale só nesta abertura */ }
  }
  function citacaoEscolhida(resumo) {
    if (!resumo || !Array.isArray(resumo.citacoes)) return null;
    if (citacaoIdAtual === null) carregarCitacaoEscolhida(resumo);
    if (!citacaoIdAtual) return null;
    return resumo.citacoes.find((c) => String(c.id) === String(citacaoIdAtual)) || null;
  }
  // Ritmo do vídeo: Eder pediu cenas mais devagar para dar tempo de
  // conferir (31/12/2026). As durações-base das cenas são multiplicadas
  // por este fator; a citação tem teto para não ficar arrastada.
  const FATOR_RITMO_VIDEO = 1.45;
  // Um story do Instagram comporta até 60s num único clipe; acima
  // disso, ele divide o vídeo. A retrospectiva usa 59,9s no total
  // para ocupar o story inteiro sem correr o risco de passar de 60s
  // por arredondamento da gravação/metadados.
  const DURACAO_TOTAL_VIDEO_STORY = 59.9;
  function duracaoCena(base, teto) {
    const duracao = Math.round(base * FATOR_RITMO_VIDEO * 10) / 10;
    return teto ? Math.min(teto, duracao) : duracao;
  }
  // Reescala todas as cenas proporcionalmente para o total fechar em
  // 59,9s, qualquer que seja a quantidade de cenas que os dados
  // sustentam. A distribuição em centésimos evita erro de soma por
  // ponto flutuante: o total é sempre exatamente o alvo.
  function ajustarDuracaoTotalStory(cenas) {
    if (!Array.isArray(cenas) || !cenas.length) return cenas;
    const totalBase = cenas.reduce((soma, cena) => soma + cena.duracao, 0);
    if (!(totalBase > 0)) return cenas;
    const alvoCentesimos = Math.round(DURACAO_TOTAL_VIDEO_STORY * 100);
    const partes = cenas.map((cena, indice) => {
      const exato = (cena.duracao / totalBase) * alvoCentesimos;
      return { indice, centesimos: Math.floor(exato), resto: exato - Math.floor(exato) };
    });
    let faltam = alvoCentesimos -
      partes.reduce((soma, parte) => soma + parte.centesimos, 0);
    partes.slice().sort((a, b) => b.resto - a.resto).forEach((parte) => {
      if (faltam > 0) {
        parte.centesimos += 1;
        faltam -= 1;
      }
    });
    let inicioCentesimos = 0;
    partes.forEach((parte) => {
      const cena = cenas[parte.indice];
      cena.duracao = parte.centesimos / 100;
      cena.inicio = inicioCentesimos / 100;
      inicioCentesimos += parte.centesimos;
    });
    return cenas;
  }
  // Duração-base da cena proporcional ao tamanho do texto; depois,
  // ajustarDuracaoTotalStory reescala o conjunto para 59,9s.
  function duracaoCitacao(citacao, paraMes) {
    const palavras = limpo(citacao && citacao.trecho).split(' ').filter(Boolean).length;
    return paraMes
      ? duracaoCena(Math.max(3.2, Math.min(4.5, 3 + palavras / 16)), 6.5)
      : duracaoCena(Math.max(4, Math.min(6, 3.6 + palavras / 16)), 8);
  }
  const ehMes = (resumo) => !!(resumo && resumo.periodo === 'mes');
  // Rótulo do período para títulos/rodapé: "2026" ou "dezembro de 2026".
  function rotuloPeriodo(resumo) {
    if (!resumo) return '';
    return ehMes(resumo) ? limpo(resumo.rotuloPeriodo) : String(resumo.ano);
  }
  function ehMesCorrente(resumo) {
    if (!ehMes(resumo)) return false;
    const hoje = new Date();
    return resumo.ano === hoje.getFullYear() && resumo.mes === hoje.getMonth() + 1;
  }
  function citacaoLonga(citacao) {
    return limpo(citacao && citacao.trecho).length > 420;
  }

  // ---------- Plano de layout: nada pode ser cortado ----------
  // Cada formato tem altura fixa. Antes, o cartaz empilhava todas as
  // seções com tamanhos fixos e o excedente era cortado em silêncio
  // (com 43 capas, o "Livro do ano" saía pela metade nos stories).
  // Agora o layout é planejado: densidade pela quantidade de capas,
  // colunas do mosaico e conjunto de seções escolhidos por uma
  // estimativa de altura que espelha o CSS (css/retrospectiva.css).
  // Stories mostra tudo; cartaz e feed mostram um subconjunto coerente
  // e completo (livro do ano + destaques lado a lado), e ganham
  // comparações/conquistas quando sobra espaço. Como rede de segurança,
  // ajustarParaCaber() mede o cartaz já montado no navegador e condensa
  // mais um degrau se ainda passar da altura — prévia e imagem iguais.
  const ALTURAS = {
    // alturas estimadas (px, margens incluídas) por formato e densidade
    stories: {
      normal:        { pad: 64, cabecalho: 146, numeros: 80, comparacao: 47, capasExtra: 43, livro: 122, destaques: 80, ritmo: 122, ritmoNotas: 30, locais: 168, conquistas: 66, rodape: 44 },
      compacta:      { pad: 50, cabecalho: 135, numeros: 74, comparacao: 42, capasExtra: 36, livro: 105, destaques: 70, ritmo: 92,  ritmoNotas: 28, locais: 160, conquistas: 54, rodape: 38 },
      'muito-compacta': { pad: 44, cabecalho: 130, numeros: 72, comparacao: 40, capasExtra: 32, livro: 98,  destaques: 64, ritmo: 86,  ritmoNotas: 26, locais: 150, conquistas: 50, rodape: 34 }
    },
    cartaz: {
      normal:        { pad: 34, cabecalho: 117, numeros: 70, comparacao: 47, capasExtra: 36, meio: 120, livro: 97, ritmoNotas: 28, locais: 136, conquistas: 60, rodape: 38 },
      compacta:      { pad: 34, cabecalho: 117, numeros: 70, comparacao: 42, capasExtra: 36, meio: 120, livro: 97, ritmoNotas: 28, locais: 132, conquistas: 54, rodape: 38 },
      'muito-compacta': { pad: 30, cabecalho: 112, numeros: 68, comparacao: 40, capasExtra: 32, meio: 112, livro: 88, ritmoNotas: 26, locais: 126, conquistas: 50, rodape: 34 }
    },
    feed: {
      normal:        { pad: 26, cabecalho: 106, numeros: 68, comparacao: 42, capasExtra: 36, meio: 112, livro: 89, ritmoNotas: 28, locais: 132, conquistas: 54, rodape: 38 },
      compacta:      { pad: 26, cabecalho: 106, numeros: 68, comparacao: 42, capasExtra: 36, meio: 112, livro: 89, ritmoNotas: 28, locais: 128, conquistas: 54, rodape: 38 },
      'muito-compacta': { pad: 24, cabecalho: 98, numeros: 66, comparacao: 40, capasExtra: 32, meio: 104, livro: 80, ritmoNotas: 26, locais: 124, conquistas: 50, rodape: 34 }
    }
  };
  const LARGURA_CONTEUDO = { stories: 468, cartaz: 476, feed: 484 };

  // tem: { comparacao, livro, destaques, ritmo, conquistas } (o que os
  // dados sustentam). Retorna densidade, colunas/fileiras do mosaico,
  // seções que entram e a altura estimada total.
  function planejarLayout(formatoChave, qtdCapas, tem) {
    const formato = FORMATOS[formatoChave] || FORMATOS.cartaz;
    tem = tem || {};
    const densidade = qtdCapas > 50 ? 'muito-compacta' : (qtdCapas > 18 ? 'compacta' : 'normal');
    const alt = ALTURAS[formatoChave][densidade];
    const largura = LARGURA_CONTEUDO[formatoChave];
    const minColunas = formatoChave === 'stories' ? 7 : 8;
    const maxColunas = qtdCapas > 50 ? 16 : (formatoChave === 'feed' ? 15 : 13);

    // Conjunto-base de seções por formato (só o que os dados têm).
    const secoes = new Set();
    if (formatoChave === 'stories') {
      if (tem.comparacao) secoes.add('comparacao');
      if (tem.livro) secoes.add('livro');
      if (tem.destaques) secoes.add('destaques');
      if (tem.ritmo) secoes.add('ritmo');
      if (tem.locais) secoes.add('locais');
      if (tem.conquistas) secoes.add('conquistas');
    } else {
      if (tem.livro || tem.destaques) secoes.add('meio'); // lado a lado
      if (formatoChave === 'cartaz' && tem.ritmo) secoes.add('ritmoNotas');
    }
    // Ordem de sacrifício se nem com o mosaico mais denso couber:
    // nunca meio cartão cortado — seção inteira sai, ou fica inteira.
    const sacrificaveis = formatoChave === 'stories'
      ? ['comparacao', 'ritmo', 'conquistas', 'locais', 'destaques']
      : ['ritmoNotas', 'meio'];

    function alturaMosaico(colunas) {
      if (!qtdCapas) return 0;
      const fileiras = Math.ceil(qtdCapas / colunas);
      const capaLargura = (largura - (colunas - 1) * 6) / colunas;
      return alt.capasExtra + fileiras * capaLargura * 1.5 + (fileiras - 1) * 6;
    }
    function estimar(colunas) {
      let total = alt.pad + alt.cabecalho + alt.numeros + alturaMosaico(colunas) + alt.rodape;
      secoes.forEach((s) => { total += alt[s] || 0; });
      // "meio" sem destaques é só o cartão do livro do ano, mais baixo.
      if (secoes.has('meio') && !tem.destaques) total -= (alt.meio - alt.livro);
      return Math.round(total);
    }

    const limite = formato.altura - 12; // margem de segurança
    const fileirasAlvo = formatoChave === 'stories' && densidade === 'muito-compacta' ? 5 : 4;
    let colunas = Math.max(minColunas, Math.min(maxColunas, Math.ceil(qtdCapas / fileirasAlvo) || minColunas));
    while (estimar(colunas) > limite && colunas < maxColunas) colunas++;
    for (const secao of sacrificaveis) {
      if (estimar(colunas) <= limite) break;
      secoes.delete(secao);
      if (secao === 'ritmo' && tem.ritmo) secoes.add('ritmoNotas');
    }
    // Sobrou espaço no cartaz/feed? Locais, comparações e conquistas
    // entram inteiros, nessa ordem; o que não couber fica de fora.
    if (formatoChave !== 'stories') {
      ['locais', 'comparacao', 'conquistas'].forEach((secao) => {
        if (tem[secao] && estimar(colunas) + alt[secao] <= limite) secoes.add(secao);
      });
    }
    return {
      formato: formatoChave, densidade, colunas,
      fileiras: qtdCapas ? Math.ceil(qtdCapas / colunas) : 0,
      secoes: Array.from(secoes),
      alturaEstimada: estimar(colunas), alturaFormato: formato.altura
    };
  }

  // Rede de segurança no navegador real: se, mesmo planejado, o cartaz
  // passar da altura do formato (fonte maior, título longo etc.),
  // condensa em degraus até caber. Aplicado na prévia e no clone da
  // imagem, para os dois saírem idênticos.
  function ajustarParaCaber(cartao) {
    if (!cartao || !cartao.clientHeight) return 0;
    let nivel = 0;
    while (nivel < 3 && cartao.scrollHeight > cartao.clientHeight + 1) {
      nivel++;
      cartao.classList.add('retro-ajuste-' + nivel);
    }
    return nivel;
  }

  function estrelas(nota) {
    if (nota === null || nota === undefined || isNaN(nota) || Number(nota) <= 0) return '';
    const valor = Math.max(0.5, Math.min(5, Math.round(Number(nota) * 2) / 2));
    let html = '<span class="retro-estrelas" aria-label="nota ' + esc(fmt1(valor)) + ' de 5">';
    for (let i = 1; i <= 5; i++) {
      const classe = valor >= i ? 'retro-estrela-cheia'
        : (valor >= i - 0.5 ? 'retro-estrela-meia' : 'retro-estrela-vazia');
      html += '<span class="' + classe + '">★</span>';
    }
    return html + '</span>';
  }
  function textoEstrelas(nota) {
    if (typeof AvaliacaoLivro !== 'undefined') return AvaliacaoLivro.textoEstrelas(nota);
    const valor = Math.max(0, Math.min(5, Math.round(Number(nota) * 2) / 2 || 0));
    const cheias = Math.floor(valor);
    const meia = valor - cheias >= 0.5;
    return '★'.repeat(cheias) + (meia ? '½' : '') + '☆'.repeat(Math.max(0, 5 - cheias - (meia ? 1 : 0)));
  }
  function criteriosTexto(livro) {
    if (!livro || typeof AvaliacaoLivro === 'undefined') return '';
    return AvaliacaoLivro.resumoCriterios(livro);
  }
  function empateTexto(empatados, escolhido) {
    const outros = (empatados || []).filter((l) => limpo(l.titulo) !== limpo(escolhido && escolhido.titulo));
    if (!outros.length) return '';
    return 'Empate na nota com: ' + outros.map((l) => limpo(l.titulo)).join(', ');
  }

  function capaHtml(item, classe) {
    if (item && item.capa) {
      return '<span class="retro-capa ' + classe + '"><img src="' + esc(item.capa) + '" alt="" crossorigin="anonymous" loading="lazy" onerror="this.parentNode.classList.add(\'retro-capa-sem-imagem\');this.remove();"><span class="retro-capa-titulo">' + esc(limpo(item.titulo)) + '</span></span>';
    }
    return '<span class="retro-capa retro-capa-sem-imagem ' + classe + '"><span class="retro-capa-titulo">' + esc(limpo(item && item.titulo)) + '</span></span>';
  }

  // As mesmas comparações do cartaz, em texto puro para o vídeo.
  function comparacoesTexto(resumo) {
    const partes = [];
    const horas = Number(resumo.horasLidas) || 0;
    if (horas >= 24) partes.push(fmt1(horas / 24) + ' dias inteiros lendo');
    if (resumo.maiorLivro && resumo.maiorLivro.numPag > 0 && resumo.paginasLidas > resumo.maiorLivro.numPag) {
      const vezes = resumo.paginasLidas / resumo.maiorLivro.numPag;
      partes.push('o equivalente a ' + fmt1(vezes) + '× “' + limpo(resumo.maiorLivro.titulo) + '”');
    }
    if (resumo.diasComLeitura > 0 && resumo.paginasLidas > 0) {
      partes.push(fmt(resumo.paginasLidas / resumo.diasComLeitura) + ' páginas por dia de leitura');
    }
    return partes;
  }

  function comparacoesHtml(resumo) {
    const partes = comparacoesTexto(resumo);
    if (!partes.length) return '';
    return '<p class="retro-comparacao">' + esc(partes.join(' · ')) + '</p>';
  }

  // modo: 'grafico' (colunas por mês + notas) ou 'notas' (só a linha
  // de ritmo, para cartaz/feed e para quando o gráfico não couber).
  function ritmoHtml(resumo, modo) {
    const ritmo = resumo.ritmo || {};
    const meses = Array.isArray(ritmo.paginasPorMes) ? ritmo.paginasPorMes : [];
    const maior = Math.max(0, ...meses);
    if (!maior && !ritmo.maiorSequencia) return '';
    const barras = meses.map((paginas, i) => {
      const altura = maior > 0 ? Math.max(3, Math.round((paginas / maior) * 100)) : 3;
      const destaque = paginas === maior && maior > 0;
      return '<span class="retro-mes' + (destaque ? ' retro-mes-destaque' : '') + '" title="' + MESES_CURTOS[i] + ': ' + fmt(paginas) + ' páginas">' +
        '<span class="retro-mes-valor">' + (destaque ? fmt(paginas) : '') + '</span>' +
        '<span class="retro-mes-barra" style="height:' + altura + '%"></span>' +
        '<span class="retro-mes-rotulo">' + MESES_CURTOS[i] + '</span></span>';
    }).join('');
    const notas = [];
    if (ritmo.melhorMes) notas.push('Melhor mês: <strong>' + esc(ritmo.melhorMes.nome) + '</strong> (' + fmt(ritmo.melhorMes.paginas) + ' pág.)');
    if (ritmo.maiorSequencia > 1) notas.push('Maior sequência: <strong>' + fmt(ritmo.maiorSequencia) + ' dias</strong> seguidos');
    if (resumo.velocidadeMedia > 0) notas.push('Velocidade média: <strong>' + esc(fmt1(resumo.velocidadeMedia)) + ' pág/h</strong>');
    if (modo === 'notas') {
      return notas.length
        ? '<section class="retro-ritmo-notas-secao"><p class="retro-ritmo-notas">' + notas.join(' · ') + '</p></section>'
        : '';
    }
    return '<section class="retro-secao retro-ritmo">' +
      '<h4 class="retro-secao-titulo">Páginas por mês</h4>' +
      '<div class="retro-meses">' + barras + '</div>' +
      (notas.length ? '<p class="retro-ritmo-notas">' + notas.join(' · ') + '</p>' : '') +
      '</section>';
  }

  function destaquesHtml(resumo) {
    const itens = [];
    if (resumo.maiorLivro && (!resumo.livroDoAno || limpo(resumo.maiorLivro.titulo) !== limpo(resumo.livroDoAno.titulo))) {
      itens.push({ rotulo: 'Maior livro', valor: limpo(resumo.maiorLivro.titulo), detalhe: fmt(resumo.maiorLivro.numPag) + ' páginas' });
    } else if (resumo.maiorLivro) {
      itens.push({ rotulo: 'Maior livro', valor: fmt(resumo.maiorLivro.numPag) + ' páginas', detalhe: 'também foi o livro do ano' });
    }
    if (resumo.leituraMaisRapida) {
      itens.push({ rotulo: 'Leitura mais rápida', valor: limpo(resumo.leituraMaisRapida.titulo), detalhe: fmt1(resumo.leituraMaisRapida.velocidade) + ' pág/h' });
    }
    if (resumo.autorTop) {
      const nomes = nomesDoTopo(resumo.autorTop);
      itens.push({
        rotulo: nomes.length > 1 ? 'Autores do ano' : 'Autor do ano',
        valor: juntarNomes(nomes), detalhe: detalheTopo(resumo.autorTop),
        longo: nomes.length > 1
      });
    }
    if (resumo.generoTop) {
      const nomes = nomesDoTopo(resumo.generoTop);
      itens.push({
        rotulo: nomes.length > 1 ? 'Gêneros favoritos' : 'Gênero favorito',
        valor: juntarNomes(nomes), detalhe: detalheTopo(resumo.generoTop),
        longo: nomes.length > 1
      });
    }
    if (!itens.length) return '';
    return '<div class="retro-destaques">' + itens.map((item) =>
      '<div class="retro-destaque-item"><span class="retro-destaque-rotulo">' + esc(item.rotulo) + '</span>' +
      '<strong class="retro-destaque-valor' + (item.longo ? ' retro-destaque-valor-longo' : '') + '">' + esc(item.valor) + '</strong>' +
      '<span class="retro-destaque-detalhe">' + esc(item.detalhe) + '</span></div>').join('') + '</div>';
  }


  // ---------- Locais de leitura (mapa da retrospectiva) ----------
  // Contorno do Espírito Santo a partir da malha estadual do IBGE
  // (qualidade intermediária, coordenadas arredondadas a 3 casas),
  // desenhado no próprio canvas/SVG: sem tiles externos, o download
  // nunca falha nem contamina o canvas. Pontos em [lng, lat].
  const CONTORNO_ES = [
    [-41.271, -19.942], [-41.298, -19.938], [-41.312, -19.972], [-41.309, -20.016],
    [-41.333, -20.058], [-41.356, -20.139], [-41.382, -20.189], [-41.412, -20.206],
    [-41.416, -20.207], [-41.666, -20.207], [-41.757, -20.207], [-41.775, -20.260],
    [-41.782, -20.294], [-41.822, -20.311], [-41.859, -20.373], [-41.837, -20.409],
    [-41.803, -20.422], [-41.800, -20.477], [-41.825, -20.483], [-41.804, -20.538],
    [-41.828, -20.557], [-41.841, -20.600], [-41.813, -20.653], [-41.851, -20.691],
    [-41.875, -20.766], [-41.845, -20.777], [-41.817, -20.801], [-41.775, -20.800],
    [-41.740, -20.817], [-41.742, -20.873], [-41.722, -20.920], [-41.734, -20.943],
    [-41.710, -20.991], [-41.716, -21.047], [-41.736, -21.103], [-41.717, -21.105],
    [-41.645, -21.143], [-41.589, -21.150], [-41.558, -21.173], [-41.520, -21.187],
    [-41.486, -21.180], [-41.470, -21.203], [-41.435, -21.216], [-41.389, -21.199],
    [-41.316, -21.213], [-41.276, -21.240], [-41.241, -21.220], [-41.190, -21.249],
    [-41.137, -21.227], [-41.090, -21.220], [-41.040, -21.255], [-41.005, -21.253],
    [-40.995, -21.286], [-40.961, -21.301], [-40.962, -21.265], [-40.926, -21.190],
    [-40.858, -21.128], [-40.832, -21.053], [-40.812, -21.032], [-40.809, -20.996],
    [-40.795, -20.925], [-40.759, -20.866], [-40.701, -20.835], [-40.653, -20.806],
    [-40.628, -20.820], [-40.583, -20.801], [-40.571, -20.765], [-40.533, -20.737],
    [-40.495, -20.662], [-40.464, -20.624], [-40.431, -20.637], [-40.405, -20.599],
    [-40.377, -20.535], [-40.360, -20.517], [-40.302, -20.371], [-40.274, -20.320],
    [-40.289, -20.284], [-40.259, -20.266], [-40.234, -20.276], [-40.215, -20.243],
    [-40.199, -20.216], [-40.172, -20.108], [-40.192, -20.055], [-40.159, -20.036],
    [-40.154, -20.012], [-40.133, -19.966], [-40.150, -19.946], [-40.102, -19.921],
    [-40.058, -19.840], [-40.055, -19.815], [-39.968, -19.726], [-39.912, -19.687],
    [-39.811, -19.650], [-39.730, -19.468], [-39.697, -19.367], [-39.689, -19.305],
    [-39.719, -19.097], [-39.743, -18.936], [-39.750, -18.838], [-39.746, -18.706],
    [-39.728, -18.611], [-39.728, -18.518], [-39.715, -18.462], [-39.668, -18.337],
    [-39.689, -18.321], [-39.912, -18.179], [-40.220, -17.982], [-40.222, -17.980],
    [-40.255, -17.972], [-40.346, -17.924], [-40.368, -17.923], [-40.463, -17.928],
    [-40.517, -17.894], [-40.609, -17.938], [-40.626, -17.991], [-40.662, -18.013],
    [-40.704, -18.024], [-40.726, -18.001], [-40.753, -18.010], [-40.798, -17.957],
    [-40.831, -17.954], [-40.863, -17.988], [-40.902, -17.986], [-40.773, -18.108],
    [-40.772, -18.156], [-40.845, -18.150], [-40.879, -18.120], [-40.909, -18.115],
    [-41.015, -18.158], [-41.052, -18.165], [-41.104, -18.212], [-41.096, -18.256],
    [-41.159, -18.308], [-41.144, -18.405], [-41.182, -18.440], [-41.023, -18.457],
    [-41.026, -18.528], [-41.051, -18.634], [-41.005, -18.667], [-40.941, -18.691],
    [-40.940, -18.770], [-40.917, -18.816], [-40.964, -18.841], [-41.025, -18.837],
    [-41.111, -18.839], [-41.147, -18.798], [-41.232, -18.797], [-41.243, -18.854],
    [-41.215, -18.878], [-41.166, -18.858], [-41.137, -18.891], [-41.104, -18.934],
    [-41.065, -18.945], [-41.032, -18.991], [-41.072, -19.026], [-41.061, -19.056],
    [-41.013, -19.076], [-41.007, -19.101], [-40.964, -19.122], [-40.941, -19.181],
    [-40.935, -19.223], [-40.932, -19.251], [-40.944, -19.279], [-40.925, -19.302],
    [-40.938, -19.346], [-40.930, -19.384], [-40.966, -19.424], [-40.945, -19.461],
    [-40.988, -19.508], [-41.041, -19.516], [-41.037, -19.570], [-41.099, -19.604],
    [-41.109, -19.640], [-41.169, -19.672], [-41.174, -19.716], [-41.191, -19.746],
    [-41.175, -19.767], [-41.164, -19.806], [-41.184, -19.849], [-41.187, -19.892],
    [-41.230, -19.907], [-41.245, -19.937]
  ];
  const CAIXA_ES = { lngMin: -41.95, lngMax: -39.59, latMin: -21.38, latMax: -17.82 };
  // Contornos simplificados para quando a leitura sai do ES:
  // Brasil da malha do IBGE (qualidade mínima), América do Sul e
  // mundo de malhas públicas simplificadas (Natural Earth 110m via
  // world-atlas; países via world.geo.json), arredondados a 2 casas.
  // Tudo desenhado no canvas/SVG, sem tiles externos.
  const CONTORNO_BRASIL = [
    [[-62.42, -13.12], [-61.82, -13.53], [-60.92, -13.55], [-60.47, -13.79], [-60.24, -15.1], [-60.58, -15.1],
     [-60.24, -15.47], [-60.17, -16.27], [-58.32, -16.27], [-58.4, -17.18], [-57.75, -17.56], [-57.56, -18.24],
     [-58.13, -19.76], [-57.86, -19.97], [-58.17, -20.17], [-57.83, -20.94], [-58, -22.09], [-56.84, -22.3],
     [-56.39, -22.07], [-55.84, -22.29], [-55.45, -23.92], [-54.68, -23.83], [-54.29, -24.07], [-54.62, -25.45],
     [-54.45, -25.67], [-54.14, -25.52], [-53.85, -25.69], [-53.67, -26.94], [-55.77, -28.24], [-55.69, -28.42],
     [-57.59, -30.18], [-56.66, -30.2], [-56.02, -30.79], [-56.01, -31.08], [-55.58, -30.83], [-53.18, -32.66],
     [-52.62, -32.15], [-52.62, -32.64], [-52.83, -32.91], [-53.12, -32.79], [-53.47, -33.26], [-53.42, -33.74],
     [-52.78, -33.28], [-52.1, -32.16], [-52.22, -31.79], [-51.54, -31.11], [-51.3, -30.05], [-51.06, -30.39],
     [-50.54, -30.25], [-51.24, -31.46], [-52.08, -32.14], [-50.84, -31.19], [-49.65, -29.24], [-48.86, -28.62],
     [-48.37, -27.45], [-48.59, -27.32], [-48.6, -25.98], [-47.91, -25.05], [-46.71, -24.14], [-45.84, -23.76],
     [-45.4, -23.81], [-44.52, -23.03], [-43.29, -23.02], [-43.04, -22.69], [-43.01, -22.98], [-42.04, -22.93],
     [-41.98, -22.56], [-40.98, -21.91], [-40.93, -21.19], [-39.69, -19.3], [-39.67, -18.34], [-39.14, -17.68],
     [-38.89, -15.77], [-38.92, -13.21], [-38.3, -12.91], [-37.03, -10.96], [-36.4, -10.5], [-35.15, -8.91],
     [-34.83, -7.96], [-34.97, -6.49], [-35.38, -5.27], [-37.14, -4.95], [-38.4, -3.82], [-39.94, -2.87],
     [-41.44, -2.91], [-43.38, -2.34], [-44.15, -2.77], [-44.05, -2.47], [-44.22, -2.47], [-44.55, -3.05],
     [-44.65, -2.81], [-44.36, -2.34], [-44.46, -2.15], [-44.68, -2.28], [-44.55, -1.89], [-44.95, -1.56],
     [-45.32, -1.6], [-45.31, -1.33], [-45.48, -1.48], [-45.99, -1.05], [-46.1, -1.2], [-46.21, -0.89],
     [-46.64, -0.97], [-47.26, -0.65], [-48.41, -0.91], [-48.43, -0.23], [-49.38, -0.19], [-49.4, 0.06],
     [-49.7, 0.15], [-49.57, 0.42], [-50.17, 0.34], [-50.04, 0.53], [-50.23, 0.7], [-49.89, 1.01], [-49.92, 1.69],
     [-50.42, 1.8], [-50.68, 2.14], [-51.22, 4.15], [-51.64, 4.51], [-51.66, 4.05], [-52.9, 2.19], [-54.44, 2.21],
     [-54.95, 2.58], [-55.93, 2.53], [-56.14, 2.27], [-56, 1.83], [-57.09, 2.03], [-58.9, 1.23], [-59.69, 1.76],
     [-59.99, 2.68], [-59.87, 3.56], [-59.53, 3.92], [-59.74, 4.42], [-60.16, 4.52], [-59.97, 5.07],
     [-60.7, 5.23], [-60.65, 4.88], [-61, 4.52], [-62.74, 4.04], [-62.99, 3.61], [-63.2, 3.95], [-63.97, 3.87],
     [-64.17, 4.13], [-64.81, 4.17], [-64.18, 3.49], [-63.96, 2.47], [-63.36, 2.38], [-63.37, 2.21],
     [-64.06, 1.93], [-64.07, 1.68], [-65.44, 0.69], [-65.59, 1.01], [-66.32, 0.74], [-66.86, 1.23],
     [-67.09, 1.17], [-67.39, 2.24], [-67.94, 1.83], [-68.14, 1.98], [-68.16, 1.73], [-69.85, 1.71],
     [-69.85, 1.08], [-69.32, 1.09], [-69.12, 0.64], [-70.05, 0.56], [-70.06, -0.19], [-69.61, -0.51],
     [-69.42, -1], [-69.95, -4.27], [-70.76, -4.16], [-72.89, -5.16], [-73.25, -6.14], [-73.11, -6.41],
     [-73.64, -6.76], [-73.7, -7.3], [-73.98, -7.57], [-72.94, -9.07], [-73.21, -9.41], [-72.34, -9.51],
     [-72.18, -10], [-71.38, -10], [-70.57, -9.43], [-70.62, -11], [-69.42, -10.93], [-68.72, -11.15],
     [-66.63, -9.9], [-65.44, -9.67], [-65.36, -11.15], [-65.03, -12], [-64.41, -12.45], [-63.09, -12.64]]
  ];
  const CONTORNO_AMERICA_SUL = [
    [[-64.96, -22.08], [-64.38, -22.8], [-63.99, -21.99], [-62.85, -22.03], [-60.85, -23.88], [-57.78, -25.16],
     [-57.63, -25.6], [-58.62, -27.12], [-55.7, -27.39], [-54.79, -26.62], [-54.63, -25.74], [-54.13, -25.55],
     [-53.63, -26.12], [-53.65, -26.92], [-57.63, -30.22], [-58.5, -34.43], [-57.23, -35.29], [-57.36, -35.98],
     [-56.74, -36.41], [-56.79, -36.9], [-57.75, -38.18], [-59.23, -38.72], [-62.34, -38.83], [-62.15, -40.68],
     [-62.75, -41.03], [-63.77, -41.17], [-64.73, -40.8], [-65.12, -41.06], [-64.98, -42.06], [-64.3, -42.36],
     [-63.76, -42.04], [-63.46, -42.56], [-65.18, -43.5], [-65.57, -45.04], [-66.51, -45.04], [-67.29, -45.55],
     [-67.58, -46.3], [-65.64, -47.24], [-65.99, -48.13], [-67.17, -48.7], [-67.82, -49.87], [-69.14, -50.73],
     [-68.82, -51.77], [-68.15, -52.35], [-71.91, -52.01], [-72.31, -50.68], [-72.98, -50.74], [-73.33, -50.38],
     [-73.42, -49.32], [-72.33, -48.24], [-71.66, -44.97], [-71.22, -44.78], [-71.79, -44.21], [-71.46, -43.79],
     [-71.92, -43.41], [-72.15, -42.25], [-71.75, -42.05], [-71.92, -40.83], [-71.41, -38.92], [-70.81, -38.55],
     [-71.12, -36.66], [-70.36, -36.01], [-70.39, -35.17], [-69.82, -34.19], [-70.54, -31.37], [-69.92, -30.34],
     [-69.66, -28.46], [-68.3, -26.9], [-68.59, -26.51], [-68.42, -24.52], [-67.33, -24.03], [-67.11, -22.74],
     [-66.27, -21.83]],
    [[-65.5, -55.2], [-68.63, -54.87], [-68.63, -52.64], [-67.75, -53.85], [-65.05, -54.7]],
    [[-62.85, -22.03], [-63.99, -21.99], [-64.38, -22.8], [-64.96, -22.08], [-66.27, -21.83], [-67.11, -22.74],
     [-67.83, -22.87], [-68.76, -20.37], [-68.44, -19.41], [-69.59, -17.58], [-68.96, -16.5], [-69.34, -14.95],
     [-68.95, -14.45], [-68.67, -12.56], [-69.53, -10.95], [-68.27, -11.01], [-66.65, -9.93], [-65.34, -9.76],
     [-65.4, -11.57], [-64.32, -12.46], [-60.5, -13.78], [-60.16, -16.26], [-58.24, -16.3], [-58.28, -17.27],
     [-57.5, -18.17], [-57.85, -19.97], [-58.17, -20.18], [-59.12, -19.36], [-61.79, -19.63], [-62.69, -22.25]],
    [[-57.63, -30.22], [-53.65, -26.92], [-53.63, -26.12], [-54.13, -25.55], [-54.63, -25.74], [-54.29, -24.02],
     [-55.4, -23.96], [-55.8, -22.36], [-57.94, -22.09], [-58.17, -20.18], [-57.5, -18.17], [-58.28, -17.27],
     [-58.24, -16.3], [-60.16, -16.26], [-60.5, -13.78], [-64.32, -12.46], [-65.4, -11.57], [-65.34, -9.76],
     [-66.65, -9.93], [-68.27, -11.01], [-70.55, -11.01], [-70.48, -9.49], [-71.3, -10.08], [-72.18, -10.05],
     [-72.56, -9.52], [-73.23, -9.46], [-73.02, -9.03], [-73.99, -7.52], [-73.12, -6.63], [-72.89, -5.27],
     [-70.79, -4.25], [-69.89, -4.3], [-69.42, -1.12], [-70.02, -0.19], [-70.02, 0.54], [-69.25, 0.6],
     [-69.22, 0.99], [-69.8, 1.09], [-69.82, 1.71], [-67.87, 1.69], [-67.54, 2.04], [-67.07, 1.13],
     [-65.55, 0.79], [-63.37, 2.2], [-64.27, 2.5], [-64.37, 3.8], [-64.82, 4.06], [-63.09, 3.77], [-60.97, 4.54],
     [-60.73, 5.2], [-59.98, 5.01], [-60.11, 4.57], [-59.54, 3.96], [-59.97, 2.76], [-59.65, 1.79],
     [-59.03, 1.32], [-57.34, 1.95], [-56, 1.82], [-55.97, 2.51], [-52.94, 2.12], [-51.66, 4.16], [-51.32, 4.2],
     [-50.51, 1.9], [-49.97, 1.74], [-49.95, 1.05], [-50.7, 0.22], [-50.39, -0.08], [-48.62, -0.24],
     [-48.58, -1.24], [-47.82, -0.58], [-44.91, -1.55], [-44.42, -2.14], [-44.58, -2.69], [-43.42, -2.38],
     [-41.47, -2.91], [-39.98, -2.87], [-37.22, -4.82], [-35.6, -5.15], [-34.73, -7.34], [-35.13, -9],
     [-38.67, -13.06], [-39.27, -17.87], [-40.94, -21.94], [-41.75, -22.37], [-41.99, -22.97], [-44.65, -23.35],
     [-47.65, -24.89], [-48.5, -25.88], [-48.89, -28.67], [-53.37, -33.77], [-53.65, -33.2], [-53.21, -32.73],
     [-53.79, -32.05], [-56.98, -30.11]],
    [[-68.22, -21.49], [-67.83, -22.87], [-66.99, -22.99], [-67.33, -24.03], [-68.42, -24.52], [-68.59, -26.51],
     [-68.3, -26.9], [-69.66, -28.46], [-69.92, -30.34], [-70.54, -31.37], [-69.82, -34.19], [-70.39, -35.17],
     [-70.36, -36.01], [-71.12, -36.66], [-70.81, -38.55], [-71.41, -38.92], [-71.92, -40.83], [-71.75, -42.05],
     [-72.15, -42.25], [-71.92, -43.41], [-71.46, -43.79], [-71.79, -44.21], [-71.22, -44.78], [-71.66, -44.97],
     [-72.33, -48.24], [-73.42, -49.32], [-73.33, -50.38], [-72.98, -50.74], [-72.31, -50.68], [-71.91, -52.01],
     [-68.57, -52.3], [-70.85, -52.9], [-71.01, -53.83], [-71.43, -53.86], [-74.95, -52.26], [-75.61, -48.67],
     [-75.18, -47.71], [-74.13, -46.94], [-75.64, -46.65], [-74.69, -45.76], [-74.35, -44.1], [-73.24, -44.45],
     [-72.72, -42.38], [-73.39, -42.12], [-73.7, -43.37], [-74.33, -43.22], [-73.68, -39.94], [-73.22, -39.26],
     [-73.59, -37.16], [-73.17, -37.12], [-71.44, -32.42], [-71.49, -28.86], [-70.91, -27.64], [-70.09, -21.39],
     [-70.37, -18.35], [-69.59, -17.58], [-68.44, -19.41], [-68.76, -20.37]],
    [[-68.63, -52.64], [-68.63, -54.87], [-66.96, -54.9], [-68.15, -55.61], [-71.01, -55.05], [-73.29, -53.96],
     [-74.66, -52.84], [-71.11, -54.07], [-70.27, -52.93], [-69.35, -52.52]],
    [[-75.37, -0.15], [-76.29, 0.42], [-77.42, 0.4], [-78.99, 1.69], [-77.13, 3.85], [-77.5, 4.09],
     [-77.32, 5.85], [-77.75, 7.71], [-77.24, 7.94], [-77.35, 8.67], [-75.67, 9.44], [-75.48, 10.62],
     [-74.91, 11.08], [-73.41, 11.23], [-71.4, 12.38], [-71.33, 11.78], [-71.97, 11.61], [-72.91, 10.45],
     [-73.3, 9.15], [-72.79, 9.09], [-72.44, 7.42], [-71.96, 6.99], [-70.09, 6.96], [-69.39, 6.1], [-67.34, 6.1],
     [-67.82, 4.5], [-67.3, 3.32], [-67.81, 2.82], [-67.18, 2.25], [-66.88, 1.25], [-67.54, 2.04], [-67.87, 1.69],
     [-69.82, 1.71], [-69.8, 1.09], [-69.22, 0.99], [-69.25, 0.6], [-70.02, 0.54], [-70.02, -0.19],
     [-69.42, -1.12], [-69.89, -4.3], [-70.69, -3.74], [-70.05, -2.73], [-70.81, -2.26], [-73.07, -2.31],
     [-73.66, -1.26]],
    [[-80.3, -3.4], [-79.77, -2.66], [-79.99, -2.22], [-80.37, -2.69], [-80.97, -2.25], [-80.93, -1.06],
     [-80.58, -0.91], [-80.09, 0.77], [-78.86, 1.38], [-77.42, 0.4], [-76.29, 0.42], [-75.37, -0.15],
     [-75.54, -1.56], [-76.64, -2.61], [-77.84, -3], [-79.21, -4.96], [-79.62, -4.45], [-80.44, -4.43]],
    [[-52.56, 2.5], [-53.42, 2.05], [-53.55, 2.33], [-54.52, 2.31], [-54.01, 3.62], [-54.48, 4.9], [-53.96, 5.76],
     [-51.82, 4.57], [-51.66, 4.16]],
    [[-59.76, 8.37], [-58.48, 7.35], [-58.45, 6.83], [-57.15, 5.97], [-58.04, 4.06], [-56.54, 1.9],
     [-57.34, 1.95], [-58.54, 1.27], [-59.65, 1.79], [-59.97, 2.76], [-59.54, 3.96], [-60.11, 4.57],
     [-59.98, 5.01], [-60.73, 5.2], [-61.41, 5.96], [-61.16, 6.7], [-60.3, 7.04], [-60.55, 7.78]],
    [[-69.59, -17.58], [-70.37, -18.35], [-76.01, -14.65], [-76.26, -13.54], [-79.76, -7.19], [-81.25, -6.14],
     [-80.93, -5.69], [-81.41, -4.74], [-81.1, -4.04], [-80.3, -3.4], [-80.44, -4.43], [-79.62, -4.45],
     [-79.21, -4.96], [-77.84, -3], [-76.64, -2.61], [-75.54, -1.56], [-75.11, -0.06], [-73.66, -1.26],
     [-73.07, -2.31], [-70.81, -2.26], [-70.05, -2.73], [-70.69, -3.74], [-69.89, -4.3], [-70.79, -4.25],
     [-72.89, -5.27], [-73.12, -6.63], [-73.99, -7.52], [-73.02, -9.03], [-73.23, -9.46], [-72.56, -9.52],
     [-72.18, -10.05], [-71.3, -10.08], [-70.48, -9.49], [-70.55, -11.01], [-69.53, -10.95], [-68.67, -12.56],
     [-68.95, -14.45], [-69.34, -14.95], [-68.96, -16.5]],
    [[-62.69, -22.25], [-61.79, -19.63], [-59.12, -19.36], [-58.18, -19.87], [-57.94, -22.09], [-55.8, -22.36],
     [-55.4, -23.96], [-54.29, -24.02], [-54.79, -26.62], [-56.49, -27.55], [-58.62, -27.12], [-57.63, -25.6],
     [-57.78, -25.16], [-60.85, -23.88]],
    [[-57.15, 5.97], [-53.96, 5.76], [-54.48, 4.9], [-54.01, 3.62], [-54.52, 2.31], [-55.97, 2.51], [-56, 1.82],
     [-56.54, 1.9], [-57.28, 3.33], [-57.6, 3.33], [-58.04, 4.06]],
    [[-57.63, -30.22], [-56.98, -30.11], [-53.79, -32.05], [-53.21, -32.73], [-53.65, -33.2], [-53.37, -33.77],
     [-53.81, -34.4], [-54.94, -34.95], [-56.22, -34.86], [-57.82, -34.46], [-58.43, -33.91]],
    [[-71.33, 11.78], [-71.95, 11.42], [-71.63, 10.45], [-72.07, 9.87], [-71.7, 9.07], [-71.26, 9.14],
     [-71.04, 9.86], [-71.4, 10.97], [-70.16, 11.38], [-70.29, 11.85], [-69.94, 12.16], [-69.58, 11.46],
     [-68.88, 11.44], [-68.19, 10.55], [-66.23, 10.65], [-64.89, 10.08], [-64.32, 10.64], [-61.88, 10.72],
     [-62.73, 10.42], [-62.39, 9.95], [-60.83, 9.38], [-60.67, 8.58], [-59.76, 8.37], [-60.55, 7.78],
     [-60.3, 7.04], [-61.16, 6.7], [-61.41, 5.96], [-60.6, 4.92], [-63.09, 3.77], [-64.82, 4.06], [-64.37, 3.8],
     [-64.27, 2.5], [-63.37, 2.2], [-65.55, 0.79], [-66.33, 0.72], [-67.81, 2.82], [-67.3, 3.32], [-67.82, 4.5],
     [-67.34, 6.1], [-69.39, 6.1], [-70.09, 6.96], [-71.96, 6.99], [-72.44, 7.42], [-72.79, 9.09], [-73.3, 9.15],
     [-72.91, 10.45], [-71.97, 11.61]]
  ];
  const CONTORNO_MUNDO = [
    [[-45.15, -78.05], [-43.33, -80.03], [-54.16, -80.63], [-48.66, -78.05]],
    [[-180, -84.71], [-169.95, -83.88], [-158.07, -85.37], [-143.11, -85.04], [-153.59, -83.69],
     [-152.86, -82.04], [-156.84, -81.1], [-146.42, -80.34], [-155.33, -79.06], [-158.36, -76.89],
     [-151.33, -77.4], [-144.91, -75.2], [-113.94, -73.72], [-107.56, -75.18], [-100.12, -74.87],
     [-103.68, -72.62], [-76.22, -73.97], [-68.94, -73.01], [-67.14, -72.05], [-68.54, -69.72], [-67.25, -66.88],
     [-57.81, -63.27], [-65.67, -67.95], [-61.81, -70.72], [-60.83, -73.7], [-70.6, -76.64], [-77.24, -76.71],
     [-73.65, -77.91], [-78.03, -79.18], [-58.22, -83.22], [-28.55, -80.34], [-29.68, -79.26], [-35.64, -79.46],
     [-35.78, -78.34], [-17.52, -75.13], [-15.45, -73.15], [-6.87, -70.93], [27.09, -70.46], [33.87, -68.5],
     [38.65, -69.78], [54.54, -65.82], [61.43, -67.95], [68.89, -67.93], [69.67, -69.23], [67.81, -70.3],
     [69.06, -70.68], [67.95, -71.85], [69.87, -72.26], [73.86, -69.88], [87.99, -66.21], [95.78, -67.39],
     [102.83, -65.56], [106.18, -66.94], [113.6, -65.88], [119.83, -67.27], [135.07, -65.31], [137.46, -66.96],
     [145.49, -66.91], [171.21, -71.7], [163.57, -76.24], [167, -78.75], [161.77, -79.16], [159.79, -80.95],
     [169.41, -83.83], [178.28, -84.47]],
    [[173.02, -40.92], [174.25, -41.77], [170.62, -45.91], [166.68, -46.22]],
    [[50.06, -13.56], [47.1, -24.94], [44.04, -24.99], [43.25, -22.06], [44.45, -16.22], [47.71, -14.59],
     [49.2, -12.04]],
    [[143.56, -13.76], [145.37, -14.99], [146.39, -18.96], [153.14, -26.07], [153.09, -30.92], [150, -37.43],
     [146.32, -39.04], [140.64, -38.02], [138.21, -34.39], [136.83, -35.26], [137.81, -32.9], [135.99, -34.89],
     [131.33, -31.5], [118.03, -35.06], [115.03, -34.2], [115.69, -31.61], [113.34, -26.12], [114.23, -26.3],
     [114.15, -21.76], [120.86, -19.68], [125.69, -14.23], [129.62, -14.97], [130.62, -12.54], [132.58, -12.11],
     [131.82, -11.27], [136.49, -11.86], [135.5, -15], [140.22, -17.71], [142.52, -10.67]],
    [[134.14, -1.15], [135.46, -3.37], [138.33, -1.7], [144.58, -3.86], [150.69, -10.58], [144.74, -7.63],
     [142.63, -9.33], [137.61, -8.41], [138.67, -7.32], [137.93, -5.39], [132.98, -4.11], [131.99, -2.82],
     [133.7, -2.21], [130.52, -0.94]],
    [[125.24, 1.42], [120.18, 0.24], [120.93, -1.41], [123.34, -0.62], [121.51, -1.91], [123.16, -5.34],
     [120.97, -2.63], [120.43, -5.53], [119.37, -5.38], [120.03, 0.57]],
    [[105.82, -5.85], [102.58, -4.22], [95.29, 5.48], [97.48, 5.25], [103.84, 0.1], [106.11, -3.06]],
    [[117.87, 1.83], [119, 0.9], [117.81, 0.78], [116.15, -4.01], [110.22, -2.93], [109.09, -0.46],
     [109.66, 2.01], [113, 3.1], [116.73, 6.92], [119.18, 5.41], [117.31, 3.24]],
    [[140.98, 37.14], [140.25, 35.14], [135.79, 33.46], [135.08, 34.6], [130.99, 33.89], [132, 33.15],
     [130.2, 31.42], [129.41, 33.3], [132.62, 35.43], [135.68, 35.53], [141.37, 41.38]],
    [[-56.13, 50.69], [-56.8, 49.81], [-53.48, 49.25], [-53.07, 46.66], [-54.24, 47.75], [-59.27, 47.6],
     [-55.41, 51.59]],
    [[-3, 58.63], [-4.07, 57.55], [-1.96, 57.68], [-3.12, 55.97], [1.68, 52.74], [1.45, 51.29], [-5.24, 49.96],
     [-3.41, 51.43], [-5.27, 51.99], [-4.58, 53.5], [-2.95, 53.98], [-6.15, 56.78], [-5.01, 58.63]],
    [[-14.51, 66.46], [-13.61, 65.13], [-18.66, 63.5], [-22.76, 63.96], [-21.78, 64.4], [-23.96, 64.89],
     [-22.23, 65.38], [-24.33, 65.61]],
    [[-180, 68.96], [-174.34, 66.34], [-169.9, 65.98], [-172.95, 64.25], [-179.88, 65.87], [179.99, 64.97],
     [177.41, 64.61], [179.23, 62.3], [170.33, 59.88], [163.54, 59.87], [162.02, 58.24], [163.19, 57.62],
     [162.12, 54.85], [156.79, 51.01], [155.92, 56.77], [164.47, 62.55], [160.12, 60.55], [159.3, 61.77],
     [156.72, 61.43], [154.22, 59.76], [155.04, 59.15], [142.2, 59.04], [135.13, 54.73], [139.9, 54.19],
     [141.38, 52.24], [138.22, 46.31], [127.53, 39.76], [129.09, 35.08], [126.49, 34.39], [126.86, 36.89],
     [124.71, 38.11], [125.32, 39.55], [121.05, 38.9], [121.64, 40.95], [118.04, 39.2], [118.91, 37.45],
     [122.36, 37.46], [119.15, 34.91], [121.91, 31.69], [121.68, 28.23], [115.89, 22.78], [110.44, 20.34],
     [108.52, 21.72], [105.88, 19.75], [109.33, 13.43], [109.2, 11.67], [105.16, 8.6], [105.08, 9.92],
     [100.1, 13.41], [99.22, 9.24], [102.96, 5.53], [104.23, 1.29], [101.39, 2.76], [98.34, 7.79], [97.16, 16.93],
     [94.19, 16.04], [94.33, 18.21], [91.42, 22.77], [86.98, 21.5], [80.33, 15.9], [79.86, 10.36], [77.54, 7.97],
     [73.53, 15.99], [72.63, 21.36], [70.47, 20.88], [66.37, 25.42], [57.4, 25.74], [56.97, 26.97],
     [51.52, 27.87], [50.11, 30.15], [47.98, 29.98], [51.8, 24.02], [54.01, 24.12], [56.36, 26.4], [56.85, 24.24],
     [59.81, 22.31], [55.27, 17.23], [43.48, 12.64], [42.65, 16.78], [34.63, 28.06], [34.92, 29.5],
     [33.92, 27.65], [32.42, 29.85], [37.48, 18.61], [42.72, 11.74], [44.61, 10.44], [51.11, 12.02],
     [51.05, 10.64], [47.74, 4.22], [39.2, -4.68], [40.78, -14.69], [34.79, -19.78], [35.46, -24.12],
     [32.57, -25.73], [32.2, -28.75], [28.22, -32.77], [19.61, -34.82], [11.8, -18.07], [13.69, -10.73],
     [11.91, -5.04], [8.8, -1.11], [9.41, 3.73], [5.9, 4.26], [4.33, 6.27], [-9.01, 4.83], [-16.61, 12.17],
     [-17.62, 14.73], [-16.15, 18.11], [-16.97, 21.89], [-5.93, 35.76], [-2.17, 35.17], [9.51, 37.35],
     [11.1, 36.9], [10.34, 33.79], [19.09, 30.27], [21.54, 32.84], [33.77, 30.97], [36.16, 36.65], [27.64, 36.66],
     [26.17, 39.46], [33.51, 42.02], [38.35, 40.95], [41.7, 41.96], [36.68, 45.24], [39.12, 47.26],
     [34.96, 46.27], [36.33, 45.11], [33.88, 44.36], [32.45, 45.33], [33.3, 46.08], [30.75, 46.58],
     [27.68, 42.58], [28.81, 41.06], [22.63, 40.26], [24.04, 37.65], [22.49, 36.41], [19.54, 41.72],
     [13.14, 45.74], [12.59, 44.09], [18.48, 40.17], [16.87, 40.44], [16.1, 37.99], [15.41, 40.05], [8.89, 44.37],
     [3.1, 43.07], [-2.15, 36.67], [-8.9, 36.87], [-9.39, 43.03], [-1.38, 44.02], [-1.19, 46.01], [-4.59, 48.68],
     [-1.62, 48.64], [-1.94, 49.78], [8.12, 53.53], [8.54, 57.11], [10.58, 57.73], [9.65, 55.47], [10.94, 54.01],
     [19.66, 54.43], [21.27, 55.19], [21.58, 57.41], [24.12, 57.03], [23.34, 59.19], [29.12, 60.03],
     [21.32, 60.72], [21.54, 63.19], [25.4, 65.11], [22.18, 65.72], [17.85, 62.75], [17.12, 61.34],
     [18.79, 60.08], [15.88, 56.1], [12.94, 55.36], [10.36, 59.47], [5.66, 58.59], [5.91, 62.62], [19.18, 69.82],
     [24.55, 71.03], [28.16, 71.19], [41.06, 67.46], [38.38, 66], [33.18, 66.63], [37.01, 63.85], [37.18, 65.14],
     [39.59, 64.52], [42.09, 66.48], [43.95, 66.07], [43.45, 68.57], [46.25, 68.25], [46.35, 66.67],
     [53.72, 68.86], [59.94, 68.28], [60.55, 69.85], [68.51, 68.09], [66.7, 71.03], [69.19, 72.84],
     [72.59, 72.78], [71.85, 71.41], [73.67, 68.41], [71.28, 66.32], [72.42, 66.17], [75.05, 67.76],
     [73.1, 71.45], [74.66, 72.83], [76.36, 71.15], [77.58, 72.27], [81.5, 71.75], [80.51, 73.65], [104.35, 77.7],
     [114.13, 75.85], [109.4, 74.18], [126.98, 73.57], [131.29, 70.79], [132.25, 71.84], [139.87, 71.49],
     [139.15, 72.42], [140.47, 72.85], [159, 70.87], [160.94, 69.44], [178.6, 69.4]],
    [[-90.55, 69.5], [-87.35, 67.2], [-85.52, 69.88], [-82.62, 69.66], [-81.26, 67.6], [-85.77, 66.56],
     [-93.16, 62.02], [-94.68, 58.95], [-92.3, 57.09], [-82.27, 55.15], [-79.91, 51.21], [-78.6, 52.56],
     [-79.83, 54.67], [-76.54, 56.53], [-78.52, 58.81], [-77.34, 59.85], [-78.11, 62.32], [-73.84, 62.44],
     [-69.59, 61.06], [-69.29, 58.96], [-67.65, 58.21], [-64.58, 60.34], [-61.8, 56.34], [-57.33, 54.63],
     [-55.68, 52.15], [-60.03, 50.24], [-66.4, 50.23], [-71.11, 46.82], [-65.05, 49.23], [-64.47, 46.24],
     [-61.52, 45.88], [-60.52, 47.01], [-59.8, 45.92], [-65.36, 43.55], [-66.16, 44.47], [-64.42, 45.29],
     [-67.14, 45.14], [-70.69, 43.03], [-69.96, 41.64], [-75.53, 39.5], [-75.94, 37.22], [-76.35, 39.15],
     [-75.73, 35.55], [-81.34, 31.44], [-80.38, 25.21], [-84.1, 30.09], [-93.85, 29.71], [-96.59, 28.31],
     [-97.87, 22.44], [-96.29, 19.32], [-94.43, 18.14], [-92.04, 18.71], [-90.28, 21], [-87.05, 21.54],
     [-88.93, 15.89], [-83.41, 15.27], [-83.81, 11.1], [-81.44, 8.79], [-76.84, 8.64], [-71.75, 12.44],
     [-71.7, 9.07], [-69.94, 12.16], [-68.19, 10.56], [-61.88, 10.72], [-62.39, 9.95], [-57.15, 5.97],
     [-51.32, 4.2], [-50.39, -0.08], [-44.91, -1.55], [-44.58, -2.69], [-39.98, -2.87], [-35.6, -5.15],
     [-34.73, -7.34], [-38.67, -13.06], [-40.95, -21.94], [-47.65, -24.89], [-48.89, -28.67], [-53.81, -34.4],
     [-58.43, -33.91], [-56.79, -36.9], [-59.23, -38.72], [-62.34, -38.83], [-62.75, -41.03], [-65.12, -41.06],
     [-63.46, -42.56], [-67.29, -45.55], [-65.99, -48.13], [-69.14, -50.73], [-68.15, -52.35], [-71.01, -53.83],
     [-74.95, -52.26], [-75.61, -48.67], [-74.13, -46.94], [-75.65, -46.65], [-72.72, -42.38], [-74.33, -43.23],
     [-71.44, -32.42], [-70.16, -19.76], [-71.46, -17.36], [-76.01, -14.65], [-81.25, -6.14], [-79.77, -2.66],
     [-80.93, -1.06], [-77.13, 3.85], [-78.18, 8.32], [-79.56, 8.93], [-80.89, 7.22], [-85.66, 9.93],
     [-87.49, 13.3], [-103.5, 18.29], [-105.49, 19.95], [-106.03, 22.77], [-114.78, 31.8], [-110.03, 22.82],
     [-124.4, 40.31], [-124.69, 48.18], [-122.59, 47.1], [-122.84, 49], [-127.44, 50.83], [-134.08, 58.12],
     [-147.11, 60.89], [-151.71, 59.16], [-150.62, 61.28], [-158.43, 55.99], [-164.79, 54.4], [-157.04, 58.92],
     [-161.97, 58.67], [-166.12, 61.5], [-160.78, 64.79], [-168.11, 65.67], [-161.68, 66.12], [-166.76, 68.36],
     [-156.58, 71.36], [-136.5, 68.9], [-128.14, 70.48], [-108.88, 67.38], [-106.15, 68.8], [-101.45, 67.65],
     [-97.67, 68.58], [-96.13, 67.29], [-94.23, 69.07], [-96.47, 70.09], [-95.21, 71.92]],
    [[-114.17, 73.12], [-108.19, 71.65], [-108.4, 73.09], [-106.52, 73.08], [-101.09, 69.59], [-113.31, 68.54],
     [-117.34, 69.96], [-112.42, 70.37], [-119.4, 71.56]],
    [[-86.56, 73.16], [-82.32, 73.75], [-80.75, 72.06], [-72.24, 71.56], [-66.97, 69.19], [-68.81, 68.72],
     [-61.85, 66.86], [-63.92, 65], [-68.01, 66.26], [-64.67, 63.39], [-68.78, 63.75], [-66.17, 61.93],
     [-74.84, 64.68], [-77.71, 64.23], [-77.9, 65.31], [-73.96, 65.46], [-72.93, 67.73], [-78.96, 70.17],
     [-89.89, 71.22], [-89.44, 73.13], [-85.83, 73.8]],
    [[-120.46, 71.4], [-125.93, 71.87], [-123.94, 73.68], [-124.92, 74.29], [-115.51, 73.47]],
    [[-108.21, 76.2], [-105.71, 75.48], [-112.22, 74.42], [-117.71, 75.22], [-115.4, 76.48]],
    [[57.53, 70.72], [51.46, 72.02], [55.63, 75.08], [68.85, 76.54], [58.48, 74.31], [55.42, 72.37]],
    [[-94.68, 77.1], [-79.83, 74.92], [-89.77, 74.52], [-97.12, 76.75]],
    [[18.25, 79.7], [21.54, 78.96], [15.91, 76.77], [10.45, 79.65]],
    [[-87.02, 79.66], [-85.82, 79.34], [-90.81, 78.22], [-96.71, 80.16], [-92.41, 81.26]],
    [[-68.5, 83.11], [-61.85, 82.63], [-76.91, 79.32], [-75.39, 78.53], [-80.56, 76.18], [-89.49, 76.47],
     [-88.26, 77.9], [-84.98, 77.54], [-87.96, 78.37], [-85.1, 79.35], [-86.93, 80.25], [-81.85, 80.46],
     [-91.59, 81.9]],
    [[-27.1, 83.52], [-20.85, 82.73], [-31.9, 82.2], [-12.21, 81.29], [-20.05, 80.18], [-17.73, 80.13],
     [-19.7, 78.75], [-18.47, 76.98], [-21.68, 76.63], [-19.83, 76.1], [-20.67, 75.16], [-19.37, 74.3],
     [-23.57, 73.31], [-22.3, 72.18], [-24.79, 72.33], [-21.75, 70.66], [-25.54, 71.43], [-26.36, 70.23],
     [-22.35, 70.13], [-39.81, 65.46], [-42.82, 62.68], [-43.38, 60.1], [-48.26, 60.86], [-51.63, 63.63],
     [-53.97, 67.19], [-50.87, 69.93], [-54.68, 69.61], [-54.36, 70.82], [-51.39, 70.57], [-55.83, 71.66],
     [-54.72, 72.59], [-58.59, 75.52], [-68.5, 76.06], [-71.4, 77.01], [-66.76, 77.38], [-73.3, 78.04],
     [-65.71, 79.4], [-68.02, 80.12], [-62.65, 81.77], [-44.52, 81.66], [-46.76, 82.63]]
  ];
  // Extensões do mapa, da menor para a maior. A cena escolhe a
  // menor que contém todos os pinos: só ES mantém o mapa estadual;
  // fora do ES amplia para Brasil, América do Sul ou mundo. Pino
  // nenhum é preso na borda fingindo posição.
  const MAPAS_LOCAIS = {
    es: {
      rotulo: 'ESPÍRITO SANTO', nome: 'Espírito Santo', aria: 'Mapa do Espírito Santo',
      contornos: [CONTORNO_ES], caixaGeo: CAIXA_ES, latMedia: -19.6, tolerancia: 0.18
    },
    brasil: {
      rotulo: 'BRASIL', nome: 'Brasil', aria: 'Mapa do Brasil',
      contornos: CONTORNO_BRASIL,
      caixaGeo: { lngMin: -74.2, lngMax: -34.4, latMin: -33.9, latMax: 5.4 },
      latMedia: -14.2, tolerancia: 0.7
    },
    americaSul: {
      rotulo: 'AMÉRICA DO SUL', nome: 'América do Sul', aria: 'Mapa da América do Sul',
      contornos: CONTORNO_AMERICA_SUL,
      caixaGeo: { lngMin: -82.5, lngMax: -34.0, latMin: -56.5, latMax: 13.0 },
      latMedia: -21.5, tolerancia: 0.8
    },
    mundo: {
      rotulo: 'MUNDO', nome: 'mundo', aria: 'Mapa do mundo',
      contornos: CONTORNO_MUNDO,
      caixaGeo: { lngMin: -180, lngMax: 180, latMin: -58, latMax: 85 },
      latMedia: 13, tolerancia: 2.5
    }
  };
  function distanciaSegmentoGeo(lng, lat, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = (dx || dy)
      ? Math.max(0, Math.min(1, ((lng - a[0]) * dx + (lat - a[1]) * dy) / (dx * dx + dy * dy)))
      : 0;
    return Math.hypot(lng - (a[0] + t * dx), lat - (a[1] + t * dy));
  }
  // Dentro do contorno ou perto o bastante da costa simplificada
  // (cidade litorânea não pode cair fora por simplificação).
  const _caixasContorno = new WeakMap();
  function caixaContorno(poligono) {
    let caixa = _caixasContorno.get(poligono);
    if (!caixa) {
      caixa = { lngMin: Infinity, lngMax: -Infinity, latMin: Infinity, latMax: -Infinity };
      poligono.forEach(([lng, lat]) => {
        if (lng < caixa.lngMin) caixa.lngMin = lng;
        if (lng > caixa.lngMax) caixa.lngMax = lng;
        if (lat < caixa.latMin) caixa.latMin = lat;
        if (lat > caixa.latMax) caixa.latMax = lat;
      });
      _caixasContorno.set(poligono, caixa);
    }
    return caixa;
  }
  function dentroContornos(lng, lat, contornos, tolerancia) {
    for (const poligono of contornos) {
      const caixa = caixaContorno(poligono);
      const margem = tolerancia || 0;
      if (lng < caixa.lngMin - margem || lng > caixa.lngMax + margem ||
          lat < caixa.latMin - margem || lat > caixa.latMax + margem) continue;
      let dentro = false;
      let menorDistancia = Infinity;
      for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
        const a = poligono[i], b = poligono[j];
        if (((a[1] > lat) !== (b[1] > lat)) &&
            lng < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) dentro = !dentro;
        if (tolerancia) {
          const d = distanciaSegmentoGeo(lng, lat, a, b);
          if (d < menorDistancia) menorDistancia = d;
        }
      }
      if (dentro || menorDistancia <= tolerancia) return true;
    }
    return false;
  }
  function caixaGeoMundo(comPino) {
    // Recorte atlântico fixo e legível quando os pontos estão entre
    // América/Europa/África: América do Sul inteira de um lado,
    // Europa e África do outro, sem linhas de corte atravessando o
    // meio da cena. Lisboa cai sobre Portugal, o ES sobre o Brasil.
    // Fora dessa faixa (Ásia, Oceania, travessia do Pacífico), o
    // planisfério inteiro, com os pinos nas posições reais.
    const atlantico = comPino.every((l) =>
      l.lng >= -88 && l.lng <= 38 && l.lat >= -58 && l.lat <= 74);
    if (atlantico) {
      return { lngMin: -84, lngMax: 34, latMin: -57, latMax: 73, atlantico: true };
    }
    return { lngMin: -180, lngMax: 180, latMin: -58, latMax: 85, atlantico: false };
  }
  // Classifica os pinos e escolhe a extensão. Quem ficar fora da
  // caixa escolhida (ex.: latitude extrema) volta em foraDoMapa,
  // para aparecer no ranking sem pino falso.
  function classificarMapaLocais(comPino) {
    const pinos = (comPino || []).filter((l) => l && isFinite(l.lng) && isFinite(l.lat));
    if (!pinos.length) return { extensao: null, mapa: null, desenhaveis: [], foraDoMapa: [] };
    let extensao = 'mundo';
    if (pinos.every((l) => dentroContornos(l.lng, l.lat, MAPAS_LOCAIS.es.contornos, MAPAS_LOCAIS.es.tolerancia))) {
      extensao = 'es';
    } else if (pinos.every((l) => dentroContornos(l.lng, l.lat, MAPAS_LOCAIS.brasil.contornos, MAPAS_LOCAIS.brasil.tolerancia))) {
      extensao = 'brasil';
    } else if (pinos.every((l) => dentroContornos(l.lng, l.lat, MAPAS_LOCAIS.americaSul.contornos, MAPAS_LOCAIS.americaSul.tolerancia))) {
      extensao = 'americaSul';
    }
    const mapa = { ...MAPAS_LOCAIS[extensao] };
    if (extensao === 'mundo') {
      mapa.caixaGeo = caixaGeoMundo(pinos);
      mapa.latMedia = (mapa.caixaGeo.latMin + mapa.caixaGeo.latMax) / 2;
      if (mapa.caixaGeo.atlantico) {
        mapa.rotulo = 'MUNDO · ATLÂNTICO';
        mapa.nome = 'mundo, recorte atlântico';
        mapa.aria = 'Mapa do mundo, recorte atlântico';
      }
    }
    const g = mapa.caixaGeo;
    const desenhaveis = pinos.filter((l) =>
      l.lng >= g.lngMin && l.lng <= g.lngMax && l.lat >= g.latMin && l.lat <= g.latMax);
    const foraDoMapa = pinos.filter((l) => !desenhaveis.includes(l));
    return { extensao, mapa, desenhaveis, foraDoMapa };
  }
  // No mapa ampliado (Brasil/América do Sul/mundo), os lugares do ES
  // são próximos demais para pinos individuais: afastá-los para
  // caber espalharia Casa/Trabalho por outros estados/países,
  // fingindo outra cidade. Acima de 3 lugares capixabas, eles viram
  // um marcador de cluster sobre o Espírito Santo ("15 lugares no
  // ES"), ligado à ampliação estadual onde cada pino aparece. Os
  // lugares de fora ficam nas coordenadas reais, com deslocamento
  // de exibição pequeno e linha-guia para o ponto verdadeiro.
  function agruparPinosMapa(classificacao) {
    const desenhaveis = (classificacao && classificacao.desenhaveis) || [];
    const noES = desenhaveis.filter((item) =>
      dentroContornos(item.lng, item.lat, MAPAS_LOCAIS.es.contornos, MAPAS_LOCAIS.es.tolerancia));
    // Poucos lugares no ES só aparecem individualmente se estiverem
    // longe um do outro; Casa e Trabalho, praticamente no mesmo
    // ponto, também viram cluster em vez de se separarem à força.
    const pertoDemais = noES.some((a, i) => noES.slice(i + 1).some((b) =>
      Math.hypot(a.lng - b.lng, a.lat - b.lat) < 0.4));
    if (!classificacao || classificacao.extensao === 'es' ||
        (noES.length <= 3 && !pertoDemais)) {
      return { individuais: desenhaveis, clusterES: null, noES };
    }
    const mediana = (valores) => {
      const ordenados = valores.slice().sort((a, b) => a - b);
      const meio = Math.floor(ordenados.length / 2);
      return ordenados.length % 2
        ? ordenados[meio]
        : (ordenados[meio - 1] + ordenados[meio]) / 2;
    };
    let lng = mediana(noES.map((item) => item.lng));
    let lat = mediana(noES.map((item) => item.lat));
    if (!dentroContornos(lng, lat, MAPAS_LOCAIS.es.contornos, 0)) {
      // Mediana fora da forma do estado: centro seguro do ES.
      lng = -40.65; lat = -19.85;
    }
    const posicoes = noES.map((item) => item.posicao).sort((a, b) => a - b);
    return {
      individuais: desenhaveis.filter((item) => !noES.includes(item)),
      noES,
      clusterES: {
        locais: noES,
        total: noES.length,
        lng, lat,
        minutos: noES.reduce((soma, item) => soma + (item.minutos || 0), 0),
        sessoes: noES.reduce((soma, item) => soma + (item.sessoes || 0), 0),
        primeiraData: noES.map((item) => item.primeiraData || '').filter(Boolean).sort()[0] || '',
        rotulo: fmt(noES.length) + ' lugares no ES',
        faixa: posicoes.length > 1
          ? 'nº ' + posicoes[0] + '–' + posicoes[posicoes.length - 1]
          : 'nº ' + posicoes[0]
      }
    };
  }
  // Recorta um polígono geográfico na caixa do mapa. Sem isso, um
  // continente que sai do recorte (África/Europa no Atlântico)
  // viraria um retângulo ao prender os pontos na borda.
  function recortarPoligonoGeo(poligono, g) {
    const bordas = [
      { dentro: (q) => q[0] >= g.lngMin, cruza: (a, b) => [g.lngMin, a[1] + ((b[1] - a[1]) * (g.lngMin - a[0])) / (b[0] - a[0])] },
      { dentro: (q) => q[0] <= g.lngMax, cruza: (a, b) => [g.lngMax, a[1] + ((b[1] - a[1]) * (g.lngMax - a[0])) / (b[0] - a[0])] },
      { dentro: (q) => q[1] >= g.latMin, cruza: (a, b) => [a[0] + ((b[0] - a[0]) * (g.latMin - a[1])) / (b[1] - a[1]), g.latMin] },
      { dentro: (q) => q[1] <= g.latMax, cruza: (a, b) => [a[0] + ((b[0] - a[0]) * (g.latMax - a[1])) / (b[1] - a[1]), g.latMax] }
    ];
    let pontos = poligono.slice();
    bordas.forEach((borda) => {
      const saida = [];
      pontos.forEach((atual, i) => {
        const anterior = pontos[(i + pontos.length - 1) % pontos.length];
        const atualDentro = borda.dentro(atual);
        const anteriorDentro = borda.dentro(anterior);
        if (atualDentro) {
          if (!anteriorDentro) saida.push(borda.cruza(anterior, atual));
          saida.push(atual);
        } else if (anteriorDentro) {
          saida.push(borda.cruza(anterior, atual));
        }
      });
      pontos = saida;
    });
    return pontos;
  }
  function projetarMapa(lng, lat, caixa, mapa) {
    // Projeção equirretangular com correção do cosseno da latitude
    // média e ajuste "contain": o território nunca estica nem
    // achata, qualquer que seja a caixa ou a extensão.
    const g = mapa.caixaGeo;
    const cosLat = Math.max(0.25, Math.cos((mapa.latMedia * Math.PI) / 180));
    const larguraGeo = (g.lngMax - g.lngMin) * cosLat;
    const alturaGeo = g.latMax - g.latMin;
    const escala = Math.min(caixa.largura / larguraGeo, caixa.altura / alturaGeo);
    const larguraMapa = larguraGeo * escala;
    const alturaMapa = alturaGeo * escala;
    const origemX = caixa.x + (caixa.largura - larguraMapa) / 2;
    const origemY = caixa.y + (caixa.altura - alturaMapa) / 2;
    return {
      x: origemX + (lng - g.lngMin) * cosLat * escala,
      y: origemY + (g.latMax - lat) * escala
    };
  }
  function projetarES(lng, lat, caixa) {
    return projetarMapa(lng, lat, caixa, MAPAS_LOCAIS.es);
  }
  // Volta de um ponto da tela para lng/lat (para conferir se o
  // afastamento de exibição empurrou o pino para fora do território).
  function desprojetarMapa(x, y, caixa, mapa) {
    const g = mapa.caixaGeo;
    const cosLat = Math.max(0.25, Math.cos((mapa.latMedia * Math.PI) / 180));
    const larguraGeo = (g.lngMax - g.lngMin) * cosLat;
    const alturaGeo = g.latMax - g.latMin;
    const escala = Math.min(caixa.largura / larguraGeo, caixa.altura / alturaGeo);
    const origemX = caixa.x + (caixa.largura - larguraGeo * escala) / 2;
    const origemY = caixa.y + (caixa.altura - alturaGeo * escala) / 2;
    return {
      lng: g.lngMin + (x - origemX) / (cosLat * escala),
      lat: g.latMax - (y - origemY) / escala
    };
  }
  function dadosLocais(resumo) {
    const bruto = (resumo && resumo.locaisLeitura) || {};
    const locais = (Array.isArray(bruto.locais) ? bruto.locais : [])
      .filter((l) => l && limpo(l.nomeExibicao || l.nome))
      .map((l, i) => ({
        nome: limpo(l.nome), nomeExibicao: limpo(l.nomeExibicao || l.nome),
        sessoes: Number(l.sessoes) || 0, paginas: Number(l.paginas) || 0,
        minutos: Number(l.minutos) || 0,
        horas: Number(l.horas) || Math.round(((Number(l.minutos) || 0) / 60) * 10) / 10,
        primeiraData: l.primeiraData || '', ultimaData: l.ultimaData || '',
        lat: isFinite(Number(l.lat)) && l.lat !== null ? Number(l.lat) : null,
        lng: isFinite(Number(l.lng)) && l.lng !== null ? Number(l.lng) : null,
        temPino: !!l.temPino && l.lat !== null && l.lng !== null,
        aproximado: !!l.aproximado, posicao: i + 1
      }));
    return {
      locais,
      comPino: locais.filter((l) => l.temPino),
      semPino: locais.filter((l) => !l.temPino),
      totalLocais: Number(bruto.totalLocais) || locais.length,
      sessoesComLocal: Number(bruto.sessoesComLocal) || 0,
      sessoesSemLocal: Number(bruto.sessoesSemLocal) || 0
    };
  }
  function temLocais(resumo) {
    return dadosLocais(resumo).locais.length > 0;
  }
  function detalheLocal(local) {
    const partes = [];
    if (local.sessoes) partes.push(fmt(local.sessoes) + (local.sessoes === 1 ? ' sessão' : ' sessões'));
    if (local.minutos >= 60) partes.push(fmt1(local.horas) + 'h');
    else if (local.minutos > 0) partes.push(fmt(local.minutos) + ' min');
    if (local.paginas) partes.push(fmt(local.paginas) + ' pág.');
    return partes.join(' · ');
  }
  // Posições dos pinos no mapa da extensão escolhida, com
  // afastamento determinístico só de exibição quando pontos
  // vizinhos cairiam um sobre o outro. O afastamento nunca empurra
  // um pino para fora do território nem da caixa do mapa; a
  // linha-guia mostra o ponto real quando ele se desloca.
  function posicoesPinosMapa(locais, caixa, mapa, opcoes) {
    const territorio = mapa || MAPAS_LOCAIS.es;
    const raioBase = (opcoes && opcoes.raioBase) || 16;
    const raioExtra = (opcoes && opcoes.raioExtra) || 20;
    const folga = (opcoes && opcoes.folga) || 10;
    // Teto de deslocamento: em mapa grande, o aglomerado capixaba
    // não pode se espalhar pelo país; quem detalha é a ampliação.
    const afastamentoMax = (opcoes && opcoes.afastamentoMax) || Infinity;
    const maxMinutos = Math.max(1, ...locais.map((l) => l.minutos));
    const pontos = locais.map((local) => {
      const p = projetarMapa(local.lng, local.lat, caixa, territorio);
      return {
        local,
        origemX: p.x, origemY: p.y,
        x: Math.max(caixa.x + 24, Math.min(caixa.x + caixa.largura - 24, p.x)),
        y: Math.max(caixa.y + 24, Math.min(caixa.y + caixa.altura - 24, p.y)),
        raio: raioBase + Math.sqrt(local.minutos / maxMinutos) * raioExtra
      };
    });
    const tolerancia = territorio === MAPAS_LOCAIS.es ? 0 : territorio.tolerancia;
    for (let rodada = 0; rodada < 220; rodada++) {
      let mexeu = false;
      for (let i = 0; i < pontos.length; i++) {
        for (let j = i + 1; j < pontos.length; j++) {
          const a = pontos[i], b = pontos[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          const minimo = a.raio + b.raio + folga;
          if (dist >= minimo) continue;
          if (dist < 0.01) { dx = (j - i) * 7; dy = ((j % 3) - 1) * 9; dist = Math.hypot(dx, dy) || 1; }
          const empurrao = (minimo - dist) / 2;
          const ux = dx / dist, uy = dy / dist;
          const antes = [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
          a.x -= ux * empurrao; a.y -= uy * empurrao;
          b.x += ux * empurrao; b.y += uy * empurrao;
          [a, b].forEach((ponto, k) => {
            ponto.x = Math.max(caixa.x + ponto.raio + 4, Math.min(caixa.x + caixa.largura - ponto.raio - 4, ponto.x));
            ponto.y = Math.max(caixa.y + ponto.raio + 4, Math.min(caixa.y + caixa.altura - ponto.raio - 4, ponto.y));
            const deslocX = ponto.x - ponto.origemX;
            const deslocY = ponto.y - ponto.origemY;
            const desloc = Math.hypot(deslocX, deslocY);
            if (desloc > afastamentoMax) {
              ponto.x = ponto.origemX + (deslocX / desloc) * afastamentoMax;
              ponto.y = ponto.origemY + (deslocY / desloc) * afastamentoMax;
            }
            const geo = desprojetarMapa(ponto.x, ponto.y, caixa, territorio);
            if (!dentroContornos(geo.lng, geo.lat, territorio.contornos, tolerancia)) {
              ponto.x = antes[k].x; ponto.y = antes[k].y;
            }
          });
          mexeu = true;
        }
      }
      if (!mexeu) break;
    }
    return pontos;
  }
  function locaisHtml(resumo) {
    const dados = dadosLocais(resumo);
    if (!dados.locais.length) return '';
    const classificacao = classificarMapaLocais(dados.comPino);
    const mapa = classificacao.mapa;
    const foraDoMapa = new Set(classificacao.foraDoMapa.map((l) => l.posicao));
    let svgMapa = '';
    if (mapa && classificacao.desenhaveis.length) {
      // Mini mapa do cartaz na mesma extensão da cena do vídeo:
      // ES, Brasil, América do Sul ou mundo recortado nos pontos.
      const g = mapa.caixaGeo;
      const cosLat = Math.max(0.25, Math.cos((mapa.latMedia * Math.PI) / 180));
      const proporcao = ((g.lngMax - g.lngMin) * cosLat) / (g.latMax - g.latMin);
      const alturaSvg = Math.max(64, Math.min(150, Math.round(100 / proporcao)));
      const caixa = { x: 3, y: 3, largura: 94, altura: alturaSvg - 6 };
      const poligonoSvg = (poligono, classe) => {
        const recortado = recortarPoligonoGeo(poligono, g);
        if (recortado.length < 3) return '';
        const pontos = recortado.map(([lng, lat]) => {
          const q = projetarMapa(lng, lat, caixa, mapa);
          return q.x.toFixed(1) + ',' + q.y.toFixed(1);
        }).join(' ');
        return '<polygon points="' + pontos + '" class="' + classe + '"></polygon>';
      };
      let destaque = '';
      if (classificacao.extensao === 'brasil') {
        destaque = poligonoSvg(CONTORNO_ES, 'retro-locais-destaque');
      } else if (classificacao.extensao !== 'es') {
        destaque = CONTORNO_BRASIL.map((poligono) =>
          poligonoSvg(poligono, 'retro-locais-destaque')).join('');
      }
      const contornos = mapa.contornos.map((poligono) =>
        poligonoSvg(poligono, 'retro-locais-contorno')).join('');
      // Mesmo agrupamento da cena do vídeo: no mini mapa ampliado,
      // o aglomerado capixaba é um cluster sobre o ES, sem pinos
      // individuais espalhados; os de fora ficam no ponto real.
      const agrupamento = agruparPinosMapa(classificacao);
      const maxMinutos = Math.max(1, ...classificacao.desenhaveis.map((l) => l.minutos));
      let pinos = agrupamento.individuais.map((local) => {
        const q = projetarMapa(local.lng, local.lat, caixa, mapa);
        const r = 2.6 + Math.sqrt(local.minutos / maxMinutos) * 4.6;
        return '<circle cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="' + r.toFixed(1) +
          '" class="retro-local-pino"><title>' + esc(local.nomeExibicao) + '</title></circle>';
      }).join('');
      if (agrupamento.clusterES) {
        const c = agrupamento.clusterES;
        const q = projetarMapa(c.lng, c.lat, caixa, mapa);
        pinos += '<circle cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) +
          '" r="7.5" class="retro-local-pino retro-local-cluster"><title>' +
          esc(c.rotulo) + '</title></circle>' +
          '<text x="' + q.x.toFixed(1) + '" y="' + (q.y + 2.6).toFixed(1) +
          '" class="retro-local-cluster-numero">' + fmt(c.total) + '</text>';
      }
      svgMapa = '<svg class="retro-locais-mapa" viewBox="0 0 100 ' + alturaSvg +
        '" role="img" aria-label="' + esc(mapa.aria) + ' com os lugares de leitura">' +
        contornos + destaque + pinos + '</svg>';
    }
    const topo = dados.locais.slice(0, 4).map((local) =>
      '<li><span class="retro-local-pos">' + local.posicao + '</span>' +
      '<span class="retro-local-nome">' + esc(local.nomeExibicao) + '</span>' +
      '<span class="retro-local-detalhe">' + esc(detalheLocal(local) +
        (foraDoMapa.has(local.posicao) ? ' · fora do mapa' : '')) + '</span></li>').join('');
    const restantes = dados.locais.length - Math.min(4, dados.locais.length);
    const semPinoTotal = dados.semPino.length + classificacao.foraDoMapa.length;
    return '<section class="retro-secao retro-locais">' +
      '<h4 class="retro-secao-titulo">Onde você leu · ' + fmt(dados.totalLocais) +
      (dados.totalLocais === 1 ? ' lugar' : ' lugares') + '</h4>' +
      '<div class="retro-locais-corpo">' + svgMapa +
      '<ol class="retro-locais-lista">' + topo +
      (restantes > 0 ? '<li class="retro-local-resto">+ ' + fmt(restantes) +
        (restantes === 1 ? ' outro lugar' : ' outros lugares') + '</li>' : '') +
      '</ol></div>' +
      '<p class="retro-locais-nota">Pino maior = mais tempo de leitura' +
      (dados.locais.some((l) => l.aproximado) ? ' · Casa e Trabalho aproximados por bairro' : '') +
      (semPinoTotal ? ' · ' + fmt(semPinoTotal) + ' sem pino' : '') + '</p>' +
      '</section>';
  }

  function conquistasHtml(resumo) {
    const c = resumo.conquistas;
    if (!c || !c.noAno) return '';
    let html = '<section class="retro-secao retro-conquistas"><span class="retro-conquistas-icone">🏆</span><div>' +
      '<strong>' + fmt(c.noAno) + (c.noAno === 1 ? ' conquista desbloqueada' : ' conquistas desbloqueadas') + ' em ' + esc(resumo.ano) + '</strong>' +
      '<span>' + fmt(c.total) + ' de ' + fmt(c.catalogo) + ' no total';
    if (c.destaque && c.destaque.nome) html += ' · destaque: ' + esc(limpo(c.destaque.nome));
    return html + '</span></div></section>';
  }

  function livroDoAnoHtml(resumo) {
    const livroDoAno = resumo.livroDoAno;
    if (!livroDoAno) return '';
    return '<section class="retro-secao retro-livro-ano">' + capaHtml(livroDoAno, 'retro-capa-destaque') +
      '<div class="retro-livro-ano-texto"><span class="retro-destaque-rotulo">Livro do ano</span>' +
      '<strong class="retro-livro-ano-titulo">' + esc(limpo(livroDoAno.titulo)) + '</strong>' +
      (livroDoAno.autor ? '<span class="retro-livro-ano-autor">' + esc(limpo(livroDoAno.autor)) + '</span>' : '') +
      estrelas(livroDoAno.nota) +
      (livroDoAno.nota !== null && livroDoAno.nota !== undefined
        ? '<span class="retro-livro-ano-nota">nota ' + esc(fmt1(livroDoAno.nota)) + ' de 5</span>' : '') +
      (criteriosTexto(livroDoAno) ? '<span class="retro-livro-ano-nota">' + esc(criteriosTexto(livroDoAno)) + '</span>' : '') +
      (empateTexto(resumo.livrosDoAnoEmpatados, livroDoAno) ? '<span class="retro-livro-ano-nota">' + esc(empateTexto(resumo.livrosDoAnoEmpatados, livroDoAno)) + '</span>' : '') +
      '</div></section>';
  }

  function cartaoHtml(resumo) {
    const marca = limpo(resumo.marca) || limpo(document.title) || 'calixteca';
    const logo = (document.querySelector('[data-app-logo]') || {}).src || 'img/icons/icon-128x128.png';
    const capas = Array.isArray(resumo.capas) ? resumo.capas : [];
    const nome = limpo(nomeAtual) || limpo(resumo.nomeLeitor);
    const comparacao = comparacoesHtml(resumo);
    const destaques = destaquesHtml(resumo);
    const conquistas = conquistasHtml(resumo);
    const ritmo = resumo.ritmo || {};
    const temRitmo = !!((ritmo.paginasPorMes || []).some((n) => n > 0) || ritmo.maiorSequencia > 1 || resumo.velocidadeMedia > 0);
    const plano = planejarLayout(formatoAtual, capas.length, {
      comparacao: !!comparacao, livro: !!resumo.livroDoAno,
      destaques: !!destaques, ritmo: temRitmo, locais: temLocais(resumo), conquistas: !!conquistas
    });
    const tem = (secao) => plano.secoes.includes(secao);
    const livro = livroDoAnoHtml(resumo);
    // Stories empilha livro do ano e destaques; cartaz/feed põem os dois
    // lado a lado — é o que faz o subconjunto caber sem cortar nada.
    const meio = formatoAtual === 'stories'
      ? (tem('livro') ? livro : '') + (tem('destaques') ? destaques : '')
      : (tem('meio')
        ? '<div class="retro-meio">' + livro + destaques + '</div>'
        : '');
    return '<article id="retrospectiva-cartao" class="retro-cartao retro-formato-' + formatoAtual +
      ' retro-densidade-' + plano.densidade + '">' +
      '<header class="retro-cabecalho">' +
        '<p class="retro-marca-topo">' + esc(marca) + ' apresenta</p>' +
        '<h3 class="retro-titulo">Retrospectiva de leitura</h3>' +
        '<div class="retro-ano">' + esc(resumo.ano) + '</div>' +
        '<p class="retro-leitor"' + (nome ? '' : ' hidden') + '>' + esc(nome) + '</p>' +
      '</header>' +
      '<section class="retro-numeros">' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.livrosFinalizados) + '</strong><span>livros finalizados</span></div>' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.paginasLidas) + '</strong><span>páginas lidas</span></div>' +
        '<div class="retro-numero-item"><strong>' + esc(fmt1(resumo.horasLidas)) + 'h</strong><span>de leitura</span></div>' +
        '<div class="retro-numero-item"><strong>' + fmt(resumo.diasComLeitura) + '</strong><span>dias com leitura</span></div>' +
      '</section>' +
      (tem('comparacao') ? comparacao : '') +
      (capas.length
        ? '<section class="retro-secao retro-capas-secao"><h4 class="retro-secao-titulo">Os livros do ano</h4>' +
          '<div class="retro-capas" style="--retro-colunas:' + plano.colunas + '">' +
          capas.map((c) => capaHtml(c, 'retro-capa-grade')).join('') + '</div></section>'
        : '') +
      meio +
      (tem('ritmo') ? ritmoHtml(resumo, 'grafico') : '') +
      (tem('ritmoNotas') ? ritmoHtml(resumo, 'notas') : '') +
      (tem('locais') ? locaisHtml(resumo) : '') +
      (tem('conquistas') ? conquistas : '') +
      '<footer class="retro-rodape"><img src="' + esc(logo) + '" alt="">' + esc(marca) + ' · retrospectiva ' + esc(resumo.ano) + '</footer>' +
      '</article>';
  }

  function renderizar(resumo) {
    pararVideo();
    const corpo = document.getElementById('retrospectiva-corpo');
    const vazio = !resumo.livrosFinalizados && !resumo.paginasLidas && !resumo.diasComLeitura;
    if (vazio) {
      // Mês sem leitura registrada: mensagem honesta, sem vídeo
      // enganoso — mesmo que haja um livro em andamento.
      const atual = ehMes(resumo) && Array.isArray(resumo.livrosAtuais)
        ? resumo.livrosAtuais[0] : null;
      corpo.innerHTML = '<div class="retro-vazio"><div class="retro-vazio-icone">📚</div>' +
        '<h4>Nada por aqui em ' + esc(rotuloPeriodo(resumo)) + ' — ainda</h4>' +
        '<p>' + (ehMes(resumo)
          ? 'Nenhuma leitura registrada neste mês. Quando você registrar sessões, a retrospectiva monta o vídeo do mês com números, capas, livro atual e ritmo.' +
            (atual ? ' Você está lendo “' + esc(limpo(atual.titulo)) + '” — ele entra na retrospectiva do mês em que houver leitura registrada.' : '')
          : 'Quando você finalizar livros e registrar sessões neste ano, a retrospectiva monta o cartaz e o vídeo com capas, destaques e ritmo.') +
        '</p></div>';
      definirBotoesAtivos(false);
      return;
    }
    if (!nomeAtual) {
      try { nomeAtual = localStorage.getItem('retro-nome-cartaz') || ''; } catch (e) { /* sem memória local */ }
    }
    if (!nomeAtual) nomeAtual = limpo(resumo.nomeLeitor);
    const modos =
      '<button type="button" class="retro-formato-btn' + (modoAtual === 'cartaz' ? ' ativo' : '') +
      '" data-modo="cartaz" aria-pressed="' + (modoAtual === 'cartaz') + '">Cartaz</button>' +
      '<button type="button" class="retro-formato-btn' + (modoAtual === 'video' ? ' ativo' : '') +
      '" data-modo="video" aria-pressed="' + (modoAtual === 'video') + '">Vídeo animado</button>';
    let conteudo = '';
    if (modoAtual === 'video') {
      conteudo = videoHtml(resumo);
    } else {
      const botoes = Object.entries(FORMATOS).map(([chave, f]) =>
        '<button type="button" class="retro-formato-btn' + (chave === formatoAtual ? ' ativo' : '') +
        '" data-formato="' + chave + '" aria-pressed="' + (chave === formatoAtual) + '">' + esc(f.rotulo) + '</button>').join('');
      conteudo =
        '<div class="retro-formatos" role="group" aria-label="Formato da imagem">' + botoes + '</div>' +
        '<div class="retro-previa" id="retro-previa"><div class="retro-previa-escala" id="retro-previa-escala">' +
        cartaoHtml(resumo) + '</div></div>' +
        '<p class="retro-ajuda">Baixe ou compartilhe no formato escolhido — a imagem sai em 1080px de largura, pronta para postar.</p>';
    }
    corpo.innerHTML =
      (ehMes(resumo) ? '' :
        '<div class="retro-formatos" role="group" aria-label="Tipo de retrospectiva">' + modos + '</div>') +
      '<label class="retro-nome-campo">Nome na retrospectiva' +
      '<input type="text" id="retro-nome-input" maxlength="40" autocomplete="name" ' +
      'placeholder="Seu nome" value="' + esc(nomeAtual) + '"></label>' +
      conteudo;
    corpo.querySelectorAll('[data-modo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (modoAtual === btn.dataset.modo) return;
        modoAtual = btn.dataset.modo;
        renderizar(resumoAtual);
      });
    });
    corpo.querySelectorAll('[data-formato]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formatoAtual = btn.dataset.formato;
        renderizar(resumoAtual);
      });
    });
    const inputNome = document.getElementById('retro-nome-input');
    if (inputNome) {
      inputNome.addEventListener('input', () => {
        nomeAtual = inputNome.value;
        try { localStorage.setItem('retro-nome-cartaz', nomeAtual); } catch (e) { /* idem */ }
        const leitor = corpo.querySelector('.retro-leitor');
        if (leitor) {
          leitor.textContent = limpo(nomeAtual);
          leitor.hidden = !limpo(nomeAtual);
        }
        if (modoAtual === 'video') desenharPreviaVideo();
      });
    }
    definirBotoesAtivos(true);
    if (modoAtual === 'video') {
      prepararPreviaVideo(resumo);
    } else {
      ajustarParaCaber(document.getElementById('retrospectiva-cartao'));
      requestAnimationFrame(ajustarPrevia);
    }
  }

  // A prévia é o cartaz de 540px reduzido para caber no modal.
  function ajustarPrevia() {
    const previa = document.getElementById('retro-previa');
    const escalaEl = document.getElementById('retro-previa-escala');
    const cartao = document.getElementById('retrospectiva-cartao');
    if (!previa || !escalaEl || !cartao) return;
    const formato = FORMATOS[formatoAtual];
    const larguraDisponivel = previa.clientWidth || formato.largura;
    const escala = Math.min(1, larguraDisponivel / formato.largura);
    escalaEl.style.width = formato.largura + 'px';
    escalaEl.style.height = formato.altura + 'px';
    escalaEl.style.transform = 'scale(' + escala + ')';
    previa.style.height = Math.round(formato.altura * escala) + 'px';
  }

  // Capas de origens sem CORS mancham o canvas e o PNG não sai. Antes de
  // renderizar, troca cada capa pelo dataUrl do proxy (com cache); se o
  // proxy falhar, a capa vira bloco com o título — nunca imagem quebrada.
  async function prepararCapas(clone) {
    const imagens = Array.from(clone.querySelectorAll('.retro-capa img'));
    const urls = [...new Set(imagens.map((img) => img.getAttribute('src')).filter((u) => u && u.startsWith('http')))];
    let indice = 0;
    async function trabalhador() {
      while (indice < urls.length) {
        const url = urls[indice++];
        if (!cacheCapasProxy.has(url)) {
          try {
            const resp = await API.enviar({ acao: 'proxyImage', url });
            cacheCapasProxy.set(url, resp && resp.dataUrl ? resp.dataUrl : null);
          } catch (e) {
            cacheCapasProxy.set(url, null);
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, urls.length) }, trabalhador));
    imagens.forEach((img) => {
      const dataUrl = cacheCapasProxy.get(img.getAttribute('src'));
      if (dataUrl) {
        img.removeAttribute('crossorigin');
        img.src = dataUrl;
      } else if ((img.getAttribute('src') || '').startsWith('http')) {
        img.parentNode.classList.add('retro-capa-sem-imagem');
        img.remove();
      }
    });
    await Promise.all(Array.from(clone.querySelectorAll('img')).map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = resolve;
        setTimeout(resolve, 3000); // nunca travar a geração esperando imagem
      });
    }));
  }

  async function gerarImagem(modo) {
    if (!resumoAtual) return;
    if (typeof html2canvas === 'undefined') {
      Util.toast('Biblioteca de imagem não carregada. Tente recarregar a página.', 'warning');
      return;
    }
    const botao = document.getElementById(modo === 'compartilhar'
      ? 'btn-compartilhar-retrospectiva' : 'btn-baixar-retrospectiva');
    const textoOriginal = botao ? botao.innerHTML : '';
    definirBotoesAtivos(false);
    if (botao) botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Gerando...';

    const formato = FORMATOS[formatoAtual];
    const palco = document.createElement('div');
    palco.className = 'retro-palco';
    palco.innerHTML = cartaoHtml(resumoAtual);
    document.body.appendChild(palco);
    try {
      const clone = palco.querySelector('.retro-cartao');
      await prepararCapas(clone);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      ajustarParaCaber(clone);
      const canvas = await html2canvas(clone, {
        backgroundColor: null, scale: 2, useCORS: true, allowTaint: false,
        width: formato.largura, height: formato.altura,
        windowWidth: formato.largura, windowHeight: formato.altura
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Não foi possível gerar a imagem.');
      const nomeArquivo = 'retrospectiva-leitura-' + resumoAtual.ano + '-' + formatoAtual + '.png';
      const arquivo = new File([blob], nomeArquivo, { type: 'image/png' });
      if (modo === 'compartilhar' && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], title: 'Retrospectiva de leitura ' + resumoAtual.ano });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nomeArquivo;
        a.click();
        URL.revokeObjectURL(url);
        Util.toast(modo === 'compartilhar'
          ? 'Compartilhamento não disponível aqui — imagem baixada.'
          : 'Imagem baixada!', 'success');
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return; // pessoa cancelou o compartilhar
      console.error(e);
      Util.toast('Erro ao gerar imagem.', 'danger');
    } finally {
      palco.remove();
      if (botao) botao.innerHTML = textoOriginal;
      definirBotoesAtivos(!!resumoAtual);
    }
  }

  // ---------- Vídeo animado (stories 1080×1920) ----------
  // Sequência de cenas estilo Wrapped desenhada em canvas. A prévia no
  // modal e o arquivo gravado (MediaRecorder sobre o mesmo canvas) usam
  // exatamente o mesmo desenho: desenharQuadro(ctx, resumo, cenas, tempo).
  // Cena sem dado não entra; as barrinhas de progresso se ajustam.
  const VIDEO = { largura: 1080, altura: 1920 };
  // Paleta do vídeo segue o tema completo ativo (js/temas.js);
  // sem Temas, vale a paleta de sempre.
  let CORES_VIDEO = {
    fundoTopo: '#46543F', fundoBase: '#2B2721', texto: '#FFFEFB',
    textoSuave: '#E7EBE3', textoFraco: '#C9D2C2', dourado: '#E3B341',
    cartao: 'rgba(255,254,251,0.09)', borda: 'rgba(255,254,251,0.16)'
  };
  function atualizarCoresVideo() {
    if (typeof Temas !== 'undefined' && Temas.poster) CORES_VIDEO = Temas.poster();
  }
  const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
    'quinta-feira', 'sexta-feira', 'sábado'];

  // Monta a lista de cenas que os dados sustentam, na ordem do vídeo.
  function montarCenas(resumo, citacao) {
    if (citacao === undefined) citacao = citacaoEscolhida(resumo);
    if (!resumo) return [];
    if (ehMes(resumo)) return montarCenasMes(resumo, citacao);
    const vazio = !resumo.livrosFinalizados && !resumo.paginasLidas && !resumo.diasComLeitura;
    if (vazio) return [];
    const ritmo = resumo.ritmo || {};
    const temRitmo = !!((ritmo.paginasPorMes || []).some((n) => n > 0) ||
      ritmo.maiorSequencia > 1 || resumo.velocidadeMedia > 0);
    const cenas = [
      { id: 'abertura', titulo: 'Abertura', duracao: 3 },
      { id: 'numeros', titulo: 'Seu ano em números', duracao: 4 }
    ];
    if (Array.isArray(resumo.capas) && resumo.capas.length) {
      cenas.push({ id: 'mosaico', titulo: 'Os livros do ano', duracao: 4 });
    }
    if (resumo.livroDoAno) cenas.push({ id: 'livroDoAno', titulo: 'Livro do ano', duracao: 3.5 });
    if (resumo.livroMaisTempo) cenas.push({ id: 'livroMaisTempo', titulo: 'O livro que mais ocupou seu ano', duracao: 3.5 });
    if (resumo.diaRecorde) cenas.push({ id: 'diaRecorde', titulo: 'Seu dia recorde', duracao: 3.5 });
    if (temRitmo) cenas.push({ id: 'ritmo', titulo: 'Seu ritmo', duracao: 4 });
    if (temLocais(resumo)) cenas.push({ id: 'locais', titulo: 'Onde você leu', duracao: 4 });
    if (resumo.autorTop || resumo.generoTop) cenas.push({ id: 'autorGenero', titulo: 'Autor e gênero do ano', duracao: 3 });
    if (resumo.conquistas && resumo.conquistas.noAno) cenas.push({ id: 'conquistas', titulo: 'Conquistas', duracao: 3.5 });
    if (citacao && limpo(citacao.trecho)) {
      cenas.push({ id: 'citacao', titulo: 'Sua citação favorita', duracao: duracaoCitacao(citacao) });
    }
    cenas.push({ id: 'fecho', titulo: 'Fecho', duracao: 4 });
    cenas.forEach((cena) => {
      // Citação já sai de duracaoCitacao no ritmo novo.
      if (cena.id !== 'citacao') cena.duracao = duracaoCena(cena.duracao);
    });
    return ajustarDuracaoTotalStory(cenas);
  }

  function duracaoTotal(cenas) {
    return (cenas || []).reduce((soma, cena) => soma + cena.duracao, 0);
  }

  function cenaEm(cenas, tempo) {
    if (!cenas || !cenas.length) return null;
    const total = duracaoTotal(cenas);
    const t = Math.max(0, Math.min(tempo, total - 0.001));
    let indice = cenas.findIndex((cena) => t < cena.inicio + cena.duracao);
    if (indice < 0) indice = cenas.length - 1;
    const cena = cenas[indice];
    const local = t - cena.inicio;
    return { indice, cena, local, progresso: cena.duracao ? local / cena.duracao : 1 };
  }

  // MP4 primeiro (o Instagram prefere); WebM como reserva. A função de
  // suporte entra por parâmetro para poder ser testada fora do navegador.
  function escolherMimeVideo(suporta) {
    if (typeof suporta !== 'function') return null;
    const candidatos = [
      { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extensao: 'mp4' },
      { mime: 'video/mp4', extensao: 'mp4' },
      { mime: 'video/webm;codecs=vp9', extensao: 'webm' },
      { mime: 'video/webm', extensao: 'webm' }
    ];
    return candidatos.find((c) => {
      try { return !!suporta(c.mime); } catch (e) { return false; }
    }) || null;
  }

  function formatoVideoAtual() {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return null;
    return escolherMimeVideo((mime) => MediaRecorder.isTypeSupported(mime));
  }

  function marcaDe(resumo) {
    const titulo = typeof document !== 'undefined' ? document.title : '';
    return limpo(resumo && resumo.marca) || limpo(titulo) || 'calixteca';
  }

  // --- desenho: utilidades (tudo dentro do quadro 1080×1920) ---
  const limitar01 = (v) => Math.max(0, Math.min(1, v));
  const suavizar = (v) => 1 - Math.pow(1 - limitar01(v), 3);
  // Progresso de entrada de um elemento: 0 antes do atraso, 1 ao fim.
  const entrada = (local, atraso, duracao) => suavizar((local - (atraso || 0)) / (duracao || 0.7));

  function fonteVideo(tamanho, peso, display, estilo) {
    const paleta = (typeof Temas !== 'undefined' && Temas.poster) ? Temas.poster() : null;
    const familia = paleta
      ? (display ? paleta.fonteTitulo : paleta.fonteTexto)
      : (display ? "'Lora', Georgia, serif" : "'Inter', system-ui, sans-serif");
    return (estilo ? estilo + ' ' : '') + (peso || 400) + ' ' + tamanho + 'px ' + familia;
  }

  function quebrarTexto(ctx, texto, maxLargura, maxLinhas) {
    const palavras = limpo(texto).split(' ').filter(Boolean);
    if (!palavras.length) return [];
    const linhas = [];
    let atual = '';
    palavras.forEach((palavra) => {
      const tentativa = atual ? atual + ' ' + palavra : palavra;
      if (ctx.measureText(tentativa).width <= maxLargura || !atual) {
        atual = tentativa;
      } else {
        linhas.push(atual);
        atual = palavra;
      }
    });
    if (atual) linhas.push(atual);
    if (maxLinhas && linhas.length > maxLinhas) {
      const cortadas = linhas.slice(0, maxLinhas);
      let ultima = cortadas[maxLinhas - 1];
      while (ultima.length > 1 && ctx.measureText(ultima + '…').width > maxLargura) {
        ultima = ultima.slice(0, -1).trimEnd();
      }
      cortadas[maxLinhas - 1] = ultima + '…';
      return cortadas;
    }
    // Palavra única maior que a largura: corta com reticências.
    return linhas.map((linha) => {
      if (ctx.measureText(linha).width <= maxLargura) return linha;
      let cortada = linha;
      while (cortada.length > 1 && ctx.measureText(cortada + '…').width > maxLargura) {
        cortada = cortada.slice(0, -1);
      }
      return cortada + '…';
    });
  }

  // Desenha texto (com quebra e redução de fonte até caber) e devolve o
  // y logo abaixo do bloco, para empilhar o próximo elemento.
  function desenharTexto(ctx, texto, x, y, opcoes) {
    const op = opcoes || {};
    const maxLargura = op.maxLargura || 920;
    const maxLinhas = op.maxLinhas || 3;
    let tamanho = op.tamanho || 44;
    const minimo = op.minimo || 26;
    let linhas = [];
    while (true) {
      ctx.font = fonteVideo(tamanho, op.peso, op.display, op.estilo);
      // Com exigirLinhas, mede sem truncar: se passar do nº de linhas,
      // a fonte diminui em vez de cortar o texto com reticências.
      linhas = quebrarTexto(ctx, texto, maxLargura, op.exigirLinhas ? 0 : maxLinhas);
      const cabeLargura = linhas.every((l) => ctx.measureText(l).width <= maxLargura);
      const cabeLinhas = (!op.exigirLinhas || linhas.length <= maxLinhas) &&
        (!op.preferirUmaLinha || linhas.length <= 1);
      if ((cabeLargura && cabeLinhas) || tamanho <= minimo) break;
      tamanho -= 4;
    }
    if (op.exigirLinhas && linhas.length > maxLinhas) {
      // No tamanho mínimo ainda não coube: mantém todas as linhas (o
      // bloco cresce) em vez de cortar — quem chama reserva o espaço.
      ctx.font = fonteVideo(tamanho, op.peso, op.display, op.estilo);
    }
    const alturaLinha = Math.round(tamanho * (op.alturaLinha || 1.18));
    ctx.save();
    ctx.globalAlpha *= (op.alpha === undefined ? 1 : op.alpha);
    ctx.fillStyle = op.cor || CORES_VIDEO.texto;
    ctx.textAlign = op.alinhamento || 'center';
    ctx.textBaseline = 'top';
    linhas.forEach((linha, i) => ctx.fillText(linha, x, y + i * alturaLinha));
    ctx.restore();
    return y + linhas.length * alturaLinha;
  }

  function retanguloArredondado(ctx, x, y, largura, altura, raio) {
    const r = Math.min(raio || 16, largura / 2, altura / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + largura - r, y);
    ctx.arcTo(x + largura, y, x + largura, y + r, r);
    ctx.lineTo(x + largura, y + altura - r);
    ctx.arcTo(x + largura, y + altura, x + largura - r, y + altura, r);
    ctx.lineTo(x + r, y + altura);
    ctx.arcTo(x, y + altura, x, y + altura - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function cartaoVideo(ctx, x, y, largura, altura, alpha) {
    ctx.save();
    ctx.globalAlpha *= (alpha === undefined ? 1 : alpha);
    retanguloArredondado(ctx, x, y, largura, altura, 28);
    ctx.fillStyle = CORES_VIDEO.cartao;
    ctx.fill();
    ctx.strokeStyle = CORES_VIDEO.borda;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Capa com recorte "cover"; sem imagem, bloco elegante com o título —
  // nunca buraco nem imagem quebrada.
  function desenharCapa(ctx, item, x, y, largura, altura, alpha, imagens) {
    const img = item && item.capa && imagens ? imagens.get(item.capa) : null;
    ctx.save();
    ctx.globalAlpha *= (alpha === undefined ? 1 : alpha);
    retanguloArredondado(ctx, x, y, largura, altura, Math.min(18, largura * 0.08));
    ctx.clip();
    if (img && img.width && img.height) {
      const escala = Math.max(largura / img.width, altura / img.height);
      const w = img.width * escala;
      const h = img.height * escala;
      ctx.drawImage(img, x + (largura - w) / 2, y + (altura - h) / 2, w, h);
    } else {
      const gradiente = ctx.createLinearGradient(x, y, x + largura, y + altura);
      gradiente.addColorStop(0, '#5C6B5A');
      gradiente.addColorStop(1, '#3E4A3B');
      ctx.fillStyle = gradiente;
      ctx.fillRect(x, y, largura, altura);
      if (largura >= 90) {
        desenharTexto(ctx, limpo(item && item.titulo) || 'Livro', x + largura / 2,
          y + altura * 0.32, {
            tamanho: Math.max(24, Math.min(40, largura * 0.16)), minimo: 20,
            maxLargura: largura - 28, maxLinhas: 4, display: true, peso: 600,
            cor: '#F6F3EC'
          });
      }
    }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= (alpha === undefined ? 1 : alpha) * 0.55;
    retanguloArredondado(ctx, x, y, largura, altura, Math.min(18, largura * 0.08));
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function tituloCena(ctx, rotulo, titulo, local) {
    const p = entrada(local, 0, 0.6);
    desenharTexto(ctx, rotulo.toUpperCase(), 540, 170 + (1 - p) * 24, {
      tamanho: 30, minimo: 24, peso: 700, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    return desenharTexto(ctx, titulo, 540, 222 + (1 - p) * 24, {
      tamanho: 68, minimo: 40, peso: 600, display: true,
      maxLargura: 920, maxLinhas: 2, alpha: p
    });
  }

  function cenaAbertura(ctx, resumo, local, contexto) {
    const marca = contexto.marca;
    let p = entrada(local, 0, 0.7);
    desenharTexto(ctx, (marca + ' apresenta').toUpperCase(), 540, 360 + (1 - p) * 30, {
      tamanho: 34, minimo: 26, peso: 700, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    p = entrada(local, 0.25, 0.8);
    desenharTexto(ctx, 'Retrospectiva de leitura', 540, 440 + (1 - p) * 36, {
      tamanho: 84, minimo: 48, peso: 600, display: true,
      maxLargura: 920, maxLinhas: 2, alpha: p
    });
    p = entrada(local, 0.55, 0.9);
    const escalaAno = 0.92 + 0.08 * p;
    desenharTexto(ctx, String(resumo.ano), 540, 660, {
      tamanho: Math.round(300 * escalaAno), minimo: 120, peso: 700, display: true,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    if (contexto.nome) {
      p = entrada(local, 1.0, 0.7);
      desenharTexto(ctx, contexto.nome, 540, 1060 + (1 - p) * 24, {
        tamanho: 56, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
        maxLargura: 920, maxLinhas: 1, alpha: p
      });
    }
    p = entrada(local, 1.3, 0.7);
    ctx.save();
    ctx.globalAlpha *= p;
    ctx.fillStyle = CORES_VIDEO.dourado;
    ctx.fillRect(440, 1208, 200, 5);
    ctx.restore();
    desenharTexto(ctx, 'Um ano inteiro dentro dos livros', 540, 1270 + (1 - p) * 20, {
      tamanho: 46, minimo: 32, estilo: 'italic', display: true,
      cor: CORES_VIDEO.textoSuave, maxLargura: 920, maxLinhas: 2, alpha: p
    });
  }

  function cenaNumeros(ctx, resumo, local) {
    tituloCena(ctx, 'Retrospectiva ' + resumo.ano, 'Seu ano em números', local);
    const p = entrada(local, 0.15, 1.7);
    const itens = [
      { valor: fmt((Number(resumo.livrosFinalizados) || 0) * p), rotulo: 'livros finalizados' },
      { valor: fmt((Number(resumo.paginasLidas) || 0) * p), rotulo: 'páginas lidas' },
      { valor: fmt1((Number(resumo.horasLidas) || 0) * p) + 'h', rotulo: 'de leitura' },
      { valor: fmt((Number(resumo.diasComLeitura) || 0) * p), rotulo: 'dias com leitura' }
    ];
    itens.forEach((item, i) => {
      const x = i % 2 === 0 ? 80 : 560;
      const y = i < 2 ? 520 : 930;
      const entradaCartao = entrada(local, 0.1 + i * 0.12, 0.6);
      cartaoVideo(ctx, x, y, 440, 370, entradaCartao);
      desenharTexto(ctx, item.valor, x + 220, y + 78, {
        tamanho: 104, minimo: 56, peso: 700, maxLargura: 400, maxLinhas: 1,
        alpha: entradaCartao
      });
      desenharTexto(ctx, item.rotulo, x + 220, y + 225, {
        tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
        maxLargura: 400, maxLinhas: 2, alpha: entradaCartao
      });
    });
    const comparacoes = comparacoesTexto(resumo);
    if (comparacoes.length) {
      const pc = entrada(local, 1.4, 0.8);
      desenharTexto(ctx, comparacoes.join(' · '), 540, 1420, {
        tamanho: 44, minimo: 32, cor: CORES_VIDEO.textoSuave,
        maxLargura: 900, maxLinhas: 4, alpha: pc
      });
    }
  }

  function cenaMosaico(ctx, resumo, local, contexto, opcoes) {
    const op = opcoes || {};
    const capas = Array.isArray(resumo.capas) ? resumo.capas : [];
    tituloCena(ctx, op.rotuloTopo || ('Retrospectiva ' + resumo.ano),
      op.titulo || 'Os livros do ano', local);
    const subtitulo = op.subtitulo || (fmt(resumo.livrosFinalizados) +
      (resumo.livrosFinalizados === 1 ? ' livro finalizado' : ' livros finalizados') +
      (capas.length !== resumo.livrosFinalizados ? ' · ' + fmt(capas.length) + ' capas' : ''));
    desenharTexto(ctx, subtitulo, 540, 392, {
      tamanho: 42, minimo: 32, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.15, 0.6)
    });
    const n = capas.length;
    const colunas = n <= 8 ? 4 : n <= 15 ? 5 : n <= 24 ? 6 : n <= 49 ? 7 : 8;
    const fileiras = Math.ceil(n / colunas);
    const gap = 14;
    const areaTopo = 500;
    const areaAltura = 1160;
    let larguraCapa = (920 - (colunas - 1) * gap) / colunas;
    let alturaCapa = larguraCapa * 1.5;
    const alturaGrade = fileiras * alturaCapa + (fileiras - 1) * gap;
    if (alturaGrade > areaAltura) {
      const fator = areaAltura / alturaGrade;
      larguraCapa *= fator;
      alturaCapa *= fator;
    }
    const larguraGrade = colunas * larguraCapa + (colunas - 1) * gap;
    const alturaGradeFinal = fileiras * alturaCapa + (fileiras - 1) * gap;
    const x0 = (VIDEO.largura - larguraGrade) / 2;
    const y0 = areaTopo + (areaAltura - alturaGradeFinal) / 2;
    capas.forEach((capa, i) => {
      const coluna = i % colunas;
      const fileira = Math.floor(i / colunas);
      const p = entrada(local, Math.min(1.1, i * 0.03), 0.45);
      const escala = 0.85 + 0.15 * p;
      const w = larguraCapa * escala;
      const h = alturaCapa * escala;
      const cx = x0 + coluna * (larguraCapa + gap) + larguraCapa / 2;
      const cy = y0 + fileira * (alturaCapa + gap) + alturaCapa / 2;
      desenharCapa(ctx, capa, cx - w / 2, cy - h / 2, w, h, p, contexto.imagens);
    });
  }

  // Cena de um livro em destaque (livro do ano / mais tempo), com capa
  // grande e linhas de estatística já formatadas.
  function cenaLivro(ctx, rotulo, livro, linhas, local, contexto, criterio) {
    tituloCena(ctx, 'Retrospectiva', rotulo, local);
    const p = entrada(local, 0.2, 0.8);
    const larguraCapa = 420 * (0.94 + 0.06 * p);
    const alturaCapa = larguraCapa * 1.5;
    desenharCapa(ctx, livro, 540 - larguraCapa / 2, 430, larguraCapa, alturaCapa, p, contexto.imagens);
    let y = 1100;
    const pTexto = entrada(local, 0.55, 0.7);
    y = desenharTexto(ctx, limpo(livro.titulo), 540, y, {
      tamanho: 64, minimo: 38, peso: 600, display: true,
      maxLargura: 900, maxLinhas: 2, alpha: pTexto
    });
    if (livro.autor) {
      y = desenharTexto(ctx, limpo(livro.autor), 540, y + 10, {
        tamanho: 44, minimo: 32, cor: CORES_VIDEO.textoFraco,
        maxLargura: 900, maxLinhas: 1, alpha: pTexto
      });
    }
    linhas.forEach((linha, i) => {
      y = desenharTexto(ctx, linha, 540, y + (i === 0 ? 34 : 12), {
        tamanho: 46, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
        maxLargura: 900, maxLinhas: 2, alpha: entrada(local, 0.85 + i * 0.2, 0.6)
      });
    });
    if (criterio) {
      desenharTexto(ctx, criterio, 540, Math.min(y + 30, 1620), {
        tamanho: 34, minimo: 28, estilo: 'italic', cor: CORES_VIDEO.textoFraco,
        maxLargura: 860, maxLinhas: 2, alpha: entrada(local, 1.3, 0.6)
      });
    }
  }

  function cenaLivroDoAno(ctx, resumo, local, contexto) {
    const livro = resumo.livroDoAno;
    const linhas = [];
    if (livro.nota !== null && livro.nota !== undefined && !isNaN(livro.nota) && Number(livro.nota) > 0) {
      linhas.push(textoEstrelas(livro.nota) + '  nota ' + fmt1(livro.nota) + ' de 5');
    }
    if (criteriosTexto(livro)) linhas.push(criteriosTexto(livro));
    if (empateTexto(resumo.livrosDoAnoEmpatados, livro)) linhas.push(empateTexto(resumo.livrosDoAnoEmpatados, livro));
    if (livro.numPag > 0) linhas.push(fmt(livro.numPag) + ' páginas');
    cenaLivro(ctx, 'Livro do ano', livro, linhas, local, contexto);
  }

  function cenaLivroMaisTempo(ctx, resumo, local, contexto) {
    const livro = resumo.livroMaisTempo;
    const linhas = [
      fmt1(livro.horas) + 'h de leitura registradas',
      fmt(livro.paginas) + ' páginas em ' + fmt(livro.sessoes) +
        (livro.sessoes === 1 ? ' sessão' : ' sessões')
    ];
    cenaLivro(ctx, 'O livro que mais ocupou seu ano', livro, linhas, local, contexto,
      'Critério: mais horas registradas nas sessões do ano.');
  }

  function cenaDiaRecorde(ctx, resumo, local, contexto, opcoes) {
    const op = opcoes || {};
    const dia = resumo.diaRecorde;
    tituloCena(ctx, op.rotuloTopo || ('Retrospectiva ' + resumo.ano), 'Seu dia recorde', local);
    const partes = String(dia.data || '').split('-').map(Number);
    let dataTexto = limpo(dia.data);
    if (partes.length === 3 && partes[0] > 0) {
      const d = new Date(partes[0], partes[1] - 1, partes[2]);
      dataTexto = DIAS_SEMANA[d.getDay()] + ', ' + partes[2] + ' de ' + MESES_LONGOS[partes[1] - 1];
    }
    let p = entrada(local, 0.2, 0.7);
    desenharTexto(ctx, dataTexto, 540, 520 + (1 - p) * 24, {
      tamanho: 62, minimo: 40, peso: 600, display: true,
      maxLargura: 920, maxLinhas: 2, alpha: p
    });
    p = entrada(local, 0.45, 1.5);
    desenharTexto(ctx, fmt((Number(dia.paginas) || 0) * p), 540, 700, {
      tamanho: 190, minimo: 90, peso: 700, cor: CORES_VIDEO.dourado,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.45, 0.5)
    });
    desenharTexto(ctx, 'páginas num só dia', 540, 930, {
      tamanho: 48, minimo: 36, cor: CORES_VIDEO.textoSuave,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.8, 0.6)
    });
    const minutos = Number(dia.minutos) || 0;
    if (minutos > 0) {
      const tempoTexto = minutos >= 60
        ? Math.floor(minutos / 60) + 'h' + String(Math.round(minutos % 60)).padStart(2, '0') + 'min de leitura'
        : fmt(minutos) + ' min de leitura';
      desenharTexto(ctx, tempoTexto, 540, 1010, {
        tamanho: 44, minimo: 34, cor: CORES_VIDEO.textoFraco,
        maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 1.0, 0.6)
      });
    }
    if (dia.livro) {
      const pc = entrada(local, 1.25, 0.7);
      cartaoVideo(ctx, 140, 1180, 800, 350, pc);
      desenharCapa(ctx, dia.livro, 185, 1220, 180, 270, pc, contexto.imagens);
      desenharTexto(ctx, 'Naquele dia, principalmente', 400, 1245, {
        tamanho: 34, minimo: 28, peso: 700, cor: CORES_VIDEO.textoFraco,
        maxLargura: 500, maxLinhas: 1, alinhamento: 'left', alpha: pc
      });
      let y = desenharTexto(ctx, limpo(dia.livro.titulo), 400, 1300, {
        tamanho: 48, minimo: 32, peso: 600, display: true,
        maxLargura: 500, maxLinhas: 3, alinhamento: 'left', alpha: pc
      });
      if (dia.livro.autor) {
        desenharTexto(ctx, limpo(dia.livro.autor), 400, y + 8, {
          tamanho: 38, minimo: 30, cor: CORES_VIDEO.textoFraco,
          maxLargura: 500, maxLinhas: 1, alinhamento: 'left', alpha: pc
        });
      }
    }
    if (op.sequencia > 1) {
      desenharTexto(ctx,
        'Maior sequência: ' + fmt(op.sequencia) + ' dias seguidos lendo',
        540, dia.livro ? 1605 : 1220, {
          tamanho: 46, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
          maxLargura: 920, maxLinhas: 2, alpha: entrada(local, 1.5, 0.6)
        });
    }
  }

  function cenaRitmo(ctx, resumo, local) {
    tituloCena(ctx, 'Retrospectiva ' + resumo.ano, 'Seu ritmo', local);
    const ritmo = resumo.ritmo || {};
    const meses = Array.isArray(ritmo.paginasPorMes) ? ritmo.paginasPorMes : new Array(12).fill(0);
    const maior = Math.max(0, ...meses);
    const baseY = 1240;
    const alturaMax = 560;
    const slot = 900 / 12;
    meses.forEach((paginas, i) => {
      const p = entrada(local, 0.2 + i * 0.07, 0.7);
      const altura = maior > 0 ? Math.max(10, (paginas / maior) * alturaMax) * p : 10 * p;
      const x = 90 + i * slot + (slot - 46) / 2;
      ctx.save();
      ctx.globalAlpha *= entrada(local, 0.2, 0.5);
      retanguloArredondado(ctx, x, baseY - altura, 46, altura, 10);
      ctx.fillStyle = paginas === maior && maior > 0 ? CORES_VIDEO.dourado : 'rgba(201,210,194,0.55)';
      ctx.fill();
      ctx.restore();
      if (paginas === maior && maior > 0) {
        desenharTexto(ctx, fmt(paginas), x + 23, baseY - altura - 58, {
          tamanho: 40, minimo: 32, peso: 700, maxLargura: 150, maxLinhas: 1,
          alpha: entrada(local, 1.0, 0.5)
        });
      }
      desenharTexto(ctx, MESES_CURTOS[i], x + 23, baseY + 22, {
        tamanho: 34, minimo: 28, cor: CORES_VIDEO.textoFraco,
        maxLargura: 74, maxLinhas: 1, alpha: entrada(local, 0.3, 0.5)
      });
    });
    desenharTexto(ctx, 'páginas por mês', 540, 470, {
      tamanho: 42, minimo: 34, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.15, 0.6)
    });
    const notas = [];
    if (ritmo.melhorMes) notas.push('Melhor mês: ' + limpo(ritmo.melhorMes.nome) + ' (' + fmt(ritmo.melhorMes.paginas) + ' pág.)');
    if (ritmo.maiorSequencia > 1) notas.push('Maior sequência: ' + fmt(ritmo.maiorSequencia) + ' dias seguidos');
    if (resumo.velocidadeMedia > 0) notas.push('Velocidade média: ' + fmt1(resumo.velocidadeMedia) + ' pág/h');
    notas.forEach((nota, i) => {
      desenharTexto(ctx, nota, 540, 1400 + i * 78, {
        tamanho: 46, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
        maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 1.1 + i * 0.25, 0.6)
      });
    });
  }

  function cenaAutorGenero(ctx, resumo, local) {
    const doPeriodo = ehMes(resumo) ? 'do mês' : 'do ano';
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo),
      ehMes(resumo) ? 'Quem dominou o mês' : 'Quem dominou o ano', local);
    const itens = [];
    if (resumo.autorTop) {
      const nomes = nomesDoTopo(resumo.autorTop);
      itens.push({
        rotulo: (nomes.length > 1 ? 'Autores ' : 'Autor ') + doPeriodo,
        valor: juntarNomes(nomes), detalhe: detalheTopo(resumo.autorTop),
        qtdNomes: nomes.length
      });
    }
    if (resumo.generoTop) {
      const nomes = nomesDoTopo(resumo.generoTop);
      itens.push({
        rotulo: nomes.length > 1 ? 'Gêneros favoritos' : 'Gênero favorito',
        valor: juntarNomes(nomes), detalhe: detalheTopo(resumo.generoTop),
        qtdNomes: nomes.length
      });
    }
    itens.forEach((item, i) => {
      const y = itens.length === 1 ? 760 : 540 + i * 510;
      const p = entrada(local, 0.25 + i * 0.35, 0.7);
      cartaoVideo(ctx, 110, y, 860, 440, p);
      desenharTexto(ctx, item.rotulo.toUpperCase(), 540, y + 56, {
        tamanho: 34, minimo: 28, peso: 700, cor: CORES_VIDEO.textoFraco,
        maxLargura: 780, maxLinhas: 1, alpha: p
      });
      // Empate: fonte menor e mais linhas para todos os nomes caberem
      // inteiros no cartão, sem cortar nenhum.
      const tamanhoValor = item.qtdNomes >= 4 ? 46 : item.qtdNomes === 3 ? 54
        : item.qtdNomes === 2 ? 64 : 76;
      desenharTexto(ctx, item.valor, 540, y + (item.qtdNomes > 1 ? 118 : 130), {
        tamanho: tamanhoValor, minimo: 34, peso: 600, display: true,
        maxLargura: 780, maxLinhas: item.qtdNomes > 1 ? 3 : 2,
        exigirLinhas: item.qtdNomes > 1, alpha: p
      });
      desenharTexto(ctx, item.detalhe, 540, y + 330, {
        tamanho: 44, minimo: 34, cor: CORES_VIDEO.dourado, peso: 700,
        maxLargura: 780, maxLinhas: 1, alpha: p
      });
    });
  }


  function desenharPinoMapa(ctx, ponto, alpha, escala) {
    const raio = ponto.raio * (escala || 1);
    if (!(raio > 2) || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.arc(ponto.x, ponto.y, raio + 5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(227,179,65,0.20)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ponto.x, ponto.y, raio, 0, Math.PI * 2);
    ctx.fillStyle = ponto.local.aproximado ? '#E3B341' : '#F6F3EC';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#46543F';
    ctx.stroke();
    ctx.fillStyle = '#2B2721';
    ctx.font = fonteVideo(raio >= 15 ? Math.max(20, Math.min(34, raio * 0.92)) : Math.max(13, raio * 1.25), 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(ponto.local.posicao), ponto.x, ponto.y + 1);
    ctx.restore();
  }

  function cenaLocais(ctx, resumo, local) {
    const dados = dadosLocais(resumo);
    // Extensão adaptativa: só ES, Brasil, América do Sul ou mundo,
    // conforme os pinos. Quem ficar fora da caixa escolhida aparece
    // no ranking como "fora do mapa", sem pino preso na borda.
    const classificacao = classificarMapaLocais(dados.comPino);
    const foraDoMapa = new Set(classificacao.foraDoMapa.map((l) => l.posicao));
    dados.locais.forEach((item) => { item.foraDoMapa = foraDoMapa.has(item.posicao); });
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo), 'Onde você leu', local);
    const subtitulo = fmt(dados.totalLocais) + (dados.totalLocais === 1 ? ' lugar' : ' lugares') +
      ' · pino maior = mais tempo de leitura';
    desenharTexto(ctx, subtitulo, 540, 356, {
      tamanho: 38, minimo: 30, cor: CORES_VIDEO.textoFraco,
      maxLargura: 940, maxLinhas: 1, alpha: entrada(local, 0.15, 0.6)
    });
    const ordemCronologica = classificacao.desenhaveis.slice().sort((a, b) =>
      String(a.primeiraData).localeCompare(String(b.primeiraData)) || a.posicao - b.posicao);
    const ordemAparicao = {};
    ordemCronologica.forEach((item, i) => { ordemAparicao[item.posicao] = i; });
    const atrasoPino = (item) => classificacao.desenhaveis.length <= 1 ? 0.35
      : 0.35 + (ordemAparicao[item.posicao] / (classificacao.desenhaveis.length - 1)) * 1.9;

    // Chip numerado + nome inteiro (quebra em até 2 linhas, fonte
    // adaptativa, nunca reticências) + detalhe. Usado no ranking e
    // na legenda da ampliação.
    function itemLocal(item, x, y, larguraTexto, alpha, tamanhoNome, detalheCurto) {
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.beginPath();
      ctx.arc(x + 18, y + 18, 18, 0, Math.PI * 2);
      ctx.fillStyle = item.temPino && !item.foraDoMapa ? (item.aproximado ? '#E3B341' : '#F6F3EC') : 'rgba(246,243,236,0.28)';
      ctx.fill();
      ctx.fillStyle = '#2B2721';
      ctx.font = fonteVideo(23, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(item.posicao), x + 18, y + 19);
      ctx.restore();
      const fimNome = desenharTexto(ctx, item.nomeExibicao, x + 48, y, {
        tamanho: tamanhoNome || 27, minimo: 20, peso: 650,
        alinhamento: 'left', maxLargura: larguraTexto, maxLinhas: 2,
        exigirLinhas: true, preferirUmaLinha: true, alpha
      });
      const detalhe = detalheCurto
        ? fmt(item.sessoes) + (item.sessoes === 1 ? ' sessão' : ' sessões') + ' · ' +
          (item.minutos >= 60 ? fmt1(item.horas) + 'h' : fmt(item.minutos) + ' min')
        : detalheLocal(item) + (!item.temPino ? ' · sem pino' : item.foraDoMapa ? ' · fora do mapa' : '');
      desenharTexto(ctx, detalhe, x + 48,
        Math.max(y + 34, fimNome + 1), {
          tamanho: 22, minimo: 18, cor: CORES_VIDEO.textoFraco,
          alinhamento: 'left', maxLargura: larguraTexto, maxLinhas: 1, alpha
        });
    }

    if (!classificacao.desenhaveis.length) {
      // Sem coordenada desenhável: ranking textual elegante, sem mapa fingido.
      const linhas = dados.locais.slice(0, 12);
      cartaoVideo(ctx, 90, 450, 900, 1120, entrada(local, 0.2, 0.6));
      linhas.forEach((item, i) => {
        itemLocal(item, 140, 510 + i * 88, 700,
          entrada(local, 0.3 + i * 0.1, 0.55), 34);
      });
      if (dados.locais.length > linhas.length) {
        desenharTexto(ctx, '+ ' + fmt(dados.locais.length - linhas.length) + ' outros lugares',
          540, 510 + linhas.length * 88, {
            tamanho: 30, minimo: 24, cor: CORES_VIDEO.textoFraco,
            maxLargura: 820, maxLinhas: 1, alpha: entrada(local, 1.4, 0.6)
          });
      }
      desenharTexto(ctx, 'Estes lugares ainda não têm posição no mapa.', 540, 1620, {
        tamanho: 38, minimo: 30, cor: CORES_VIDEO.textoFraco,
        maxLargura: 900, maxLinhas: 2, alpha: entrada(local, 1.4, 0.6)
      });
      return;
    }

    // Mapa principal na extensão escolhida + ampliação à direita:
    // só ES mantém a ampliação de Afonso Cláudio da v39; com leitura
    // fora do ES, o mapa amplia (Brasil/América do Sul/mundo) e a
    // ampliação passa a ser o Espírito Santo, para os lugares
    // capixabas próximos continuarem legíveis. Casa/Trabalho sempre
    // aproximados por bairro, nunca no ponto exato.
    const mapa = classificacao.mapa;
    const clusterAC = classificacao.desenhaveis.filter((item) =>
      item.lng >= -41.30 && item.lng <= -40.95 && item.lat >= -20.30 && item.lat <= -19.90);
    const pinosES = classificacao.desenhaveis.filter((item) =>
      dentroContornos(item.lng, item.lat, MAPAS_LOCAIS.es.contornos, MAPAS_LOCAIS.es.tolerancia));
    const temInset = classificacao.extensao === 'es' ? clusterAC.length >= 2 : pinosES.length >= 1;
    const pMapa = entrada(local, 0.2, 0.7);
    cartaoVideo(ctx, 56, 412, 968, 716, pMapa);
    desenharTexto(ctx, mapa.rotulo, 92, 438, {
      tamanho: 30, minimo: 24, peso: 800, cor: CORES_VIDEO.dourado,
      alinhamento: 'left', maxLargura: 520, maxLinhas: 1, alpha: pMapa
    });
    const caixaMapa = temInset
      ? { x: 72, y: 486, largura: 576, altura: 616 }
      : { x: 152, y: 486, largura: 776, altura: 616 };
    function desenharContornos(contornos, caixa, territorio, preenchimento, contorno, larguraLinha) {
      const g = territorio.caixaGeo;
      ctx.save();
      ctx.globalAlpha *= pMapa;
      ctx.beginPath();
      ctx.rect(caixa.x - 8, caixa.y - 8, caixa.largura + 16, caixa.altura + 16);
      ctx.clip();
      contornos.forEach((poligono) => {
        const recortado = recortarPoligonoGeo(poligono, g);
        if (recortado.length < 3) return;
        ctx.beginPath();
        recortado.forEach(([lng, lat], i) => {
          const q = projetarMapa(lng, lat, caixa, territorio);
          if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
        });
        ctx.closePath();
        if (preenchimento) { ctx.fillStyle = preenchimento; ctx.fill(); }
        if (contorno) {
          ctx.lineWidth = larguraLinha || 3.5;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = contorno;
          ctx.stroke();
        }
      });
      ctx.restore();
    }
    desenharContornos(mapa.contornos, caixaMapa, mapa,
      'rgba(246,243,236,0.92)', 'rgba(227,179,65,0.9)', 3.5);
    // Destaque de onde a leitura se concentra: ES dentro do Brasil,
    // Brasil dentro da América do Sul/do mundo.
    if (classificacao.extensao === 'brasil') {
      desenharContornos([CONTORNO_ES], caixaMapa, mapa,
        'rgba(227,179,65,0.55)', 'rgba(180,138,30,0.95)', 3);
    } else if (classificacao.extensao !== 'es') {
      desenharContornos(CONTORNO_BRASIL, caixaMapa, mapa,
        'rgba(227,179,65,0.45)', 'rgba(180,138,30,0.9)', 3);
    }
    // Mapa ampliado: aglomerado capixaba vira cluster sobre o ES;
    // pinos de fora ficam nas coordenadas reais, com deslocamento
    // máximo pequeno (nunca outro estado/país) e linha-guia.
    const agrupamento = agruparPinosMapa(classificacao);
    const tetoDeslocamento = classificacao.extensao === 'brasil' ? 30
      : classificacao.extensao === 'americaSul' ? 26 : 20;
    const pontos = posicoesPinosMapa(agrupamento.individuais, caixaMapa, mapa,
      classificacao.extensao === 'es' ? undefined
        : { raioBase: 11, raioExtra: 12, folga: 6, afastamentoMax: tetoDeslocamento });
    // Linha-guia do ponto real ao pino afastado só para leitura.
    pontos.forEach((ponto) => {
      const desloc = Math.hypot(ponto.x - ponto.origemX, ponto.y - ponto.origemY);
      if (desloc < 8) return;
      const p = entrada(local, atrasoPino(ponto.local), 0.45);
      ctx.save();
      ctx.globalAlpha *= p * 0.55;
      ctx.beginPath();
      ctx.moveTo(ponto.origemX, ponto.origemY);
      ctx.lineTo(ponto.x, ponto.y);
      ctx.strokeStyle = '#46543F';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ponto.origemX, ponto.origemY, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#46543F';
      ctx.fill();
      ctx.restore();
    });
    // Pinos menores por cima dos maiores, para nenhum número sumir.
    pontos.slice().sort((a, b) => b.raio - a.raio).forEach((ponto) => {
      const p = entrada(local, atrasoPino(ponto.local), 0.45);
      desenharPinoMapa(ctx, ponto, p, 0.55 + 0.45 * p);
    });
    // Marcador de cluster do ES + ligação visual com a ampliação.
    let pontoCluster = null;
    if (agrupamento.clusterES) {
      const cluster = agrupamento.clusterES;
      const q = projetarMapa(cluster.lng, cluster.lat, caixaMapa, mapa);
      pontoCluster = { x: q.x, y: q.y, raio: 31 };
      const primeiroES = cluster.locais.slice().sort((a, b) =>
        String(a.primeiraData).localeCompare(String(b.primeiraData)) || a.posicao - b.posicao)[0];
      const pCluster = entrada(local, atrasoPino(primeiroES), 0.5);
      if (temInset) {
        // Linha pontilhada do cluster até o painel de ampliação.
        ctx.save();
        ctx.globalAlpha *= pCluster * 0.75;
        ctx.beginPath();
        ctx.moveTo(q.x + pontoCluster.raio, q.y - 10);
        ctx.lineTo(676, 620);
        ctx.setLineDash([7, 7]);
        ctx.strokeStyle = '#E3B341';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.globalAlpha *= pCluster;
      ctx.beginPath();
      ctx.arc(q.x, q.y, pontoCluster.raio + 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(227,179,65,0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(q.x, q.y, pontoCluster.raio, 0, Math.PI * 2);
      ctx.fillStyle = '#46543F';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#E3B341';
      ctx.stroke();
      ctx.fillStyle = '#FFFEFB';
      ctx.font = fonteVideo(30, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fmt(cluster.total), q.x, q.y + 1);
      ctx.restore();
    }
    // Linha do destaque por cima dos pinos, para o ES/Brasil não
    // sumir atrás do aglomerado — mas ANTES dos rótulos, para o
    // contorno nunca cobrir o começo de uma pílula.
    if (classificacao.extensao === 'brasil') {
      desenharContornos([CONTORNO_ES], caixaMapa, mapa, null, 'rgba(146,108,18,0.95)', 4);
    } else if (classificacao.extensao !== 'es') {
      desenharContornos(CONTORNO_BRASIL, caixaMapa, mapa, null, 'rgba(146,108,18,0.9)', 3.5);
    }
    // Rótulos dos lugares de fora (e do cluster) em pílulas, para a
    // geografia ler de imediato: Rio, São Paulo, Belo Horizonte,
    // Lisboa sobre Portugal. Posição escolhida sem cobrir pinos,
    // sem ficar mais perto de outro pino do que do próprio (para
    // Rio e São Paulo não se confundirem) e desenhada por último,
    // por cima de contornos e linhas-guia.
    if (classificacao.extensao !== 'es') {
      const obstaculos = pontos.map((ponto) => ({ x: ponto.x, y: ponto.y, raio: ponto.raio + 4 }));
      if (pontoCluster) obstaculos.push({ x: pontoCluster.x, y: pontoCluster.y, raio: pontoCluster.raio + 4 });
      const rotulosPostos = [];
      const desenharRotuloMapa = (texto, ancoraX, ancoraY, raioAncora, alpha) => {
        ctx.save();
        ctx.font = fonteVideo(24, 700);
        const largura = ctx.measureText(texto).width + 28;
        const altura = 40;
        // Busca em anéis ao redor da âncora: a posição vencedora é a
        // mais perto que não cobre outro pino nem outro rótulo (a
        // própria âncora não conta como obstáculo).
        const outros = obstaculos.filter((o) =>
          Math.hypot(o.x - ancoraX, o.y - ancoraY) > 1);
        // Direção "para fora" do aglomerado de pinos vizinhos: o
        // rótulo prefere esse lado, longe dos outros pinos.
        let foraX = 0, foraY = 0;
        if (outros.length) {
          const cxO = outros.reduce((s, o) => s + o.x, 0) / outros.length;
          const cyO = outros.reduce((s, o) => s + o.y, 0) / outros.length;
          const norma = Math.hypot(ancoraX - cxO, ancoraY - cyO) || 1;
          foraX = (ancoraX - cxO) / norma;
          foraY = (ancoraY - cyO) / norma;
        }
        let melhor = null;
        [raioAncora + 34, raioAncora + 74, raioAncora + 118, raioAncora + 166].forEach((dist) => {
          for (let grau = 0; grau < 360; grau += 15) {
            const rad = (grau * Math.PI) / 180;
            const x = ancoraX + Math.cos(rad) * dist - largura / 2;
            const y = ancoraY + Math.sin(rad) * dist - altura / 2;
            if (x < caixaMapa.x + 2 || y < caixaMapa.y + 2 ||
                x + largura > caixaMapa.x + caixaMapa.largura - 2 ||
                y + altura > caixaMapa.y + caixaMapa.altura - 2) continue;
            // Perto da âncora e para fora do aglomerado vizinho.
            let penalidade = dist -
              (Math.cos(rad) * foraX + Math.sin(rad) * foraY) * 30;
            // O rótulo não pode cobrir o número do próprio pino.
            const cxA = Math.max(x, Math.min(ancoraX, x + largura));
            const cyA = Math.max(y, Math.min(ancoraY, y + altura));
            if (Math.hypot(ancoraX - cxA, ancoraY - cyA) < raioAncora + 3) {
              penalidade += 3000;
            }
            const centroX = x + largura / 2, centroY = y + altura / 2;
            const distPropria = Math.hypot(centroX - ancoraX, centroY - ancoraY);
            outros.forEach((o) => {
              const cx = Math.max(x, Math.min(o.x, x + largura));
              const cy = Math.max(y, Math.min(o.y, y + altura));
              if (Math.hypot(o.x - cx, o.y - cy) < o.raio + 2) penalidade += 4000;
              // Ambiguidade: centro do rótulo mais perto de outro
              // pino do que do próprio confunde qual é qual.
              const distOutro = Math.hypot(centroX - o.x, centroY - o.y);
              if (distOutro < distPropria + 24) {
                penalidade += 2600 + (distPropria + 24 - distOutro) * 12;
              }
              // Linha-guia não pode passar por cima de outro pino.
              const vx = cxA - ancoraX, vy = cyA - ancoraY;
              const comp2 = vx * vx + vy * vy;
              const t = comp2 ? Math.max(0, Math.min(1,
                ((o.x - ancoraX) * vx + (o.y - ancoraY) * vy) / comp2)) : 0;
              if (Math.hypot(o.x - (ancoraX + vx * t), o.y - (ancoraY + vy * t)) < o.raio + 5) {
                penalidade += 3000;
              }
            });
            rotulosPostos.forEach((r) => {
              const sobreX = Math.min(x + largura, r.x + r.largura) - Math.max(x, r.x);
              const sobreY = Math.min(y + altura, r.y + r.altura) - Math.max(y, r.y);
              if (sobreX > -6 && sobreY > -6) penalidade += 4000 + Math.max(0, sobreX) * Math.max(0, sobreY);
            });
            if (!melhor || penalidade < melhor.penalidade) {
              melhor = { x, y, penalidade };
            }
          }
        });
        const escolhido = melhor || {
          x: ancoraX - largura / 2, y: ancoraY - raioAncora - altura - 12
        };
        const x = Math.max(caixaMapa.x + 2,
          Math.min(caixaMapa.x + caixaMapa.largura - largura - 2, escolhido.x));
        const y = Math.max(caixaMapa.y + 2,
          Math.min(caixaMapa.y + caixaMapa.altura - altura - 2, escolhido.y));
        rotulosPostos.push({ x, y, largura, altura });
        ctx.globalAlpha *= alpha;
        ctx.beginPath();
        ctx.moveTo(ancoraX, ancoraY);
        ctx.lineTo(Math.max(x, Math.min(ancoraX, x + largura)),
          Math.max(y, Math.min(ancoraY, y + altura)));
        ctx.strokeStyle = 'rgba(70,84,63,0.8)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        retanguloArredondado(ctx, x, y, largura, altura, 21);
        ctx.fillStyle = 'rgba(43,39,33,0.88)';
        ctx.fill();
        ctx.fillStyle = '#FFFEFB';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(texto, x + largura / 2, y + altura / 2 + 1);
        ctx.restore();
      };
      if (pontoCluster) {
        const cluster = agrupamento.clusterES;
        const primeiroES = cluster.locais.slice().sort((a, b) =>
          String(a.primeiraData).localeCompare(String(b.primeiraData)) || a.posicao - b.posicao)[0];
        desenharRotuloMapa(cluster.rotulo, pontoCluster.x, pontoCluster.y,
          pontoCluster.raio, entrada(local, atrasoPino(primeiroES) + 0.15, 0.5));
      }
      if (pontos.length <= 6) {
        pontos.forEach((ponto) => {
          desenharRotuloMapa(ponto.local.nomeExibicao, ponto.x, ponto.y,
            ponto.raio, entrada(local, atrasoPino(ponto.local) + 0.15, 0.5));
        });
      }
    }
    if (temInset && classificacao.extensao !== 'es') {
      // Ampliação do Espírito Santo dentro do mapa maior.
      const pInset = entrada(local, 1.0, 0.65);
      cartaoVideo(ctx, 676, 442, 320, 656, pInset);
      desenharTexto(ctx, 'ESPÍRITO SANTO', 836, 462, {
        tamanho: 29, minimo: 23, peso: 800, cor: CORES_VIDEO.textoFraco,
        maxLargura: 288, maxLinhas: 1, alpha: pInset
      });
      desenharTexto(ctx, 'ampliação', 836, 498, {
        tamanho: 24, minimo: 20, cor: CORES_VIDEO.textoFraco,
        maxLargura: 288, maxLinhas: 1, alpha: pInset
      });
      const caixaInsetMapa = { x: 706, y: 536, largura: 260, altura: 332 };
      ctx.save();
      ctx.globalAlpha *= pInset;
      ctx.beginPath();
      CONTORNO_ES.forEach(([lng, lat], i) => {
        const q = projetarES(lng, lat, caixaInsetMapa);
        if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(246,243,236,0.92)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(227,179,65,0.9)';
      ctx.stroke();
      ctx.restore();
      const pontosInset = posicoesPinosMapa(pinosES, caixaInsetMapa, MAPAS_LOCAIS.es,
        { raioBase: 10.5, raioExtra: 7.5, folga: 5, afastamentoMax: 54 });
      // Linha-guia até o ponto real quando o pino se afasta para o
      // número continuar legível dentro da ampliação.
      pontosInset.forEach((ponto) => {
        const desloc = Math.hypot(ponto.x - ponto.origemX, ponto.y - ponto.origemY);
        if (desloc < 9) return;
        ctx.save();
        ctx.globalAlpha *= pInset * 0.5;
        ctx.beginPath();
        ctx.moveTo(ponto.origemX, ponto.origemY);
        ctx.lineTo(ponto.x, ponto.y);
        ctx.strokeStyle = '#46543F';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ponto.origemX, ponto.origemY, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#46543F';
        ctx.fill();
        ctx.restore();
      });
      pontosInset.slice().sort((a, b) => b.raio - a.raio).forEach((ponto) => {
        const p = entrada(local, Math.max(1.15, atrasoPino(ponto.local)), 0.45);
        desenharPinoMapa(ctx, ponto, p * pInset, 0.6 + 0.4 * p);
      });
      // Legenda curta: Casa/Trabalho quando existirem, senão os
      // lugares capixabas de maior tempo. Nomes inteiros no painel.
      const sensiveis = pinosES.filter((item) => item.aproximado);
      const legenda = (sensiveis.length ? sensiveis : pinosES).slice(0, 2);
      legenda.forEach((item, i) => {
        itemLocal(item, 700, 884 + i * 92, 232,
          entrada(local, 1.2 + i * 0.12, 0.5) * pInset, 25, true);
      });
    } else if (temInset) {
      const pInset = entrada(local, 1.0, 0.65);
      cartaoVideo(ctx, 676, 442, 320, 656, pInset);
      desenharTexto(ctx, 'AFONSO CLÁUDIO', 836, 462, {
        tamanho: 29, minimo: 23, peso: 800, cor: CORES_VIDEO.textoFraco,
        maxLargura: 288, maxLinhas: 1, alpha: pInset
      });
      desenharTexto(ctx, 'ampliação', 836, 498, {
        tamanho: 24, minimo: 20, cor: CORES_VIDEO.textoFraco,
        maxLargura: 288, maxLinhas: 1, alpha: pInset
      });
      // Esquema das posições relativas, com afastamento de exibição.
      const caixaInset = { x: 706, y: 544, largura: 260, altura: 168 };
      const lngs = clusterAC.map((i) => i.lng), lats = clusterAC.map((i) => i.lat);
      const lngMin = Math.min(...lngs), lngMax = Math.max(...lngs);
      const latMin = Math.min(...lats), latMax = Math.max(...lats);
      const pontosInset = clusterAC.map((item) => ({
        local: item,
        x: caixaInset.x + 34 + ((item.lng - lngMin) / Math.max(0.02, lngMax - lngMin)) * (caixaInset.largura - 68),
        y: caixaInset.y + 34 + ((latMax - item.lat) / Math.max(0.02, latMax - latMin)) * (caixaInset.altura - 68),
        raio: 17 + Math.sqrt(item.minutos / Math.max(1, ...clusterAC.map((l) => l.minutos))) * 9
      }));
      for (let rodada = 0; rodada < 160; rodada++) {
        let mexeu = false;
        for (let i = 0; i < pontosInset.length; i++) {
          for (let j = i + 1; j < pontosInset.length; j++) {
            const a = pontosInset[i], b = pontosInset[j];
            let dx = b.x - a.x, dy = b.y - a.y;
            let dist = Math.hypot(dx, dy);
            const minimo = a.raio + b.raio + 16;
            if (dist >= minimo) continue;
            if (dist < 0.01) { dx = (j - i) * 18; dy = ((j % 3) - 1) * 22; dist = Math.hypot(dx, dy) || 1; }
            const empurrao = (minimo - dist) / 2;
            a.x -= (dx / dist) * empurrao; a.y -= (dy / dist) * empurrao;
            b.x += (dx / dist) * empurrao; b.y += (dy / dist) * empurrao;
            [a, b].forEach((ponto) => {
              ponto.x = Math.max(caixaInset.x + ponto.raio + 3,
                Math.min(caixaInset.x + caixaInset.largura - ponto.raio - 3, ponto.x));
              ponto.y = Math.max(caixaInset.y + ponto.raio + 3,
                Math.min(caixaInset.y + caixaInset.altura - ponto.raio - 3, ponto.y));
            });
            mexeu = true;
          }
        }
        if (!mexeu) break;
      }
      pontosInset.forEach((ponto) => {
        const p = entrada(local, Math.max(1.15, atrasoPino(ponto.local)), 0.45);
        desenharPinoMapa(ctx, ponto, p * pInset, 0.6 + 0.4 * p);
      });
      // Legenda numerada: nomes inteiros, dentro do painel.
      const legenda = clusterAC.slice(0, 4);
      legenda.forEach((item, i) => {
        itemLocal(item, 700, 732 + i * 88, 232,
          entrada(local, 1.2 + i * 0.12, 0.5) * pInset, 25, true);
      });
      if (clusterAC.length > legenda.length) {
        desenharTexto(ctx, '+ ' + fmt(clusterAC.length - legenda.length) + ' na lista abaixo',
          836, 732 + legenda.length * 88, {
            tamanho: 23, minimo: 19, cor: CORES_VIDEO.textoFraco,
            maxLargura: 288, maxLinhas: 1, alpha: pInset
          });
      }
    }

    // Ranking completo em duas colunas: os 15 nomes cabem inteiros.
    const visiveis = dados.locais.slice(0, 16);
    const restantes = dados.locais.length - visiveis.length;
    const pRanking = entrada(local, 0.3, 0.6);
    const porColuna = Math.ceil(visiveis.length / 2);
    const alturaLinha = porColuna <= 4 ? 92 : porColuna <= 6 ? 72 : 54;
    const alturaRanking = 92 + porColuna * alturaLinha + (restantes > 0 ? 36 : 16);
    cartaoVideo(ctx, 56, 1152, 968, alturaRanking, pRanking);
    desenharTexto(ctx, 'LUGARES', 92, 1174, {
      tamanho: 29, minimo: 23, peso: 800, cor: CORES_VIDEO.textoFraco,
      alinhamento: 'left', maxLargura: 300, maxLinhas: 1, alpha: pRanking
    });
    visiveis.forEach((item, i) => {
      const coluna = Math.floor(i / porColuna);
      const linha = i % porColuna;
      itemLocal(item, 92 + coluna * 484, 1224 + linha * alturaLinha, 384,
        entrada(local, 0.4 + i * 0.06, 0.5), porColuna <= 4 ? 32 : 27);
    });
    if (restantes > 0) {
      desenharTexto(ctx, '+ ' + fmt(restantes) + ' outros lugares', 540, 1224 + porColuna * alturaLinha, {
        tamanho: 26, minimo: 21, cor: CORES_VIDEO.textoFraco,
        maxLargura: 880, maxLinhas: 1, alpha: entrada(local, 1.5, 0.5)
      });
    }
    const notas = [];
    if (dados.locais.some((l) => l.aproximado)) notas.push('Casa e Trabalho: posição aproximada por bairro.');
    if (dados.semPino.length) notas.push(fmt(dados.semPino.length) + (dados.semPino.length === 1 ? ' lugar sem pino.' : ' lugares sem pino.'));
    if (classificacao.foraDoMapa.length) notas.push(fmt(classificacao.foraDoMapa.length) + (classificacao.foraDoMapa.length === 1 ? ' lugar fora do mapa.' : ' lugares fora do mapa.'));
    if (dados.sessoesSemLocal) notas.push(fmt(dados.sessoesSemLocal) + (dados.sessoesSemLocal === 1 ? ' sessão sem local.' : ' sessões sem local.'));
    desenharTexto(ctx, notas.join(' ') || 'Cada número do mapa é o mesmo número da lista.', 540, 1152 + alturaRanking + 34, {
      tamanho: 31, minimo: 24, cor: CORES_VIDEO.textoSuave,
      maxLargura: 920, maxLinhas: 2, alpha: entrada(local, 1.3, 0.6)
    });
  }

  function cenaConquistas(ctx, resumo, local) {
    const c = resumo.conquistas || {};
    tituloCena(ctx, 'Retrospectiva ' + resumo.ano, 'Conquistas', local);
    let p = entrada(local, 0.2, 0.7);
    desenharTexto(ctx, '🏆', 540, 500 + (1 - p) * 30, {
      tamanho: 190, minimo: 120, maxLargura: 400, maxLinhas: 1, alpha: p
    });
    p = entrada(local, 0.5, 1.4);
    desenharTexto(ctx, fmt((Number(c.noAno) || 0) * p), 540, 760, {
      tamanho: 190, minimo: 90, peso: 700, cor: CORES_VIDEO.dourado,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.5, 0.5)
    });
    desenharTexto(ctx, (c.noAno === 1 ? 'conquista desbloqueada' : 'conquistas desbloqueadas') + ' em ' + resumo.ano,
      540, 990, {
        tamanho: 48, minimo: 36, cor: CORES_VIDEO.textoSuave,
        maxLargura: 920, maxLinhas: 2, alpha: entrada(local, 0.9, 0.6)
      });
    desenharTexto(ctx, fmt(c.total) + ' de ' + fmt(c.catalogo) + ' no total', 540, 1090, {
      tamanho: 44, minimo: 34, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 1.1, 0.6)
    });
    if (c.destaque && c.destaque.nome) {
      const pc = entrada(local, 1.35, 0.7);
      cartaoVideo(ctx, 110, 1230, 860, 380, pc);
      desenharTexto(ctx, 'DESTAQUE', 540, 1280, {
        tamanho: 32, minimo: 26, peso: 700, cor: CORES_VIDEO.textoFraco,
        maxLargura: 780, maxLinhas: 1, alpha: pc
      });
      let y = desenharTexto(ctx, limpo(c.destaque.nome), 540, 1340, {
        tamanho: 60, minimo: 38, peso: 600, display: true,
        maxLargura: 780, maxLinhas: 2, alpha: pc
      });
      if (c.destaque.descricao) {
        desenharTexto(ctx, limpo(c.destaque.descricao), 540, y + 14, {
          tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoSuave,
          maxLargura: 780, maxLinhas: 2, alpha: pc
        });
      }
    }
  }

  // Quebra o texto sem truncar nunca: palavra maior que a largura é
  // partida por caracteres. A citação aparece inteira, sempre.
  function quebrarTextoCompleto(ctx, texto, maxLargura) {
    const palavras = String(texto || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const linhas = [];
    let atual = '';
    const empurrar = () => { if (atual) { linhas.push(atual); atual = ''; } };
    palavras.forEach((palavra) => {
      let resto = palavra;
      while (ctx.measureText(resto).width > maxLargura && resto.length > 1) {
        empurrar();
        let corte = resto.length - 1;
        while (corte > 1 && ctx.measureText(resto.slice(0, corte)).width > maxLargura) corte--;
        linhas.push(resto.slice(0, corte));
        resto = resto.slice(corte);
      }
      const tentativa = atual ? atual + ' ' + resto : resto;
      if (ctx.measureText(tentativa).width <= maxLargura || !atual) atual = tentativa;
      else { empurrar(); atual = resto; }
    });
    empurrar();
    return linhas;
  }

  // Maior fonte (64→30) em que a citação inteira cabe na área dada.
  function planejarCitacao(ctx, texto, maxLargura, maxAltura) {
    for (let tamanho = 64; tamanho >= 30; tamanho -= 2) {
      ctx.font = fonteVideo(tamanho, 500, true, 'italic');
      const linhas = quebrarTextoCompleto(ctx, texto, maxLargura);
      const alturaLinha = Math.round(tamanho * 1.34);
      if (linhas.length * alturaLinha <= maxAltura) {
        return { tamanho, linhas, alturaLinha, altura: linhas.length * alturaLinha };
      }
    }
    ctx.font = fonteVideo(30, 500, true, 'italic');
    const linhas = quebrarTextoCompleto(ctx, texto, maxLargura);
    const alturaLinha = Math.round(30 * 1.34);
    return { tamanho: 30, linhas, alturaLinha, altura: linhas.length * alturaLinha };
  }

  function cenaCitacao(ctx, resumo, local, contexto) {
    const citacao = contexto.citacao;
    if (!citacao) return;
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo), 'Sua citação favorita', local);
    let p = entrada(local, 0.2, 0.7);
    desenharTexto(ctx, '“', 540, 400 + (1 - p) * 20, {
      tamanho: 170, minimo: 120, peso: 700, display: true,
      cor: CORES_VIDEO.dourado, maxLargura: 300, maxLinhas: 1, alpha: p
    });
    const texto = limpo(citacao.trecho);
    const areaTopo = 620;
    const areaAltura = 760; // até ~1380, antes do cartão de atribuição
    const plano = planejarCitacao(ctx, texto, 880, areaAltura);
    const yInicio = areaTopo + Math.max(0, (areaAltura - plano.altura) / 2);
    p = entrada(local, 0.45, 0.9);
    ctx.save();
    ctx.globalAlpha *= p;
    ctx.font = fonteVideo(plano.tamanho, 500, true, 'italic');
    ctx.fillStyle = CORES_VIDEO.texto;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    plano.linhas.forEach((linha, i) => {
      ctx.fillText(linha, 540, yInicio + (1 - p) * 24 + i * plano.alturaLinha);
    });
    ctx.restore();
    // Atribuição: capa pequena + livro/autor/página, se registrados.
    const pc = entrada(local, 1.1, 0.7);
    const temLivro = !!(limpo(citacao.livroTitulo) || limpo(citacao.autor));
    if (temLivro) {
      cartaoVideo(ctx, 140, 1440, 800, 270, pc);
      const comCapa = !!citacao.capa;
      if (comCapa) {
        desenharCapa(ctx, { titulo: citacao.livroTitulo, capa: citacao.capa },
          180, 1475, 133, 200, pc, contexto.imagens);
      }
      const xTexto = comCapa ? 350 : 540;
      const alinhamento = comCapa ? 'left' : 'center';
      const larguraTexto = comCapa ? 550 : 720;
      let y = 1485;
      if (limpo(citacao.livroTitulo)) {
        y = desenharTexto(ctx, limpo(citacao.livroTitulo), xTexto, y, {
          tamanho: 48, minimo: 32, peso: 600, display: true,
          maxLargura: larguraTexto, maxLinhas: 2, alinhamento, alpha: pc
        });
      }
      const detalhe = [limpo(citacao.autor),
        limpo(citacao.pagina) ? 'pág. ' + limpo(citacao.pagina) : '']
        .filter(Boolean).join(' · ');
      if (detalhe) {
        desenharTexto(ctx, detalhe, xTexto, y + 10, {
          tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
          maxLargura: larguraTexto, maxLinhas: 1, alinhamento, alpha: pc
        });
      }
    }
  }

  function cenaFecho(ctx, resumo, local, contexto) {
    const p = entrada(local, 0, 0.7);
    desenharTexto(ctx, 'E que venha o', 540, 330 + (1 - p) * 26, {
      tamanho: 64, minimo: 44, peso: 600, display: true,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    desenharTexto(ctx, 'próximo capítulo', 540, 420 + (1 - p) * 26, {
      tamanho: 88, minimo: 52, peso: 700, display: true, cor: CORES_VIDEO.dourado,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    const itens = [];
    if (resumo.maiorLivro) {
      itens.push({
        rotulo: 'Maior livro', valor: limpo(resumo.maiorLivro.titulo),
        detalhe: fmt(resumo.maiorLivro.numPag) + ' páginas'
      });
    }
    if (resumo.leituraMaisRapida) {
      itens.push({
        rotulo: 'Leitura mais rápida', valor: limpo(resumo.leituraMaisRapida.titulo),
        detalhe: fmt1(resumo.leituraMaisRapida.velocidade) + ' pág/h'
      });
    }
    itens.forEach((item, i) => {
      const y = 620 + i * 330;
      const pc = entrada(local, 0.4 + i * 0.3, 0.7);
      cartaoVideo(ctx, 110, y, 860, 290, pc);
      desenharTexto(ctx, item.rotulo.toUpperCase(), 540, y + 38, {
        tamanho: 32, minimo: 26, peso: 700, cor: CORES_VIDEO.textoFraco,
        maxLargura: 780, maxLinhas: 1, alpha: pc
      });
      desenharTexto(ctx, item.valor, 540, y + 92, {
        tamanho: 56, minimo: 36, peso: 600, display: true,
        maxLargura: 780, maxLinhas: 2, alpha: pc
      });
      desenharTexto(ctx, item.detalhe, 540, y + 222, {
        tamanho: 42, minimo: 32, peso: 700, cor: CORES_VIDEO.dourado,
        maxLargura: 780, maxLinhas: 1, alpha: pc
      });
    });
    const comparacoes = comparacoesTexto(resumo);
    if (comparacoes.length) {
      desenharTexto(ctx, comparacoes.join(' · '), 540, 620 + itens.length * 330 + 30, {
        tamanho: 42, minimo: 32, cor: CORES_VIDEO.textoSuave,
        maxLargura: 900, maxLinhas: 3, alpha: entrada(local, 1.2, 0.7)
      });
    }
    const pf = entrada(local, 1.6, 0.8);
    desenharTexto(ctx, contexto.marca, 540, 1560, {
      tamanho: 72, minimo: 44, peso: 700, display: true,
      maxLargura: 920, maxLinhas: 1, alpha: pf
    });
    desenharTexto(ctx, 'retrospectiva ' + resumo.ano + (contexto.nome ? ' · ' + contexto.nome : ''),
      540, 1660, {
        tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
        maxLargura: 920, maxLinhas: 1, alpha: pf
      });
  }


  // ---------- Retrospectiva do mês: cenas ----------
  // Mesma ordem aprovada pelo Eder; cena sem dado não entra. Como a
  // anual, fecha em 59,9s para caber num único story do Instagram.
  function montarCenasMes(resumo, citacao) {
    const vazio = !resumo.livrosFinalizados && !resumo.paginasLidas && !resumo.diasComLeitura;
    if (vazio) return [];
    const ritmo = resumo.ritmo || {};
    const temRitmo = !!((ritmo.paginasPorSemana || []).some((s) => s.paginas > 0) ||
      ritmo.maiorSequencia > 1 || resumo.mediaPaginasPorDiaLeitura > 0);
    const atuais = Array.isArray(resumo.livrosAtuais) ? resumo.livrosAtuais : [];
    const cenas = [
      { id: 'aberturaMes', titulo: 'Abertura', duracao: 2 },
      { id: 'numerosMes', titulo: 'Seu mês em números', duracao: 2.6 }
    ];
    if (Array.isArray(resumo.capas) && resumo.capas.length) {
      cenas.push({ id: 'capasMes', titulo: 'Os livros do mês', duracao: 2.6 });
    }
    if (atuais.length) {
      cenas.push({
        id: 'lendoAgora', titulo: 'Lendo agora',
        duracao: atuais.length > 1 ? 3.6 : 3.2
      });
    }
    if (resumo.livroDoMes) cenas.push({ id: 'livroDoMes', titulo: 'Livro do mês', duracao: 2.6 });
    if (resumo.livroMaisTempo) {
      cenas.push({ id: 'livroMaisTempoMes', titulo: 'O livro que mais ocupou seu mês', duracao: 2.6 });
    }
    if (temRitmo) cenas.push({ id: 'ritmoMes', titulo: 'Seu ritmo', duracao: 2.8 });
    if (resumo.diaRecorde || ritmo.maiorSequencia > 1) {
      cenas.push({ id: 'diaRecordeMes', titulo: 'Seu dia recorde', duracao: 2.6 });
    }
    if (temLocais(resumo)) cenas.push({ id: 'locais', titulo: 'Onde você leu', duracao: 3.6 });
    if (resumo.autorTop || resumo.generoTop) {
      cenas.push({ id: 'autorGenero', titulo: 'Autor e gênero do mês', duracao: 2.2 });
    }
    if (citacao && limpo(citacao.trecho)) {
      cenas.push({ id: 'citacao', titulo: 'Sua citação favorita', duracao: duracaoCitacao(citacao, true) });
    }
    cenas.push({ id: 'fechoMes', titulo: 'Fecho', duracao: 2.8 });
    cenas.forEach((cena) => {
      if (cena.id !== 'citacao') cena.duracao = duracaoCena(cena.duracao);
    });
    return ajustarDuracaoTotalStory(cenas);
  }

  function capitalizar(texto) {
    const t = limpo(texto);
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
  }

  function cenaAberturaMes(ctx, resumo, local, contexto) {
    let p = entrada(local, 0, 0.6);
    desenharTexto(ctx, (contexto.marca + ' apresenta').toUpperCase(), 540, 320 + (1 - p) * 26, {
      tamanho: 34, minimo: 26, peso: 700, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    p = entrada(local, 0.2, 0.7);
    desenharTexto(ctx, 'Meu mês de leitura', 540, 400 + (1 - p) * 30, {
      tamanho: 84, minimo: 48, peso: 600, display: true,
      maxLargura: 920, maxLinhas: 2, alpha: p
    });
    p = entrada(local, 0.45, 0.8);
    const escala = 0.92 + 0.08 * p;
    desenharTexto(ctx, capitalizar(resumo.nomeMes), 540, 590, {
      tamanho: Math.round(178 * escala), minimo: 90, peso: 700, display: true,
      maxLargura: 940, maxLinhas: 1, alpha: p
    });
    desenharTexto(ctx, String(resumo.ano), 540, 830, {
      tamanho: 84, minimo: 52, peso: 700, display: true, cor: CORES_VIDEO.dourado,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    if (contexto.nome) {
      p = entrada(local, 0.85, 0.6);
      desenharTexto(ctx, contexto.nome, 540, 1000 + (1 - p) * 22, {
        tamanho: 56, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
        maxLargura: 920, maxLinhas: 1, alpha: p
      });
    }
    p = entrada(local, 1.1, 0.6);
    ctx.save();
    ctx.globalAlpha *= p;
    ctx.fillStyle = CORES_VIDEO.dourado;
    ctx.fillRect(440, 1140, 200, 5);
    ctx.restore();
    desenharTexto(ctx, ehMesCorrente(resumo)
      ? 'O mês até aqui, dentro dos livros'
      : 'Um mês inteiro dentro dos livros', 540, 1200 + (1 - p) * 18, {
      tamanho: 46, minimo: 32, estilo: 'italic', display: true,
      cor: CORES_VIDEO.textoSuave, maxLargura: 920, maxLinhas: 2, alpha: p
    });
  }

  function cenaNumerosMes(ctx, resumo, local) {
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo), 'Seu mês em números', local);
    const p = entrada(local, 0.15, 1.5);
    const itens = [
      { valor: fmt((Number(resumo.livrosFinalizados) || 0) * p), rotulo: 'livros concluídos' },
      { valor: fmt((Number(resumo.paginasLidas) || 0) * p), rotulo: 'páginas lidas' },
      { valor: fmt1((Number(resumo.horasLidas) || 0) * p) + 'h', rotulo: 'de leitura' },
      { valor: fmt((Number(resumo.diasComLeitura) || 0) * p), rotulo: 'dias lendo' }
    ];
    itens.forEach((item, i) => {
      const x = i % 2 === 0 ? 80 : 560;
      const y = i < 2 ? 520 : 930;
      const entradaCartao = entrada(local, 0.1 + i * 0.12, 0.6);
      cartaoVideo(ctx, x, y, 440, 370, entradaCartao);
      desenharTexto(ctx, item.valor, x + 220, y + 78, {
        tamanho: 104, minimo: 56, peso: 700, maxLargura: 400, maxLinhas: 1,
        alpha: entradaCartao
      });
      desenharTexto(ctx, item.rotulo, x + 220, y + 225, {
        tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
        maxLargura: 400, maxLinhas: 2, alpha: entradaCartao
      });
    });
    if (resumo.mediaPaginasPorDiaLeitura > 0) {
      desenharTexto(ctx,
        fmt(resumo.mediaPaginasPorDiaLeitura) + ' páginas por dia de leitura',
        540, 1430, {
          tamanho: 46, minimo: 34, cor: CORES_VIDEO.textoSuave,
          maxLargura: 900, maxLinhas: 2, alpha: entrada(local, 1.2, 0.7)
        });
    }
  }

  function cenaCapasMes(ctx, resumo, local, contexto) {
    const capas = Array.isArray(resumo.capas) ? resumo.capas : [];
    const subtitulo = fmt(resumo.livrosFinalizados) +
      (resumo.livrosFinalizados === 1 ? ' livro concluído' : ' livros concluídos') +
      (capas.length !== resumo.livrosFinalizados ? ' · ' + fmt(capas.length) + ' capas' : '');
    // Um ou dois livros: destaque grande, não mosaico apertado.
    if (capas.length >= 3) {
      cenaMosaico(ctx, resumo, local, contexto, {
        rotuloTopo: 'Retrospectiva · ' + rotuloPeriodo(resumo),
        titulo: 'Os livros do mês', subtitulo
      });
      return;
    }
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo), 'Os livros do mês', local);
    desenharTexto(ctx, subtitulo, 540, 392, {
      tamanho: 42, minimo: 32, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.15, 0.6)
    });
    if (capas.length === 1) {
      const livro = capas[0];
      const p = entrada(local, 0.2, 0.8);
      const larguraCapa = 440 * (0.94 + 0.06 * p);
      desenharCapa(ctx, livro, 540 - larguraCapa / 2, 500, larguraCapa, larguraCapa * 1.5, p, contexto.imagens);
      let y = desenharTexto(ctx, limpo(livro.titulo), 540, 1210, {
        tamanho: 62, minimo: 38, peso: 600, display: true,
        maxLargura: 900, maxLinhas: 2, alpha: entrada(local, 0.55, 0.7)
      });
      if (livro.autor) {
        desenharTexto(ctx, limpo(livro.autor), 540, y + 10, {
          tamanho: 44, minimo: 32, cor: CORES_VIDEO.textoFraco,
          maxLargura: 900, maxLinhas: 1, alpha: entrada(local, 0.7, 0.7)
        });
      }
      return;
    }
    capas.forEach((livro, i) => {
      const p = entrada(local, 0.2 + i * 0.25, 0.8);
      const x = i === 0 ? 90 : 570;
      desenharCapa(ctx, livro, x, 520, 420, 630, p, contexto.imagens);
      let y = desenharTexto(ctx, limpo(livro.titulo), x + 210, 1200, {
        tamanho: 48, minimo: 32, peso: 600, display: true,
        maxLargura: 420, maxLinhas: 3, alpha: entrada(local, 0.6 + i * 0.2, 0.7)
      });
      if (livro.autor) {
        desenharTexto(ctx, limpo(livro.autor), x + 210, y + 8, {
          tamanho: 38, minimo: 30, cor: CORES_VIDEO.textoFraco,
          maxLargura: 420, maxLinhas: 1, alpha: entrada(local, 0.75 + i * 0.2, 0.7)
        });
      }
    });
  }

  function linhaProgressoAtual(livro) {
    if (livro.paginaAtual === null || livro.paginaAtual === undefined) return '';
    if (livro.totalPaginas > 0) {
      return 'página ' + fmt(livro.paginaAtual) + ' de ' + fmt(livro.totalPaginas);
    }
    return 'página ' + fmt(livro.paginaAtual);
  }
  function linhaVolumeAtual(livro) {
    const partes = [];
    if (livro.obra && limpo(livro.obra) !== limpo(livro.titulo)) partes.push(limpo(livro.obra));
    if (livro.volumeNumero && livro.volumeTotal) {
      partes.push('volume ' + livro.volumeNumero + ' de ' + livro.volumeTotal);
    }
    if (livro.status === 'Pausado') partes.push('pausado');
    return partes.join(' · ');
  }

  // Barra de progresso animada do livro atual. Devolve o y abaixo.
  function barraProgressoAtual(ctx, livro, local, x, y, largura, alpha) {
    if (livro.percentual === null || livro.percentual === undefined) {
      return desenharTexto(ctx, 'Progresso não registrado nas sessões deste mês',
        x + largura / 2, y, {
          tamanho: 38, minimo: 30, estilo: 'italic', cor: CORES_VIDEO.textoFraco,
          maxLargura: largura, maxLinhas: 2, alpha
        });
    }
    const p = entrada(local, 0.5, 1.3);
    desenharTexto(ctx, fmt(livro.percentual) + '% lido', x, y, {
      tamanho: 48, minimo: 34, peso: 700, cor: CORES_VIDEO.dourado,
      maxLargura: largura / 2, maxLinhas: 1, alinhamento: 'left', alpha
    });
    if (livro.faltam !== null && livro.faltam !== undefined) {
      desenharTexto(ctx, 'faltam ' + fmt(livro.faltam) + ' páginas', x + largura, y + 6, {
        tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
        maxLargura: largura / 2, maxLinhas: 1, alinhamento: 'right', alpha
      });
    }
    const yBarra = y + 78;
    ctx.save();
    ctx.globalAlpha *= alpha;
    retanguloArredondado(ctx, x, yBarra, largura, 28, 14);
    ctx.fillStyle = 'rgba(255,254,251,0.18)';
    ctx.fill();
    const fracao = Math.max(0, Math.min(1, livro.percentual / 100)) * p;
    if (fracao > 0) {
      retanguloArredondado(ctx, x, yBarra, Math.max(28, largura * fracao), 28, 14);
      ctx.fillStyle = CORES_VIDEO.dourado;
      ctx.fill();
    }
    ctx.restore();
    return yBarra + 28;
  }

  function cenaLendoAgora(ctx, resumo, local, contexto) {
    const atuais = Array.isArray(resumo.livrosAtuais) ? resumo.livrosAtuais : [];
    if (!atuais.length) return;
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo), 'Lendo agora', local);
    const destaque = atuais[0];
    const outros = atuais.slice(1, 6);
    const extras = atuais.length - 1 - outros.length;
    const p = entrada(local, 0.2, 0.8);
    const pTexto = entrada(local, 0.5, 0.7);

    if (!outros.length && !extras) {
      // Um livro só: capa grande centrada, progresso embaixo.
      const larguraCapa = 400 * (0.94 + 0.06 * p);
      desenharCapa(ctx, destaque, 540 - larguraCapa / 2, 420,
        larguraCapa, larguraCapa * 1.5, p, contexto.imagens);
      let y = desenharTexto(ctx, limpo(destaque.titulo), 540, 1060, {
        tamanho: 62, minimo: 38, peso: 600, display: true,
        maxLargura: 900, maxLinhas: 2, alpha: pTexto
      });
      if (destaque.autor) {
        y = desenharTexto(ctx, limpo(destaque.autor), 540, y + 8, {
          tamanho: 44, minimo: 32, cor: CORES_VIDEO.textoFraco,
          maxLargura: 900, maxLinhas: 1, alpha: pTexto
        });
      }
      const volume = linhaVolumeAtual(destaque);
      if (volume) {
        y = desenharTexto(ctx, volume, 540, y + 6, {
          tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
          maxLargura: 900, maxLinhas: 1, alpha: pTexto
        });
      }
      const progresso = linhaProgressoAtual(destaque);
      if (progresso) {
        y = desenharTexto(ctx, progresso, 540, y + 16, {
          tamanho: 52, minimo: 36, peso: 700, cor: CORES_VIDEO.textoSuave,
          maxLargura: 900, maxLinhas: 1, alpha: entrada(local, 0.8, 0.6)
        });
      }
      y = barraProgressoAtual(ctx, destaque, local, 110, Math.max(y + 26, 1400),
        860, entrada(local, 0.9, 0.6));
      if (destaque.paginasNoMes > 0) {
        desenharTexto(ctx, '+' + fmt(destaque.paginasNoMes) + ' páginas neste mês',
          540, y + 34, {
            tamanho: 46, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
            maxLargura: 900, maxLinhas: 1, alpha: entrada(local, 1.3, 0.6)
          });
      }
      return;
    }

    // Vários em andamento: destaque à esquerda, os demais em linhas.
    desenharCapa(ctx, destaque, 90, 450, 320, 480, p, contexto.imagens);
    let y = desenharTexto(ctx, limpo(destaque.titulo), 450, 460, {
      tamanho: 56, minimo: 36, peso: 600, display: true,
      maxLargura: 540, maxLinhas: 3, alinhamento: 'left', alpha: pTexto
    });
    if (destaque.autor) {
      y = desenharTexto(ctx, limpo(destaque.autor), 450, y + 8, {
        tamanho: 42, minimo: 32, cor: CORES_VIDEO.textoFraco,
        maxLargura: 540, maxLinhas: 1, alinhamento: 'left', alpha: pTexto
      });
    }
    const volume = linhaVolumeAtual(destaque);
    if (volume) {
      y = desenharTexto(ctx, volume, 450, y + 6, {
        tamanho: 38, minimo: 30, cor: CORES_VIDEO.textoFraco,
        maxLargura: 540, maxLinhas: 2, alinhamento: 'left', alpha: pTexto
      });
    }
    const progresso = linhaProgressoAtual(destaque);
    if (progresso) {
      y = desenharTexto(ctx, progresso, 450, y + 18, {
        tamanho: 50, minimo: 36, peso: 700, cor: CORES_VIDEO.textoSuave,
        maxLargura: 540, maxLinhas: 1, alinhamento: 'left',
        alpha: entrada(local, 0.8, 0.6)
      });
    }
    y = barraProgressoAtual(ctx, destaque, local, 90, 990, 900,
      entrada(local, 0.9, 0.6));
    if (destaque.paginasNoMes > 0) {
      y = desenharTexto(ctx, '+' + fmt(destaque.paginasNoMes) + ' páginas neste mês',
        90, y + 26, {
          tamanho: 44, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
          maxLargura: 900, maxLinhas: 1, alinhamento: 'left',
          alpha: entrada(local, 1.25, 0.6)
        });
    }
    const topoLinhas = Math.max(y + 40, 1240);
    const linhasTotal = outros.length + (extras > 0 ? 1 : 0);
    const alturaLinha = Math.min(150, Math.max(84, (1740 - topoLinhas) / Math.max(1, linhasTotal)));
    outros.forEach((livro, i) => {
      const yLinha = topoLinhas + i * alturaLinha;
      const pl = entrada(local, 1.1 + i * 0.18, 0.6);
      const alturaCapa = alturaLinha - 14;
      desenharCapa(ctx, livro, 90, yLinha, alturaCapa * (2 / 3), alturaCapa, pl, contexto.imagens);
      const xTexto = 90 + alturaCapa * (2 / 3) + 30;
      let yTexto = desenharTexto(ctx, limpo(livro.titulo), xTexto, yLinha + 2, {
        tamanho: alturaLinha >= 130 ? 44 : 38, minimo: 30, peso: 600, display: true,
        maxLargura: 990 - xTexto, maxLinhas: 1, alinhamento: 'left', alpha: pl
      });
      const detalhe = [linhaProgressoAtual(livro),
        livro.percentual !== null && livro.percentual !== undefined
          ? fmt(livro.percentual) + '%' : '',
        linhaVolumeAtual(livro)].filter(Boolean).join(' · ');
      if (detalhe) {
        desenharTexto(ctx, detalhe, xTexto, yTexto + 4, {
          tamanho: 36, minimo: 28, cor: CORES_VIDEO.textoFraco,
          maxLargura: 990 - xTexto, maxLinhas: 1, alinhamento: 'left', alpha: pl
        });
      }
    });
    if (extras > 0) {
      desenharTexto(ctx, '+' + fmt(extras) +
        (extras === 1 ? ' outro livro em andamento' : ' outros livros em andamento'),
        90, topoLinhas + outros.length * alturaLinha + 6, {
          tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
          maxLargura: 900, maxLinhas: 1, alinhamento: 'left',
          alpha: entrada(local, 1.6, 0.6)
        });
    }
  }

  function cenaLivroDoMes(ctx, resumo, local, contexto) {
    const livro = resumo.livroDoMes;
    const linhas = [];
    if (livro.nota !== null && livro.nota !== undefined && !isNaN(livro.nota) && Number(livro.nota) > 0) {
      linhas.push(textoEstrelas(livro.nota) + '  nota ' + fmt1(livro.nota) + ' de 5');
    }
    if (criteriosTexto(livro)) linhas.push(criteriosTexto(livro));
    if (empateTexto(resumo.livrosDoMesEmpatados, livro)) linhas.push(empateTexto(resumo.livrosDoMesEmpatados, livro));
    if (livro.numPag > 0) linhas.push(fmt(livro.numPag) + ' páginas');
    cenaLivro(ctx, 'Livro do mês', livro, linhas, local, contexto);
  }

  function cenaLivroMaisTempoMes(ctx, resumo, local, contexto) {
    const livro = resumo.livroMaisTempo;
    const linhas = [
      fmt1(livro.horas) + 'h de leitura registradas',
      fmt(livro.paginas) + ' páginas em ' + fmt(livro.sessoes) +
        (livro.sessoes === 1 ? ' sessão' : ' sessões')
    ];
    cenaLivro(ctx, 'O livro que mais ocupou seu mês', livro, linhas, local, contexto,
      'Critério: mais horas registradas nas sessões do mês.');
  }

  function comparacaoMesLinhas(resumo) {
    const c = resumo.comparacao;
    if (!c || (!c.paginasAnterior && !c.minutosAnterior)) return [];
    const linhas = [];
    const sinal = (n) => (n > 0 ? '+' : '−');
    if (c.diferencaPaginas !== 0) {
      linhas.push(sinal(c.diferencaPaginas) + fmt(Math.abs(c.diferencaPaginas)) +
        ' páginas que em ' + c.nomeMesAnterior);
    }
    if (Math.abs(c.diferencaMinutos) >= 6) {
      linhas.push(sinal(c.diferencaMinutos) +
        fmt1(Math.abs(c.diferencaMinutos) / 60) + 'h de leitura que em ' + c.nomeMesAnterior);
    }
    if (!linhas.length) linhas.push('Mesmo ritmo de ' + c.nomeMesAnterior);
    return linhas;
  }

  function cenaRitmoMes(ctx, resumo, local) {
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo), 'Seu ritmo', local);
    const ritmo = resumo.ritmo || {};
    const semanas = Array.isArray(ritmo.paginasPorSemana) ? ritmo.paginasPorSemana : [];
    const maior = Math.max(0, ...semanas.map((s) => s.paginas || 0));
    desenharTexto(ctx, 'páginas por semana', 540, 470, {
      tamanho: 42, minimo: 34, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.15, 0.6)
    });
    const baseY = 1180;
    const alturaMax = 520;
    const slot = semanas.length ? 900 / semanas.length : 900;
    semanas.forEach((semana, i) => {
      const p = entrada(local, 0.25 + i * 0.12, 0.7);
      const altura = maior > 0
        ? Math.max(10, ((semana.paginas || 0) / maior) * alturaMax) * p : 10 * p;
      const larguraBarra = Math.min(110, slot - 50);
      const x = 90 + i * slot + (slot - larguraBarra) / 2;
      ctx.save();
      ctx.globalAlpha *= entrada(local, 0.2, 0.5);
      retanguloArredondado(ctx, x, baseY - altura, larguraBarra, altura, 12);
      ctx.fillStyle = semana.paginas === maior && maior > 0
        ? CORES_VIDEO.dourado : 'rgba(201,210,194,0.55)';
      ctx.fill();
      ctx.restore();
      desenharTexto(ctx, fmt(semana.paginas), x + larguraBarra / 2, baseY - altura - 58, {
        tamanho: 40, minimo: 30, peso: 700, maxLargura: slot, maxLinhas: 1,
        alpha: entrada(local, 0.9, 0.5)
      });
      desenharTexto(ctx, semana.rotulo, x + larguraBarra / 2, baseY + 22, {
        tamanho: 36, minimo: 28, cor: CORES_VIDEO.textoFraco,
        maxLargura: slot, maxLinhas: 1, alpha: entrada(local, 0.35, 0.5)
      });
    });
    desenharTexto(ctx, 'dias do mês', 540, baseY + 84, {
      tamanho: 34, minimo: 28, cor: CORES_VIDEO.textoFraco,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.5, 0.5)
    });
    const notas = [];
    if (resumo.mediaPaginasPorDiaLeitura > 0) {
      notas.push(fmt(resumo.mediaPaginasPorDiaLeitura) + ' páginas por dia de leitura');
    }
    comparacaoMesLinhas(resumo).forEach((linha) => notas.push(linha));
    notas.slice(0, 3).forEach((nota, i) => {
      desenharTexto(ctx, nota, 540, 1400 + i * 76, {
        tamanho: 46, minimo: 34, peso: 600, cor: CORES_VIDEO.textoSuave,
        maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 1.1 + i * 0.25, 0.6)
      });
    });
  }

  function cenaDiaRecordeMes(ctx, resumo, local, contexto) {
    const sequencia = (resumo.ritmo || {}).maiorSequencia || 0;
    if (resumo.diaRecorde) {
      cenaDiaRecorde(ctx, resumo, local, contexto, {
        rotuloTopo: 'Retrospectiva · ' + rotuloPeriodo(resumo), sequencia
      });
      return;
    }
    // Sem dia recorde (sem páginas em sessões), a sequência sustenta a cena.
    tituloCena(ctx, 'Retrospectiva · ' + rotuloPeriodo(resumo), 'Sua sequência', local);
    const p = entrada(local, 0.3, 1.4);
    desenharTexto(ctx, fmt(sequencia * p), 540, 700, {
      tamanho: 240, minimo: 110, peso: 700, cor: CORES_VIDEO.dourado,
      maxLargura: 920, maxLinhas: 1, alpha: entrada(local, 0.3, 0.5)
    });
    desenharTexto(ctx, 'dias seguidos lendo', 540, 1010, {
      tamanho: 54, minimo: 38, cor: CORES_VIDEO.textoSuave,
      maxLargura: 920, maxLinhas: 2, alpha: entrada(local, 0.9, 0.6)
    });
  }

  function cenaFechoMes(ctx, resumo, local, contexto) {
    const p = entrada(local, 0, 0.6);
    desenharTexto(ctx, 'E que venha o', 540, 330 + (1 - p) * 24, {
      tamanho: 64, minimo: 44, peso: 600, display: true,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    desenharTexto(ctx, 'próximo capítulo', 540, 420 + (1 - p) * 24, {
      tamanho: 88, minimo: 52, peso: 700, display: true, cor: CORES_VIDEO.dourado,
      maxLargura: 920, maxLinhas: 1, alpha: p
    });
    const c = resumo.conquistas;
    const pc = entrada(local, 0.4, 0.7);
    if (c && c.noMes) {
      cartaoVideo(ctx, 110, 640, 860, 420, pc);
      desenharTexto(ctx, '🏆', 540, 690, {
        tamanho: 110, minimo: 80, maxLargura: 300, maxLinhas: 1, alpha: pc
      });
      let y = desenharTexto(ctx,
        fmt(c.noMes) + (c.noMes === 1 ? ' conquista desbloqueada' : ' conquistas desbloqueadas') +
        ' em ' + limpo(resumo.nomeMes), 540, 840, {
          tamanho: 50, minimo: 36, peso: 700, cor: CORES_VIDEO.textoSuave,
          maxLargura: 780, maxLinhas: 2, alpha: pc
        });
      if (c.destaque && c.destaque.nome) {
        desenharTexto(ctx, 'destaque: ' + limpo(c.destaque.nome), 540, y + 12, {
          tamanho: 42, minimo: 32, cor: CORES_VIDEO.textoFraco,
          maxLargura: 780, maxLinhas: 2, alpha: pc
        });
      }
    } else {
      cartaoVideo(ctx, 110, 680, 860, 330, pc);
      desenharTexto(ctx, capitalizar(resumo.nomeMes) + ' em uma linha', 540, 740, {
        tamanho: 36, minimo: 28, peso: 700, cor: CORES_VIDEO.textoFraco,
        maxLargura: 780, maxLinhas: 1, alpha: pc
      });
      desenharTexto(ctx,
        fmt(resumo.livrosFinalizados) + (resumo.livrosFinalizados === 1 ? ' livro' : ' livros') +
        ' · ' + fmt(resumo.paginasLidas) + ' páginas · ' + fmt1(resumo.horasLidas) + 'h',
        540, 820, {
          tamanho: 58, minimo: 38, peso: 700, display: true,
          maxLargura: 780, maxLinhas: 2, alpha: pc
        });
      desenharTexto(ctx, fmt(resumo.diasComLeitura) +
        (resumo.diasComLeitura === 1 ? ' dia lendo' : ' dias lendo'), 540, 930, {
          tamanho: 44, minimo: 34, cor: CORES_VIDEO.textoSuave,
          maxLargura: 780, maxLinhas: 1, alpha: pc
        });
    }
    const pf = entrada(local, 1.2, 0.7);
    desenharTexto(ctx, contexto.marca, 540, 1400, {
      tamanho: 72, minimo: 44, peso: 700, display: true,
      maxLargura: 920, maxLinhas: 1, alpha: pf
    });
    desenharTexto(ctx, 'retrospectiva · ' + rotuloPeriodo(resumo) +
      (contexto.nome ? ' · ' + contexto.nome : ''), 540, 1510, {
        tamanho: 40, minimo: 30, cor: CORES_VIDEO.textoFraco,
        maxLargura: 920, maxLinhas: 2, alpha: pf
      });
  }


  const DESENHADORES_CENA = {
    abertura: cenaAbertura, numeros: cenaNumeros, mosaico: cenaMosaico,
    livroDoAno: cenaLivroDoAno, livroMaisTempo: cenaLivroMaisTempo,
    diaRecorde: cenaDiaRecorde, ritmo: cenaRitmo,
    autorGenero: cenaAutorGenero, locais: cenaLocais, conquistas: cenaConquistas,
    citacao: cenaCitacao, fecho: cenaFecho,
    aberturaMes: cenaAberturaMes, numerosMes: cenaNumerosMes,
    capasMes: cenaCapasMes, lendoAgora: cenaLendoAgora,
    livroDoMes: cenaLivroDoMes, livroMaisTempoMes: cenaLivroMaisTempoMes,
    ritmoMes: cenaRitmoMes, diaRecordeMes: cenaDiaRecordeMes,
    fechoMes: cenaFechoMes
  };

  // Desenha um quadro completo do vídeo no instante `tempo` (segundos).
  // contexto: { nome, marca, imagens: Map url->img, logo: img|null }.
  function desenharQuadro(ctx, resumo, cenas, tempo, contexto) {
    atualizarCoresVideo();
    contexto = contexto || {};
    contexto = {
      nome: limpo(contexto.nome), marca: limpo(contexto.marca) || marcaDe(resumo),
      imagens: contexto.imagens || new Map(), logo: contexto.logo || null,
      citacao: contexto.citacao === undefined ? citacaoEscolhida(resumo) : contexto.citacao
    };
    // Fundo na identidade do cartaz (musgo + papel), igual nos dois temas.
    const fundo = ctx.createLinearGradient(0, 0, 0, VIDEO.altura);
    fundo.addColorStop(0, CORES_VIDEO.fundoTopo);
    fundo.addColorStop(0.78, CORES_VIDEO.fundoBase);
    fundo.addColorStop(1, CORES_VIDEO.fundoBase);
    ctx.fillStyle = fundo;
    ctx.fillRect(0, 0, VIDEO.largura, VIDEO.altura);
    const brilho = ctx.createRadialGradient(540, 100, 60, 540, 100, 950);
    brilho.addColorStop(0, 'rgba(139,160,137,0.55)');
    brilho.addColorStop(1, 'rgba(139,160,137,0)');
    ctx.fillStyle = brilho;
    ctx.fillRect(0, 0, VIDEO.largura, VIDEO.altura);

    const info = cenaEm(cenas, tempo);
    if (!info) {
      desenharTexto(ctx, ehMes(resumo)
        ? 'Sem leitura registrada neste mês — ainda.'
        : 'Sem leitura registrada neste ano — ainda.', 540, 880, {
        tamanho: 52, minimo: 36, peso: 600, display: true,
        maxLargura: 880, maxLinhas: 3
      });
      return null;
    }
    // Transição suave entre cenas: fade na entrada e na saída.
    const alphaCena = Math.min(1, info.local / 0.35, (info.cena.duracao - info.local) / 0.35);
    ctx.save();
    ctx.globalAlpha = Math.max(0, alphaCena);
    const desenhador = DESENHADORES_CENA[info.cena.id];
    if (desenhador) desenhador(ctx, resumo, info.local, contexto);
    ctx.restore();

    // Barrinhas de progresso por cena, como nos stories.
    const n = cenas.length;
    const gap = 10;
    const larguraSegmento = (960 - (n - 1) * gap) / n;
    cenas.forEach((cena, i) => {
      const x = 60 + i * (larguraSegmento + gap);
      retanguloArredondado(ctx, x, 54, larguraSegmento, 8, 4);
      ctx.fillStyle = 'rgba(255,254,251,0.28)';
      ctx.fill();
      const fracao = i < info.indice ? 1 : i === info.indice ? info.progresso : 0;
      if (fracao > 0) {
        retanguloArredondado(ctx, x, 54, Math.max(8, larguraSegmento * fracao), 8, 4);
        ctx.fillStyle = CORES_VIDEO.dourado;
        ctx.fill();
      }
    });

    // Rodapé com a marca em todas as cenas.
    const textoRodape = contexto.marca + ' · retrospectiva · ' + rotuloPeriodo(resumo);
    ctx.font = fonteVideo(34, 600);
    const larguraTexto = ctx.measureText(textoRodape).width;
    if (contexto.logo && contexto.logo.width) {
      ctx.drawImage(contexto.logo, 540 - larguraTexto / 2 - 58, 1822, 44, 44);
    }
    desenharTexto(ctx, textoRodape, 540, 1828, {
      tamanho: 34, minimo: 28, peso: 600, cor: CORES_VIDEO.textoFraco,
      maxLargura: 880, maxLinhas: 1
    });
    return info;
  }

  // --- prévia, reprodução e gravação ---
  function contextoVideoAtual() {
    return {
      nome: limpo(nomeAtual) || limpo(resumoAtual && resumoAtual.nomeLeitor),
      marca: marcaDe(resumoAtual),
      imagens: cacheImagensVideo,
      logo: estadoVideo.logo,
      citacao: citacaoEscolhida(resumoAtual)
    };
  }

  function avisoVideo(cenas) {
    const duracao = Math.round(duracaoTotal(cenas));
    const formato = formatoVideoAtual();
    if (!formato) {
      return 'Este navegador não grava vídeo aqui dentro. Você ainda pode baixar os cartões como imagens numeradas e postar em sequência nos stories.';
    }
    if (formato.extensao === 'mp4') {
      return 'Vídeo de ' + duracao + 's em MP4 (1080×1920), pronto para um único story do Instagram. Sem música — você adiciona no Instagram. Durante a geração, deixe esta tela aberta.';
    }
    return 'Vídeo de ' + duracao + 's em WebM (1080×1920), no tempo de um único story: este navegador não grava MP4, e alguns apps preferem MP4. Se o Instagram recusar, baixe os cartões como imagens numeradas e poste em sequência. Sem música — você adiciona no Instagram. Durante a geração, deixe esta tela aberta.';
  }

  function rotuloCitacao(citacao) {
    const trecho = limpo(citacao.trecho);
    const curto = trecho.length > 90 ? trecho.slice(0, 90).trimEnd() + '…' : trecho;
    const livro = limpo(citacao.livroTitulo);
    return '“' + curto + '”' + (livro ? ' — ' + livro : '');
  }

  function opcoesCitacaoHtml(resumo, busca) {
    const termo = limpo(busca).toLowerCase();
    const citacoes = (Array.isArray(resumo.citacoes) ? resumo.citacoes : [])
      .filter((c) => !termo ||
        (limpo(c.trecho) + ' ' + limpo(c.livroTitulo) + ' ' + limpo(c.autor))
          .toLowerCase().includes(termo));
    const escolhida = citacaoEscolhida(resumo);
    let html = '<option value="">Sem citação</option>';
    const grupo = (rotulo, lista) => {
      if (!lista.length) return '';
      return '<optgroup label="' + esc(rotulo) + '">' + lista.map((c) =>
        '<option value="' + esc(c.id) + '"' +
        (escolhida && String(c.id) === String(escolhida.id) ? ' selected' : '') +
        '>' + esc(rotuloCitacao(c)) + '</option>').join('') + '</optgroup>';
    };
    if (ehMes(resumo)) {
      const doMes = (c) => c.ano === resumo.ano && c.mes === resumo.mes;
      html += grupo('Citações de ' + rotuloPeriodo(resumo), citacoes.filter(doMes));
      html += grupo('De outros meses', citacoes.filter((c) => !doMes(c)));
    } else {
      html += grupo('Citações de ' + resumo.ano, citacoes.filter((c) => c.ano === resumo.ano));
      html += grupo('De outros anos', citacoes.filter((c) => c.ano !== resumo.ano));
    }
    if (termo && !citacoes.length) {
      html += '<option value="" disabled>Nenhuma citação encontrada</option>';
    }
    return html;
  }

  function seletorCitacaoHtml(resumo) {
    const citacoes = Array.isArray(resumo.citacoes) ? resumo.citacoes : [];
    if (!citacoes.length) {
      return '<div class="retro-citacao-campo"><span class="retro-citacao-rotulo">Citação favorita</span>' +
        '<p class="retro-citacao-vazio">Você ainda não anotou citações. Quando anotar, dá para escolher uma para entrar no vídeo.</p></div>';
    }
    const escolhida = citacaoEscolhida(resumo);
    return '<div class="retro-citacao-campo">' +
      '<label class="retro-citacao-rotulo" for="retro-citacao-select">Citação favorita</label>' +
      (citacoes.length > 8
        ? '<input type="search" id="retro-citacao-busca" class="retro-citacao-busca" ' +
          'placeholder="Buscar nas suas citações" aria-label="Buscar nas suas citações">'
        : '') +
      '<select id="retro-citacao-select" class="retro-citacao-select">' +
      opcoesCitacaoHtml(resumo, '') + '</select>' +
      '<p class="retro-citacao-aviso" id="retro-citacao-aviso"' +
      (escolhida && citacaoLonga(escolhida) ? '' : ' hidden') +
      '>Citação longa: a fonte diminui para ela caber inteira no vídeo.</p></div>';
  }

  function videoHtml(resumo) {
    const cenas = montarCenas(resumo);
    return seletorCitacaoHtml(resumo) +
      '<div class="retro-video-wrap">' +
      '<canvas id="retro-video-canvas" class="retro-video-canvas" width="' + VIDEO.largura +
      '" height="' + VIDEO.altura + '" aria-label="Prévia do vídeo da retrospectiva"></canvas></div>' +
      '<div class="retro-video-controles">' +
      '<button type="button" class="retro-video-btn" id="retro-video-anterior" aria-label="Cena anterior"><i class="fas fa-backward-step"></i></button>' +
      '<button type="button" class="retro-video-btn retro-video-btn-play" id="retro-video-play"><i class="fas fa-play"></i> Assistir</button>' +
      '<button type="button" class="retro-video-btn" id="retro-video-proximo" aria-label="Próxima cena"><i class="fas fa-forward-step"></i></button>' +
      '</div>' +
      '<p class="retro-video-cena" id="retro-video-cena"></p>' +
      '<p class="retro-ajuda" id="retro-video-aviso">' + esc(avisoVideo(cenas)) + '</p>' +
      '<button type="button" class="btn btn-outline-secondary w-100 mt-2" id="retro-baixar-cartoes">' +
      '<i class="fas fa-images"></i> Baixar cartões como imagens</button>';
  }

  function desenharPreviaVideo() {
    const canvas = document.getElementById('retro-video-canvas');
    if (!canvas || !resumoAtual) return null;
    const ctx = canvas.getContext('2d');
    const info = desenharQuadro(ctx, resumoAtual, estadoVideo.cenas,
      estadoVideo.tempo, contextoVideoAtual());
    atualizarControlesVideo(info);
    return info;
  }

  function atualizarControlesVideo(info) {
    const play = document.getElementById('retro-video-play');
    if (play) {
      const noFim = estadoVideo.tempo >= duracaoTotal(estadoVideo.cenas) - 0.01;
      play.innerHTML = estadoVideo.tocando
        ? '<i class="fas fa-pause"></i> Pausar'
        : '<i class="fas fa-play"></i> ' + (noFim && estadoVideo.tempo > 0 ? 'Assistir de novo' : 'Assistir');
      play.disabled = estadoVideo.gravando;
    }
    ['retro-video-anterior', 'retro-video-proximo', 'retro-baixar-cartoes',
      'retro-citacao-select', 'retro-citacao-busca',
      'retrospectiva-ano-select', 'retrospectiva-mes-input',
      'retro-nome-input'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = estadoVideo.gravando;
    });
    document.querySelectorAll('#modal-retrospectiva [data-modo]').forEach((b) => {
      b.disabled = estadoVideo.gravando;
    });
    const indicador = document.getElementById('retro-video-cena');
    if (indicador) {
      const atual = info || cenaEm(estadoVideo.cenas, estadoVideo.tempo);
      indicador.textContent = atual
        ? 'Cena ' + (atual.indice + 1) + ' de ' + estadoVideo.cenas.length + ' · ' + atual.cena.titulo
        : '';
    }
  }

  function quadroAnimacao(agora) {
    if (!estadoVideo.tocando) return;
    const total = duracaoTotal(estadoVideo.cenas);
    estadoVideo.tempo = estadoVideo.tempoBase + (agora - estadoVideo.inicioRelogio) / 1000;
    if (estadoVideo.tempo >= total) {
      estadoVideo.tempo = total;
      estadoVideo.tocando = false;
      desenharPreviaVideo();
      if (estadoVideo.gravando) finalizarGravacao();
      return;
    }
    desenharPreviaVideo();
    if (estadoVideo.gravando) {
      const segundo = Math.floor(estadoVideo.tempo);
      if (segundo !== estadoVideo.ultimoSegundoGravacao) {
        estadoVideo.ultimoSegundoGravacao = segundo;
        const botao = document.getElementById(estadoVideo.modoGravacao === 'compartilhar'
          ? 'btn-compartilhar-retrospectiva' : 'btn-baixar-retrospectiva');
        if (botao) {
          const cenaAtual = cenaEm(estadoVideo.cenas, estadoVideo.tempo);
          botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Gerando vídeo… cena ' +
            ((cenaAtual ? cenaAtual.indice : 0) + 1) + ' de ' + estadoVideo.cenas.length +
            ' · ' + Math.floor(estadoVideo.tempo) + 's de ' + Math.round(total) + 's (' +
            Math.round((estadoVideo.tempo / total) * 100) + '%)';
        }
      }
    }
    estadoVideo.raf = requestAnimationFrame(quadroAnimacao);
  }

  function tocarVideo() {
    if (!estadoVideo.cenas.length) return;
    if (estadoVideo.tempo >= duracaoTotal(estadoVideo.cenas) - 0.01) estadoVideo.tempo = 0;
    estadoVideo.tocando = true;
    estadoVideo.tempoBase = estadoVideo.tempo;
    estadoVideo.inicioRelogio = performance.now();
    cancelAnimationFrame(estadoVideo.raf);
    estadoVideo.raf = requestAnimationFrame(quadroAnimacao);
    atualizarControlesVideo();
  }

  function pausarVideo() {
    if (estadoVideo.tocando) {
      estadoVideo.tempo = Math.min(duracaoTotal(estadoVideo.cenas),
        estadoVideo.tempoBase + (performance.now() - estadoVideo.inicioRelogio) / 1000);
    }
    estadoVideo.tocando = false;
    cancelAnimationFrame(estadoVideo.raf);
    desenharPreviaVideo();
  }

  function pararVideo(motivo) {
    estadoVideo.tocando = false;
    cancelAnimationFrame(estadoVideo.raf);
    if (estadoVideo.gravando && estadoVideo.gravador) {
      estadoVideo.cancelarGravacao = true;
      estadoVideo.motivoCancelamento = motivo || '';
      try { estadoVideo.gravador.stop(); } catch (e) { /* já parou */ }
    }
  }

  // Com a tela oculta o navegador congela a animação (rAF) e o vídeo
  // sairia com cenas puladas: melhor cancelar avisando do que
  // entregar arquivo parcial em silêncio.
  function aoOcultarTela() {
    if (document.hidden && estadoVideo.gravando) {
      pararVideo('A geração foi interrompida porque a tela saiu de foco. ' +
        'Deixe o app aberto e visível durante a geração e tente de novo.');
    }
  }

  function irParaCena(delta) {
    if (estadoVideo.gravando || !estadoVideo.cenas.length) return;
    const atual = cenaEm(estadoVideo.cenas, estadoVideo.tempo);
    const destino = Math.max(0, Math.min(estadoVideo.cenas.length - 1,
      (atual ? atual.indice : 0) + delta));
    estadoVideo.tempo = estadoVideo.cenas[destino].inicio + 0.01;
    if (estadoVideo.tocando) {
      estadoVideo.tempoBase = estadoVideo.tempo;
      estadoVideo.inicioRelogio = performance.now();
    }
    desenharPreviaVideo();
  }

  function prepararPreviaVideo(resumo) {
    estadoVideo.cenas = montarCenas(resumo);
    estadoVideo.tempo = 0;
    estadoVideo.tocando = false;
    const play = document.getElementById('retro-video-play');
    if (play) play.addEventListener('click', () => {
      if (estadoVideo.tocando) pausarVideo(); else tocarVideo();
    });
    const anterior = document.getElementById('retro-video-anterior');
    if (anterior) anterior.addEventListener('click', () => irParaCena(-1));
    const proximo = document.getElementById('retro-video-proximo');
    if (proximo) proximo.addEventListener('click', () => irParaCena(1));
    const cartoes = document.getElementById('retro-baixar-cartoes');
    if (cartoes) cartoes.addEventListener('click', baixarCartoesImagens);
    const seletorCitacao = document.getElementById('retro-citacao-select');
    if (seletorCitacao) {
      seletorCitacao.addEventListener('change', () => {
        salvarCitacaoEscolhida(resumo, seletorCitacao.value || null);
        const escolhida = citacaoEscolhida(resumo);
        const aviso = document.getElementById('retro-citacao-aviso');
        if (aviso) aviso.hidden = !(escolhida && citacaoLonga(escolhida));
        estadoVideo.cenas = montarCenas(resumo);
        estadoVideo.tempo = Math.min(estadoVideo.tempo,
          Math.max(0, duracaoTotal(estadoVideo.cenas) - 0.01));
        if (estadoVideo.tocando) {
          estadoVideo.tempoBase = estadoVideo.tempo;
          estadoVideo.inicioRelogio = performance.now();
        }
        const avisoVideoEl = document.getElementById('retro-video-aviso');
        if (avisoVideoEl) avisoVideoEl.textContent = avisoVideo(estadoVideo.cenas);
        desenharPreviaVideo();
        prepararCapasVideo(resumo).then(() => {
          if (modoAtual === 'video') desenharPreviaVideo();
        });
      });
    }
    const buscaCitacao = document.getElementById('retro-citacao-busca');
    if (buscaCitacao && seletorCitacao) {
      buscaCitacao.addEventListener('input', () => {
        seletorCitacao.innerHTML = opcoesCitacaoHtml(resumo, buscaCitacao.value);
      });
    }
    desenharPreviaVideo();
    // Capas e logo carregam em segundo plano; a prévia redesenha com elas.
    prepararCapasVideo(resumo).then(() => {
      if (modoAtual === 'video') desenharPreviaVideo();
    });
    if (!estadoVideo.logo) {
      const logoEl = document.querySelector('[data-app-logo]');
      carregarImagemVideo((logoEl && logoEl.src) || 'img/icons/icon-128x128.png')
        .then((img) => {
          estadoVideo.logo = img;
          if (modoAtual === 'video') desenharPreviaVideo();
        });
    }
  }

  // Capas pelo mesmo proxy do cartaz (CORS): sem proxy, a capa vira bloco
  // com título no desenho — nunca mancha o canvas nem quebra a gravação.
  function urlsCapasVideo(resumo) {
    const urls = new Set();
    (resumo.capas || []).forEach((c) => { if (c && c.capa) urls.add(c.capa); });
    [resumo.livroDoAno, resumo.livroDoMes, resumo.livroMaisTempo,
      resumo.diaRecorde && resumo.diaRecorde.livro, citacaoEscolhida(resumo)]
      .concat(Array.isArray(resumo.livrosAtuais) ? resumo.livrosAtuais : [])
      .forEach((livro) => { if (livro && livro.capa) urls.add(livro.capa); });
    return Array.from(urls);
  }

  function carregarImagemVideo(src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      let resolvido = false;
      const fim = (valor) => { if (!resolvido) { resolvido = true; resolve(valor); } };
      img.onload = () => fim(img);
      img.onerror = () => fim(null);
      setTimeout(() => fim(null), 4000);
      img.src = src;
    });
  }

  async function prepararCapasVideo(resumo) {
    const urls = urlsCapasVideo(resumo).filter((url) => !cacheImagensVideo.has(url));
    let indice = 0;
    async function trabalhador() {
      while (indice < urls.length) {
        const url = urls[indice++];
        let img = null;
        if (url.startsWith('http')) {
          if (!cacheCapasProxy.has(url)) {
            try {
              const resp = await API.enviar({ acao: 'proxyImage', url });
              cacheCapasProxy.set(url, resp && resp.dataUrl ? resp.dataUrl : null);
            } catch (e) {
              cacheCapasProxy.set(url, null);
            }
          }
          const dataUrl = cacheCapasProxy.get(url);
          if (dataUrl) img = await carregarImagemVideo(dataUrl);
        } else {
          img = await carregarImagemVideo(url);
        }
        cacheImagensVideo.set(url, img);
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, urls.length) }, trabalhador));
  }

  function baixarBlobVideo(blob, nomeArquivo) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nomeArquivo;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }


  // ---------- Duração no contêiner do vídeo ----------
  // O MediaRecorder grava MP4 fragmentado (e WebM) sem escrever a
  // duração total nos metadados: mvhd/tkhd/mdhd saem zerados e a
  // galeria do Android/Instagram mostra um valor errado (o Eder viu
  // "3 segundos" num vídeo de ~40s completo). Como sabemos a duração
  // real das cenas, escrevemos esse valor nos metadados antes de
  // entregar o arquivo. Funções puras sobre ArrayBuffer, testáveis
  // fora do navegador; qualquer formato inesperado devolve o buffer
  // original, sem quebrar a entrega.
  function corrigirDuracaoMp4(buffer, segundos) {
    try {
      const dados = new DataView(buffer);
      const total = dados.byteLength;
      const tipoEm = (pos) => String.fromCharCode(
        dados.getUint8(pos), dados.getUint8(pos + 1),
        dados.getUint8(pos + 2), dados.getUint8(pos + 3));
      // Primeira passada: escala de tempo do filme (mvhd), que o tkhd usa.
      let escalaFilme = 1000;
      const acharEscala = (inicio, fim) => {
        let pos = inicio;
        while (pos + 8 <= fim) {
          let tamanho = dados.getUint32(pos);
          const tipo = tipoEm(pos + 4);
          let cabecalho = 8;
          if (tamanho === 1) { tamanho = Number(dados.getBigUint64(pos + 8)); cabecalho = 16; }
          if (tamanho === 0) tamanho = fim - pos;
          if (tamanho < cabecalho || pos + tamanho > fim) return;
          if (tipo === 'mvhd') {
            const versao = dados.getUint8(pos + cabecalho);
            escalaFilme = dados.getUint32(pos + cabecalho + (versao === 1 ? 20 : 12)) || 1000;
            return;
          }
          if (tipo === 'moov') acharEscala(pos + cabecalho, pos + tamanho);
          pos += tamanho;
        }
      };
      acharEscala(0, total);
      const escreverDuracao = (pos, cabecalho, escala, desloc32, desloc64) => {
        const versao = dados.getUint8(pos + cabecalho);
        const valor = Math.round(escala * segundos);
        if (versao === 1) {
          if (dados.setBigUint64) dados.setBigUint64(pos + cabecalho + desloc64, BigInt(valor));
          else {
            dados.setUint32(pos + cabecalho + desloc64, Math.floor(valor / 4294967296));
            dados.setUint32(pos + cabecalho + desloc64 + 4, valor >>> 0);
          }
        } else {
          dados.setUint32(pos + cabecalho + desloc32, valor >>> 0);
        }
      };
      const recipientes = ['moov', 'trak', 'mdia', 'mvex', 'edts'];
      const percorrer = (inicio, fim) => {
        let pos = inicio;
        while (pos + 8 <= fim) {
          let tamanho = dados.getUint32(pos);
          const tipo = tipoEm(pos + 4);
          let cabecalho = 8;
          if (tamanho === 1) { tamanho = Number(dados.getBigUint64(pos + 8)); cabecalho = 16; }
          if (tamanho === 0) tamanho = fim - pos;
          if (tamanho < cabecalho || pos + tamanho > fim) return;
          if (tipo === 'mvhd') {
            escreverDuracao(pos, cabecalho, escalaFilme, 16, 24);
          } else if (tipo === 'tkhd') {
            escreverDuracao(pos, cabecalho, escalaFilme, 20, 28);
          } else if (tipo === 'mdhd') {
            const versao = dados.getUint8(pos + cabecalho);
            const escala = dados.getUint32(pos + cabecalho + (versao === 1 ? 20 : 12)) || escalaFilme;
            escreverDuracao(pos, cabecalho, escala, 16, 24);
          } else if (tipo === 'mehd') {
            escreverDuracao(pos, cabecalho, escalaFilme, 4, 4);
          } else if (recipientes.includes(tipo)) {
            percorrer(pos + cabecalho, pos + tamanho);
          }
          pos += tamanho;
        }
      };
      percorrer(0, total);
      return buffer;
    } catch (e) {
      return buffer;
    }
  }

  // WebM (EBML): escreve a duração no elemento Duration do Info do
  // Segment, quando ele existe (o Chrome o grava zerado/ausente e os
  // players mostram duração errada ou infinita). Sem o elemento,
  // devolve o buffer original.
  function corrigirDuracaoWebm(buffer, segundos) {
    try {
      const bytes = new Uint8Array(buffer);
      const dados = new DataView(buffer);
      const lerVint = (pos, manterMarcador) => {
        if (pos >= bytes.length) return null;
        const primeiro = bytes[pos];
        let mascara = 0x80, comprimento = 1;
        while (comprimento <= 8 && !(primeiro & mascara)) { mascara >>= 1; comprimento++; }
        if (comprimento > 8 || pos + comprimento > bytes.length) return null;
        let valor = manterMarcador ? primeiro : (primeiro & (mascara - 1));
        for (let i = 1; i < comprimento; i++) valor = valor * 256 + bytes[pos + i];
        return { valor, comprimento };
      };
      const lerElemento = (pos) => {
        const id = lerVint(pos, true);
        if (!id) return null;
        const tamanho = lerVint(pos + id.comprimento, false);
        if (!tamanho) return null;
        const inicioDados = pos + id.comprimento + tamanho.comprimento;
        const desconhecido = tamanho.valor === Math.pow(2, 7 * tamanho.comprimento) - 1;
        return { id: id.valor, inicioDados, tamanho: desconhecido ? -1 : tamanho.valor };
      };
      // Segment (0x18538067) pode vir depois do cabeçalho EBML.
      let pos = 0, segment = null;
      while (pos < bytes.length) {
        const el = lerElemento(pos);
        if (!el) return buffer;
        if (el.id === 0x18538067) { segment = el; break; }
        if (el.tamanho < 0) return buffer;
        pos = el.inicioDados + el.tamanho;
      }
      if (!segment) return buffer;
      const fimSegment = segment.tamanho < 0 ? bytes.length
        : Math.min(bytes.length, segment.inicioDados + segment.tamanho);
      pos = segment.inicioDados;
      while (pos < fimSegment) {
        const el = lerElemento(pos);
        if (!el) return buffer;
        const fimEl = el.tamanho < 0 ? fimSegment
          : Math.min(fimSegment, el.inicioDados + el.tamanho);
        if (el.id === 0x1549A966) { // Info
          let escala = 1000000; // TimecodeScale padrão (ns)
          let duracaoEl = null;
          let p = el.inicioDados;
          while (p < fimEl) {
            const filho = lerElemento(p);
            if (!filho || filho.tamanho < 0) break;
            if (filho.id === 0x2AD7B1) { // TimecodeScale
              escala = 0;
              for (let i = 0; i < filho.tamanho; i++) {
                escala = escala * 256 + bytes[filho.inicioDados + i];
              }
              if (!escala) escala = 1000000;
            } else if (filho.id === 0x4489) { // Duration
              duracaoEl = filho;
            }
            p = filho.inicioDados + filho.tamanho;
          }
          if (duracaoEl && (duracaoEl.tamanho === 4 || duracaoEl.tamanho === 8)) {
            const valor = segundos * 1e9 / escala;
            if (duracaoEl.tamanho === 4) dados.setFloat32(duracaoEl.inicioDados, valor);
            else dados.setFloat64(duracaoEl.inicioDados, valor);
          }
          return buffer;
        }
        if (el.tamanho < 0) return buffer;
        pos = fimEl;
      }
      return buffer;
    } catch (e) {
      return buffer;
    }
  }

  async function corrigirDuracaoVideo(blob, formato, segundos) {
    try {
      if (!blob || !formato || !(segundos > 0) || !blob.arrayBuffer) return blob;
      const buffer = await blob.arrayBuffer();
      const corrigido = formato.extensao === 'mp4'
        ? corrigirDuracaoMp4(buffer, segundos)
        : corrigirDuracaoWebm(buffer, segundos);
      return new Blob([corrigido], { type: blob.type });
    } catch (e) {
      return blob;
    }
  }

  async function gerarVideo(modo) {
    if (!resumoAtual || estadoVideo.gravando) return;
    const canvas = document.getElementById('retro-video-canvas');
    const formato = formatoVideoAtual();
    if (!canvas || !formato || !canvas.captureStream) {
      Util.toast('Este navegador não grava vídeo aqui. Baixe os cartões como imagens.', 'warning');
      return;
    }
    estadoVideo.gravando = true;
    estadoVideo.cancelarGravacao = false;
    estadoVideo.motivoCancelamento = '';
    estadoVideo.modoGravacao = modo;
    estadoVideo.totalGravacao = duracaoTotal(estadoVideo.cenas);
    document.addEventListener('visibilitychange', aoOcultarTela);
    estadoVideo.ultimoSegundoGravacao = -1;
    definirBotoesAtivos(true);
    atualizarControlesVideo();
    const botao = document.getElementById(modo === 'compartilhar'
      ? 'btn-compartilhar-retrospectiva' : 'btn-baixar-retrospectiva');
    if (botao) botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Preparando capas…';
    try {
      await prepararCapasVideo(resumoAtual);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const stream = canvas.captureStream(30);
      const gravador = new MediaRecorder(stream, {
        mimeType: formato.mime, videoBitsPerSecond: 6000000
      });
      estadoVideo.gravador = gravador;
      estadoVideo.formatoGravacao = formato;
      const pedacos = [];
      gravador.ondataavailable = (evento) => {
        if (evento.data && evento.data.size) pedacos.push(evento.data);
      };
      gravador.onstop = async () => {
        const cancelado = estadoVideo.cancelarGravacao;
        const motivo = estadoVideo.motivoCancelamento;
        const segundosGravados = estadoVideo.inicioGravacao
          ? (performance.now() - estadoVideo.inicioGravacao) / 1000 : 0;
        document.removeEventListener('visibilitychange', aoOcultarTela);
        estadoVideo.gravando = false;
        estadoVideo.gravador = null;
        definirBotoesAtivos(!!resumoAtual);
        atualizarControlesVideo();
        desenharPreviaVideo();
        if (cancelado) {
          Util.toast(motivo || 'Geração do vídeo cancelada.', 'warning');
          return;
        }
        // Nunca entregar arquivo parcial em silêncio: se a gravação
        // durou bem menos que as cenas, algo interrompeu no meio.
        if (segundosGravados < estadoVideo.totalGravacao - 1.5) {
          Util.toast('A geração foi interrompida no meio e o vídeo sairia incompleto. ' +
            'Deixe esta tela aberta e tente de novo.', 'warning');
          return;
        }
        const tipo = formato.mime.split(';')[0];
        const blobBruto = new Blob(pedacos, { type: tipo });
        const blob = await corrigirDuracaoVideo(blobBruto, formato, estadoVideo.totalGravacao);
        if (!blob.size) {
          Util.toast('Erro ao gerar o vídeo. Tente os cartões como imagens.', 'danger');
          return;
        }
        const sufixoPeriodo = ehMes(resumoAtual)
          ? resumoAtual.ano + '-' + String(resumoAtual.mes).padStart(2, '0')
          : String(resumoAtual.ano);
        const nomeArquivo = 'retrospectiva-leitura-' + sufixoPeriodo + '.' + formato.extensao;
        const arquivo = new File([blob], nomeArquivo, { type: tipo });
        if (modo === 'compartilhar' && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
          try {
            await navigator.share({ files: [arquivo], title: 'Retrospectiva de leitura · ' + rotuloPeriodo(resumoAtual) });
            return;
          } catch (e) {
            if (e && e.name === 'AbortError') return;
          }
        }
        baixarBlobVideo(blob, nomeArquivo);
        Util.toast(modo === 'compartilhar'
          ? 'Compartilhamento não disponível aqui — vídeo baixado.'
          : 'Vídeo baixado!', 'success');
      };
      gravador.onerror = () => {
        document.removeEventListener('visibilitychange', aoOcultarTela);
        estadoVideo.gravando = false;
        estadoVideo.gravador = null;
        definirBotoesAtivos(!!resumoAtual);
        atualizarControlesVideo();
        Util.toast('Erro ao gravar o vídeo. Tente os cartões como imagens.', 'danger');
      };
      estadoVideo.tempo = 0;
      desenharPreviaVideo();
      estadoVideo.inicioGravacao = performance.now();
      gravador.start(250);
      tocarVideo();
    } catch (e) {
      console.error(e);
      document.removeEventListener('visibilitychange', aoOcultarTela);
      estadoVideo.gravando = false;
      estadoVideo.gravador = null;
      definirBotoesAtivos(!!resumoAtual);
      atualizarControlesVideo();
      Util.toast('Erro ao gerar o vídeo. Tente os cartões como imagens.', 'danger');
    }
  }

  function finalizarGravacao() {
    if (estadoVideo.gravador && estadoVideo.gravador.state !== 'inactive') {
      try { estadoVideo.gravador.stop(); } catch (e) { /* já parou */ }
    }
  }

  // Alternativa sem vídeo: cada cena vira um PNG 1080×1920 numerado,
  // para postar em sequência nos stories.
  async function baixarCartoesImagens() {
    if (!resumoAtual || estadoVideo.gravando) return;
    const botao = document.getElementById('retro-baixar-cartoes');
    const textoOriginal = botao ? botao.innerHTML : '';
    if (botao) {
      botao.disabled = true;
      botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Gerando cartões…';
    }
    try {
      await prepararCapasVideo(resumoAtual);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const cenas = montarCenas(resumoAtual);
      const contexto = contextoVideoAtual();
      for (let i = 0; i < cenas.length; i++) {
        const canvas = document.createElement('canvas');
        canvas.width = VIDEO.largura;
        canvas.height = VIDEO.altura;
        const ctx = canvas.getContext('2d');
        // Instante final da cena, antes do fade de saída: tudo revelado.
        desenharQuadro(ctx, resumoAtual, cenas,
          cenas[i].inicio + cenas[i].duracao - 0.45, contexto);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Não foi possível gerar o cartão.');
        baixarBlobVideo(blob, 'retrospectiva-' + (ehMes(resumoAtual)
          ? resumoAtual.ano + '-' + String(resumoAtual.mes).padStart(2, '0')
          : resumoAtual.ano) + '-cartao-' +
          String(i + 1).padStart(2, '0') + '-de-' + String(cenas.length).padStart(2, '0') + '.png');
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      Util.toast('Cartões baixados! Poste na ordem dos números.', 'success');
    } catch (e) {
      console.error(e);
      Util.toast('Erro ao gerar os cartões.', 'danger');
    } finally {
      if (botao) {
        botao.disabled = false;
        botao.innerHTML = textoOriginal;
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { init, _formatos: FORMATOS, _planejarLayout: planejarLayout, _cartaoHtml: cartaoHtml, _ajustarParaCaber: ajustarParaCaber,
    _video: { VIDEO, FATOR_RITMO_VIDEO, DURACAO_TOTAL_VIDEO_STORY, ajustarDuracaoTotalStory, duracaoCena, montarCenas, montarCenasMes, duracaoTotal, cenaEm, escolherMimeVideo, desenharQuadro, comparacoesTexto,
      comparacaoMesLinhas, rotuloPeriodo, mesAnteriorPadrao, parseMesInput,
      duracaoCitacao, citacaoLonga, planejarCitacao, quebrarTextoCompleto, nomesDoTopo, juntarNomes, detalheTopo,
      dadosLocais, temLocais, posicoesPinosMapa, projetarES, projetarMapa, classificarMapaLocais, agruparPinosMapa, dentroContornos, MAPAS_LOCAIS, CONTORNO_ES,
      corrigirDuracaoMp4, corrigirDuracaoWebm, corrigirDuracaoVideo } };
})();
