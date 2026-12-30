const Leitura = (() => {
  const form = document.getElementById('session-form');
  const livroInput = document.getElementById('livro-select-input');
  const livroDatalist = document.getElementById('livros-datalist');
  const livroInfo = document.getElementById('livro-info');
  const refreshBtn = document.getElementById('refresh-books-btn');
  const dataInput = document.getElementById('data-sessao');
  const horaInicio = document.getElementById('hora-inicio');
  const horaFim = document.getElementById('hora-fim');
  const pagInicial = document.getElementById('pagina-inicial');
  const pagFinal = document.getElementById('pagina-final');
  const tempoCalculadoDiv = document.getElementById('tempo-calculado');
  const tempoMinSpan = document.getElementById('tempo-minutos');
  const pagLidasDiv = document.getElementById('paginas-calculadas');
  const pagLidasSpan = document.getElementById('paginas-lidas');
  const historicoContainer = document.getElementById('historico-sessoes');

  const display = document.getElementById('cronometro-display');
  const btnIniciar = document.getElementById('btn-iniciar');
  const btnPausar = document.getElementById('btn-pausar');
  const btnRetomar = document.getElementById('btn-retomar');
  const btnFinalizar = document.getElementById('btn-finalizar');
  const tempoAtivoInput = document.getElementById('tempo-ativo-minutos');

  // Busca de palavra durante a leitura
  const modalBuscarPalavraEl = document.getElementById('modal-buscar-palavra');
  const inputPalavraBusca = document.getElementById('palavra-buscar-input');
  const btnVozPalavra = document.getElementById('btn-voz-palavra');
  const btnConfirmarBuscaPalavra = document.getElementById('btn-confirmar-busca-palavra');
  const resultadoBuscaPalavra = document.getElementById('resultado-busca-palavra');

  let livrosCache = [];
  let promessaLivros = null; // carregamento de livros em andamento (o histórico espera por ele)
  let modoAtual = 'paginas'; // 'paginas' (Físico/PDF) ou 'percentual' (Kindle/Audiobook)
  let sessoesCache = [];
  let editandoSessaoID = null;
  let livroMap = {};
  // Novas variáveis do cronômetro
  let cronometroAtivo = false;
  let inicioCronometro = null; // timestamp (ms) de quando iniciou/retomou
  let tempoAcumulado = 0;      // ms acumulados antes da última pausa
  let animFrameId = null;
  // Tela bloqueada (js/cronometro-bloqueio.js): identidade da sessão do
  // cronômetro, último sinal de vida persistido e se já foi finalizado.
  let sessaoCronometroId = null;
  let ultimoSinalVida = null;
  let cronometroFinalizado = false;
  // Depois de um congelamento por sinal antigo, editar as horas manualmente
  // passa a valer como ajuste do tempo (limpa o tempo ativo do cronômetro).
  let ajusteManualDeTempo = false;
  let recognition = null;
  let targetInput = null;
  let estavaRodandoAntesBusca = false; // pra saber se retoma o cronômetro ao fechar a busca de palavra

  // Container e template para múltiplas anotações
  let containerAnotacoes = null;
  let templateAnotacao = null;

  function initSpeech() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn('Speech Recognition não suportado neste navegador.');
      return;
    }
    recognition = new SpeechRecognition();
    recognition.lang = 'pt-BR';
    recognition.interimResults = false;

    recognition.addEventListener('result', (e) => {
      const transcript = e.results[0][0].transcript;
      if (targetInput) {
        targetInput.value += (targetInput.value ? ' ' : '') + transcript;
      }
    });

    recognition.addEventListener('end', () => {
      const btn = document.querySelector('.btn-recording');
      if (btn) {
        btn.classList.remove('btn-recording', 'btn-danger');
        btn.innerHTML = '<i class="fas fa-microphone"></i>';
      }
      targetInput = null;
    });

    recognition.addEventListener('error', () => {
      const btn = document.querySelector('.btn-recording');
      if (btn) {
        btn.classList.remove('btn-recording', 'btn-danger');
        btn.innerHTML = '<i class="fas fa-microphone"></i>';
      }
      targetInput = null;
    });
  }

  function formatarHora(input) {
    let valor = input.value.replace(/\D/g, '');
    if (valor.length > 4) valor = valor.slice(0, 4);
    if (valor.length > 2) valor = valor.slice(0, 2) + ':' + valor.slice(2);
    input.value = valor;
  }

  function sanitizarHora(valor) {
    if (!valor) return '';
    const match = valor.match(/(\d{2}):(\d{2})/);
    return match ? match[1] + ':' + match[2] : '';
  }

  // --- Ritmo médio de leitura do livro (atalho p/ quando não deu pra usar o cronômetro) ---
  // Cria o botão discreto logo abaixo dos campos Hora início/Hora fim.
  function criarBotaoTempoMedio() {
    const linhaHoras = horaFim.closest('.row');
    if (!linhaHoras || document.getElementById('btn-media-tempo')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'text-end mt-1';
    wrapper.innerHTML = '<button type="button" id="btn-media-tempo" class="btn btn-link btn-sm btn-media-tempo" ' +
      'title="Preenche a hora fim com o horário atual e a hora início estimada pelo ritmo médio (páginas/hora) deste livro. Informe as páginas antes.">' +
      '<i class="fas fa-hourglass-half"></i> usar tempo médio</button>';
    linhaHoras.insertAdjacentElement('afterend', wrapper);
    document.getElementById('btn-media-tempo').addEventListener('click', preencherComTempoMedio);
  }

  // Busca TODAS as sessões do livro (o cache da tela só tem as 20 mais recentes,
  // o que distorceria a média). Se estiver offline, usa o que houver em cache local.
  async function obterSessoesDoLivro(livroID) {
    let todas = [];
    try {
      const resp = await API.enviar({ acao: 'listAllSessions' });
      if (Array.isArray(resp)) todas = resp;
    } catch (e) {
      console.warn('Falha ao buscar sessões, usando cache local:', e);
      try { todas = await DB.obterSessoes(); } catch (_) { todas = []; }
      if (!todas || !todas.length) todas = sessoesCache;
    }
    return (todas || []).filter(s => s.LivroID === livroID);
  }

  // Páginas lidas num intervalo — mesma regra de calcularPaginas(): quando não
  // começa na página 0, a página inicial também conta como lida.
  function contarPaginas(pi, pf) {
    if (!(pf > pi)) return 0;
    let lidas = pf - pi;
    if (pi > 0) lidas += 1;
    return lidas;
  }

  // ===== Formato do livro: páginas x porcentagem =====
  // Físico e PDF registram por página. Kindle e Audiobook registram por
  // porcentagem (é o que esses apps mostram). No banco continua tudo em
  // páginas: o % digitado vira uma "página equivalente" usando o total de
  // páginas do livro, então metas, estatísticas e progresso seguem iguais.
  // Para mudar o modo de um formato, é só mexer nesta lista.
  const FORMATOS_PERCENTUAIS = ['kindle', 'audiobook'];
  const TEXTOS_REGISTRO = {
    paginas:    { titulo: 'Páginas',       inicial: 'Página inicial *', final: 'Página final *', lidas: 'Páginas lidas:' },
    percentual: { titulo: 'Progresso (%)', inicial: 'Início (%) *',     final: 'Fim (%) *',      lidas: 'Lido:' }
  };

  function obterLivroSelecionado() {
    const id = livroMap[livroInput.value.trim()];
    return id ? (livrosCache.find(l => l.ID === id) || null) : null;
  }

  function emModoPercentual(livro) {
    if (!livro) return false;
    return FORMATOS_PERCENTUAIS.includes(String(livro.Formato || '').trim().toLowerCase());
  }

  function totalPaginasDoLivro(livro) {
    const n = Number(livro && livro.NúmeroPáginas);
    return n > 0 ? n : 0;
  }

  // Sem total de páginas não dá pra converter direito: cai em 1% = 1 página.
  function percentualParaPagina(pct, total) {
    const p = Math.min(100, Math.max(0, Number(pct) || 0));
    return total > 0 ? Math.round(p * total / 100) : Math.round(p);
  }

  function paginaParaPercentual(pag, total) {
    const n = Number(pag) || 0;
    const p = total > 0 ? Math.round(n * 100 / total) : Math.round(n);
    return Math.min(100, Math.max(0, p));
  }

  // O Kindle não tem 0%: o primeiro número que aparece já é 1%. Então um início
  // de 1% (ou menos) vale como "começo do livro" = página 0, senão as páginas
  // do começo nunca entrariam na conta do progresso.
  function inicioPercentualEfetivo(pct) {
    const n = Number(pct) || 0;
    return n <= 1 ? 0 : n;
  }

  // Valores dos campos já em páginas (converte o % quando o livro é Kindle/Audiobook).
  function paginasEquivalentesDoForm() {
    const pi = parseInt(pagInicial.value, 10);
    const pf = parseInt(pagFinal.value, 10);
    if (modoAtual !== 'percentual') return { pi, pf };
    const total = totalPaginasDoLivro(obterLivroSelecionado());
    return { pi: percentualParaPagina(inicioPercentualEfetivo(pi), total), pf: percentualParaPagina(pf, total) };
  }

  // Ajusta rótulos e limites dos campos conforme o formato do livro escolhido.
  function aplicarModoRegistro(opcoes = {}) {
    const livro = obterLivroSelecionado();
    const novoModo = emModoPercentual(livro) ? 'percentual' : 'paginas';

    // Trocou de modo com valores já digitados: limpa, pra não reinterpretar
    // "30" (página) como "30%" (ou o contrário).
    if (novoModo !== modoAtual && (pagInicial.value !== '' || pagFinal.value !== '')) {
      pagInicial.value = '';
      pagFinal.value = '';
      pagLidasDiv.classList.add('d-none');
    }
    modoAtual = novoModo;

    const t = TEXTOS_REGISTRO[novoModo];
    const labelInicial = document.querySelector('label[for="pagina-inicial"]');
    const labelFinal = document.querySelector('label[for="pagina-final"]');
    const tituloCard = pagInicial.closest('.card')?.querySelector('.card-header');
    const rotuloLidas = Array.from(pagLidasDiv.childNodes)
      .find(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== '');
    if (labelInicial) labelInicial.textContent = t.inicial;
    if (labelFinal) labelFinal.textContent = t.final;
    if (tituloCard) tituloCard.textContent = t.titulo;
    if (rotuloLidas) rotuloLidas.textContent = ' ' + t.lidas + ' ';

    if (novoModo === 'percentual') {
      pagInicial.max = 100;
      pagFinal.max = 100;
      pagInicial.placeholder = 'Ex.: 25';
      pagFinal.placeholder = 'Ex.: 40';
      if (opcoes.avisar && totalPaginasDoLivro(livro) === 0) {
        Util.toast('Este livro está sem o total de páginas: o % será salvo como páginas equivalentes (1% = 1 página). Preencha o total no cadastro do livro para ficar preciso.', 'warning');
      }
    } else {
      pagInicial.removeAttribute('max');
      pagFinal.removeAttribute('max');
      pagInicial.removeAttribute('placeholder');
      pagFinal.removeAttribute('placeholder');
    }

    // Progresso fiel conforme o formato: capítulo sempre; percentual só
    // quando o registro principal é por página (Kindle/Audiobook já
    // registram % nos campos principais, que viram o percentual fiel);
    // minuto do áudio só no Audiobook.
    const ehAudiobook = String((livro && livro.Formato) || '').trim().toLowerCase() === 'audiobook';
    document.querySelectorAll('.campo-audio-fiel').forEach(el => el.classList.toggle('d-none', !ehAudiobook));
    document.querySelectorAll('.campo-percentual-fiel').forEach(el => el.classList.toggle('d-none', novoModo === 'percentual'));
    const dica = document.getElementById('progresso-fiel-dica');
    if (dica) {
      dica.textContent = ehAudiobook
        ? 'Informe o capítulo e o minuto do áudio onde parou; o percentual vem dos campos acima.'
        : (novoModo === 'percentual'
          ? 'Informe o capítulo onde parou; o percentual vem dos campos acima.'
          : 'Capítulo e percentual onde você está de verdade no livro (opcional).');
    }
  }
  function lerProgressoFielSessao() {
    const v = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
    const fiel = {
      capituloInicial: v('capitulo-inicial'), capituloFinal: v('capitulo-final'),
      percentualInicial: v('percentual-inicial'), percentualFinal: v('percentual-final'),
      audioMinutoInicial: v('audio-minuto-inicial'), audioMinutoFinal: v('audio-minuto-final')
    };
    // Kindle/Audiobook: o % dos campos principais é o percentual fiel.
    if (modoAtual === 'percentual') {
      if (fiel.percentualInicial === '' && pagInicial.value !== '') fiel.percentualInicial = pagInicial.value;
      if (fiel.percentualFinal === '' && pagFinal.value !== '') fiel.percentualFinal = pagFinal.value;
    }
    return fiel;
  }
  function preencherProgressoFielSessao(valores) {
    const set = (id, valor) => { const el = document.getElementById(id); if (el) el.value = valor ?? ''; };
    valores = valores || {};
    set('capitulo-inicial', valores.capituloInicial);
    set('capitulo-final', valores.capituloFinal);
    set('percentual-inicial', valores.percentualInicial);
    set('percentual-final', valores.percentualFinal);
    set('audio-minuto-inicial', valores.audioMinutoInicial);
    set('audio-minuto-final', valores.audioMinutoFinal);
  }

  // Preenche hora fim/início estimando quanto tempo as páginas desta sessão
  // levariam, com base no ritmo médio (páginas por hora) do livro até agora.
  async function preencherComTempoMedio() {
    const livroID = livroMap[livroInput.value.trim()];
    if (!livroID) {
      Util.toast('Selecione um livro primeiro.', 'warning');
      return;
    }
    if (pagInicial.value === '' || pagFinal.value === '') {
      Util.toast('Informe o início e o fim da leitura antes de usar o tempo médio.', 'warning');
      return;
    }
    const equivalentes = paginasEquivalentesDoForm();
    const paginasSessao = contarPaginas(equivalentes.pi, equivalentes.pf);
    if (paginasSessao <= 0) {
      Util.toast(modoAtual === 'percentual' ? 'O fim precisa ser maior que o início.' : 'A página final precisa ser maior que a inicial.', 'warning');
      return;
    }
    if (horaInicio.disabled) {
      Util.toast('Finalize o cronômetro antes de usar o tempo médio.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-media-tempo');
    if (btn) btn.disabled = true;
    try {
      const sessoes = await obterSessoesDoLivro(livroID);

      // Ritmo médio ponderado: total de páginas ÷ total de tempo das sessões
      // do livro (sessões longas pesam mais que as curtas). A sessão que está
      // sendo editada não entra ("até então").
      let totalPaginas = 0;
      let totalMinutos = 0;
      let qtdSessoes = 0;
      sessoes
        .filter(sess => !editandoSessaoID || sess.ID !== editandoSessaoID)
        .forEach(sess => {
          const tempo = Number(sess.Tempo);
          let paginas = Number(sess.PáginasLidas);
          if (!(paginas > 0)) {
            paginas = contarPaginas(Number(sess.PáginaInicial) || 0, Number(sess.PáginaFinal) || 0);
          }
          if (tempo > 0 && paginas > 0) {
            totalMinutos += tempo;
            totalPaginas += paginas;
            qtdSessoes++;
          }
        });

      if (!qtdSessoes) {
        Util.toast('Este livro ainda não tem sessões com páginas e tempo registrados para calcular o ritmo.', 'info');
        return;
      }

      const paginasPorHora = totalPaginas / (totalMinutos / 60);
      const minutos = Math.max(1, Math.round(paginasSessao * totalMinutos / totalPaginas));
      const fim = new Date();
      const inicio = new Date(fim.getTime() - minutos * 60000); // já trata virada de meia-noite

      horaFim.value = fim.toTimeString().slice(0, 5);
      horaInicio.value = inicio.toTimeString().slice(0, 5);
      // Sem tempo de cronômetro: a duração passa a vir da diferença entre as horas
      if (tempoAtivoInput) tempoAtivoInput.value = '';
      calcularTempo();

      Util.toast(`Ritmo médio de ${Math.round(paginasPorHora)} pág/h: ${paginasSessao} págs ≈ ${minutos} min.`, 'success');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function init() {
    if (!form) return;

    initSpeech();
    const hoje = new Date();
    const dia = String(hoje.getDate()).padStart(2, '0');
    const mes = String(hoje.getMonth() + 1).padStart(2, '0');
    const ano = hoje.getFullYear();
    dataInput.value = `${ano}-${mes}-${dia}`;

    horaInicio.addEventListener('input', () => formatarHora(horaInicio));
    horaFim.addEventListener('input', () => formatarHora(horaFim));

    horaInicio.addEventListener('blur', () => {
      if (horaInicio.value && !horaInicio.value.includes(':')) {
        horaInicio.value = horaInicio.value.padEnd(2, '0') + ':00';
        if (horaInicio.value.length > 5) horaInicio.value = horaInicio.value.slice(0, 5);
      }
      calcularTempo();
    });

    horaFim.addEventListener('blur', () => {
      if (horaFim.value && !horaFim.value.includes(':')) {
        horaFim.value = horaFim.value.padEnd(2, '0') + ':00';
        if (horaFim.value.length > 5) horaFim.value = horaFim.value.slice(0, 5);
      }
      calcularTempo();
    });

    criarBotaoTempoMedio();

    livroInput.addEventListener('change', () => {
      aplicarModoRegistro({ avisar: true });
      atualizarUltimaPagina();
      const texto = livroInput.value.trim();
      const id = livroMap[texto];
      if (id) {
        const livro = livrosCache.find(l => l.ID === id);
        if (livro) {
          livroInfo.innerHTML = `
            <strong>${livro.Título}</strong> | ${livro.Autor}<br>
            Páginas totais: ${livro.NúmeroPáginas || '?'} | Status: ${livro.Status} | Lidas: ${livro.PáginasLidasAcumuladas || 0}
          `;
          atualizarMediaSession(livro); // Atualiza os metadados para a tela de bloqueio
        }
      } else {
        livroInfo.innerHTML = '';
      }
    });

    [pagInicial, pagFinal].forEach(el => el.addEventListener('input', calcularPaginas));
    refreshBtn.addEventListener('click', async () => {
      await carregarLivros();
      selecionarLivroPadrao();
    });
    form.addEventListener('submit', salvarSessao);
    document.getElementById('clear-session-btn')?.addEventListener('click', limparFormulario);

    btnIniciar.addEventListener('click', () => iniciarCronometro({ pedirPermissao: true }));
    btnPausar.addEventListener('click', () => pausarCronometro());
    btnRetomar.addEventListener('click', () => retomarCronometro({ pedirPermissao: true }));
    btnFinalizar.addEventListener('click', () => finalizarCronometro());

    // Ajuste manual depois de congelamento por sinal antigo (ver
    // restaurarRascunhoSeExistir): editar hora início/fim limpa o tempo
    // ativo herdado do cronômetro e a duração passa a vir das horas.
    [horaInicio, horaFim].forEach(campo => {
      if (campo.dataset.ajusteTempoLigado) return;
      campo.dataset.ajusteTempoLigado = 'true';
      campo.addEventListener('change', () => {
        if (!ajusteManualDeTempo || cronometroAtivo) return;
        if (tempoAtivoInput) tempoAtivoInput.value = '';
        calcularTempo();
      });
    });

    // --- Busca de palavra durante a leitura ---
    async function buscarPalavraDicionario() {
      const palavra = inputPalavraBusca.value.trim();
      if (!palavra) return;
      resultadoBuscaPalavra.innerHTML = '<span class="text-muted">Buscando...</span>';
      try {
        const resp = await API.enviar({ acao: 'buscarPalavra', palavra: palavra });
        if (!resp || !resp.encontrada || !resp.definicoes || !resp.definicoes.length) {
          resultadoBuscaPalavra.innerHTML = '<span class="text-muted">Não encontrei essa palavra.</span>';
          return;
        }
        resultadoBuscaPalavra.innerHTML = resp.definicoes.map(function(d) {
          return '<div class="mb-1">' + (d.classe ? '<em>' + d.classe + '</em> ' : '') + d.definicao + '</div>';
        }).join('');
      } catch (e) {
        resultadoBuscaPalavra.innerHTML = '<span class="text-danger">Erro ao buscar a palavra.</span>';
      }
    }

    if (btnConfirmarBuscaPalavra) btnConfirmarBuscaPalavra.addEventListener('click', buscarPalavraDicionario);
    if (inputPalavraBusca) {
      inputPalavraBusca.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); buscarPalavraDicionario(); }
      });
    }

    if (btnVozPalavra) {
      btnVozPalavra.addEventListener('click', () => {
        if (!recognition) {
          Util.toast('Reconhecimento de voz não suportado neste navegador.', 'warning');
          return;
        }
        if (targetInput === inputPalavraBusca) {
          recognition.stop();
          return;
        }
        if (targetInput) recognition.stop();
        targetInput = inputPalavraBusca;
        btnVozPalavra.classList.add('btn-recording', 'btn-danger');
        btnVozPalavra.innerHTML = '<i class="fas fa-stop"></i>';
        recognition.start();
      });
    }

    // Pausa automaticamente o cronômetro (se estiver ativo) enquanto o
    // modal de busca está aberto, e retoma sozinho ao fechar — a busca da
    // palavra não deveria contar como tempo de leitura.
    if (modalBuscarPalavraEl) {
      modalBuscarPalavraEl.addEventListener('show.bs.modal', () => {
        estavaRodandoAntesBusca = cronometroAtivo;
        if (cronometroAtivo) pausarCronometro();
        inputPalavraBusca.value = '';
        resultadoBuscaPalavra.innerHTML = '';
      });
      modalBuscarPalavraEl.addEventListener('hidden.bs.modal', () => {
        if (targetInput === inputPalavraBusca) recognition.stop();
        if (estavaRodandoAntesBusca) {
          retomarCronometro();
          estavaRodandoAntesBusca = false;
        }
      });
    }

    // Configura múltiplas anotações
    containerAnotacoes = document.getElementById('anotacoes-sessao-container');
    templateAnotacao = document.getElementById('template-anotacao-item');
    // Sempre começa com um único módulo de anotação: limpa qualquer item
    // residual de uma inicialização anterior antes de adicionar o inicial.
    if (containerAnotacoes) containerAnotacoes.innerHTML = '';
    adicionarItemAnotacao();
    const btnAdicionarAnotacao = document.getElementById('btn-adicionar-anotacao');
    // Evita religar o listener em cada init() (a página é reinicializada a
    // cada navegação), o que faria um único clique adicionar vários itens.
    if (btnAdicionarAnotacao && !btnAdicionarAnotacao.dataset.listenerLigado) {
      btnAdicionarAnotacao.addEventListener('click', () => {
        adicionarItemAnotacao();
      });
      btnAdicionarAnotacao.dataset.listenerLigado = 'true';
    }

    // Sobrescreve limparFormulario para limpar itens extras
    const limparOriginal = limparFormulario;
    limparFormulario = function() {
      limparOriginal();
      if (containerAnotacoes) {
        containerAnotacoes.innerHTML = '';
        adicionarItemAnotacao();
      }
    };

    // Localização: preenche sugestões de locais já conhecidos e liga o botão de GPS
    carregarLocaisConhecidos();
    document.getElementById('btn-local-gps')?.addEventListener('click', usarLocalizacaoAtual);
    sugerirLocalPorGPS();

    // Controles de tela bloqueada (Media Session, notificação com botões,
    // sinal de vida) ficam em js/cronometro-bloqueio.js; este cronômetro só
    // se registra como um dos donos possíveis (ver registrarCronometroBloqueio).

    // Listener de visibilidade para atualizar o display ao retornar.
    // (Salvar o rascunho ao esconder e reconciliar eventos da notificação
    // ao voltar é responsabilidade do cronometro-bloqueio.)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && cronometroAtivo) {
        const agora = Date.now();
        const totalMs = tempoAcumulado + (agora - inicioCronometro);
        const totalSeg = Math.floor(totalMs / 1000);
        const mins = Math.floor(totalSeg / 60);
        const secs = totalSeg % 60;
        display.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        if (!animFrameId) atualizarDisplayLoop();
      }
    });

    // Carrega livros e histórico juntos e só então escolhe o livro padrão do
    // select, já que essa escolha depende dos dois (status "Lendo" vem dos
    // livros, e o desempate por sessão mais recente vem do histórico).
    Promise.all([carregarLivros(), carregarHistorico()]).then(async () => {
      // Se havia uma sessão em andamento que não foi finalizada/registrada
      // (aba fechada, app derrubado, etc.), recupera ela em vez de aplicar
      // a seleção padrão de livro.
      if (!(await restaurarRascunhoSeExistir())) {
        selecionarLivroPadrao();
      }
      // Avisa quem estiver esperando a tela ficar pronta (ex.: a Jornada de
      // leitura, que navega pra cá e só então preenche o formulário de
      // edição de uma sessão específica — evita a corrida em que essa
      // segunda ação preenche o formulário e o carregamento normal da
      // página limpa tudo de novo logo em seguida).
      window.dispatchEvent(new CustomEvent('leitura:pronto'));
    });
    console.log('✅ Módulo Leitura pronto.');
  }

  // --- Persistência da sessão em andamento (recuperação após fechar o app) ---
  const CHAVE_RASCUNHO = 'calixteca_sessao_rascunho';

  function salvarRascunho() {
    // Só vale a pena persistir se já existe algo em andamento (cronômetro
    // rodando ou pausado com tempo acumulado). Sem isso, não grava rascunho.
    if (!cronometroAtivo && tempoAcumulado === 0) {
      limparRascunho();
      return;
    }
    const rascunho = {
      livroTexto: livroInput.value,
      data: dataInput.value,
      horaInicio: horaInicio.value,
      paginaInicial: pagInicial.value,
      progressoFiel: lerProgressoFielSessao(),
      local: document.getElementById('local-sessao')?.value || '',
      tempoAcumulado,
      cronometroAtivo,
      inicioCronometro,
      sessaoId: sessaoCronometroId,
      ultimoSinalVida,
      finalizado: cronometroFinalizado,
      salvoEm: Date.now()
    };
    try {
      Util.lsSet(CHAVE_RASCUNHO, JSON.stringify(rascunho));
    } catch (erro) {
      console.warn('Não foi possível salvar o rascunho da sessão:', erro);
    }
  }

  function limparRascunho() {
    try {
      Util.lsRemove(CHAVE_RASCUNHO);
    } catch (erro) {
      // Ignora — nada crítico se não der pra limpar.
    }
  }

  async function restaurarRascunhoSeExistir() {
    // Se o cronômetro já está ativo ou já tem tempo acumulado em memória, é
    // porque a sessão já está rolando nesta mesma execução do app (só
    // navegamos entre telas) — não há nada a recuperar do localStorage.
    if (cronometroAtivo || tempoAcumulado > 0) return false;

    let bruto;
    try {
      bruto = Util.lsGet(CHAVE_RASCUNHO);
    } catch (erro) {
      return false;
    }
    if (!bruto) return false;

    let rascunho;
    try {
      rascunho = JSON.parse(bruto);
    } catch (erro) {
      limparRascunho();
      return false;
    }

    // Reconcilia com os toques na notificação guardados pelo service worker
    // e com o último sinal de vida: pausa pela tela bloqueada vale pelo
    // horário do toque; se a página morreu sem pausa, congela no último
    // sinal em vez de somar o período morto (calcularRestauracao).
    let calculo = {
      tempoAcumulado: (rascunho.tempoAcumulado || 0) +
        (rascunho.cronometroAtivo && rascunho.inicioCronometro
          ? Math.max(0, (rascunho.salvoEm || Date.now()) - rascunho.inicioCronometro)
          : 0),
      congeladoEm: rascunho.salvoEm || Date.now(),
      motivo: 'rascunho',
      idsAplicados: []
    };
    if (typeof CronometroBloqueio !== 'undefined') {
      const eventos = (await CronometroBloqueio.lerEventos())
        .filter(e => e.dono === 'leitura');
      calculo = CronometroBloqueio.calcularRestauracao(rascunho, eventos, Date.now());
      await CronometroBloqueio.apagarEventos(calculo.idsAplicados);
    }
    const tempoCongelado = calculo.tempoAcumulado;

    if (tempoCongelado <= 0 && !rascunho.livroTexto) {
      limparRascunho();
      return false;
    }

    if (rascunho.livroTexto) {
      livroInput.value = rascunho.livroTexto;
      livroInput.dispatchEvent(new Event('change'));
    }
    if (rascunho.data) dataInput.value = rascunho.data;
    if (rascunho.horaInicio) horaInicio.value = rascunho.horaInicio;
    if (rascunho.paginaInicial) pagInicial.value = rascunho.paginaInicial;
    if (rascunho.progressoFiel) preencherProgressoFielSessao(rascunho.progressoFiel);
    const localInput = document.getElementById('local-sessao');
    if (localInput && rascunho.local) localInput.value = rascunho.local;

    tempoAcumulado = tempoCongelado;
    cronometroAtivo = false;
    inicioCronometro = null;
    sessaoCronometroId = rascunho.sessaoId || null;
    ultimoSinalVida = calculo.congeladoEm;
    cronometroFinalizado = !!rascunho.finalizado;
    ajusteManualDeTempo = calculo.motivo === 'sinal-antigo' || calculo.motivo === 'retomada-sem-sinal';

    const totalSeg = Math.floor(tempoAcumulado / 1000);
    const mins = Math.floor(totalSeg / 60);
    const secs = totalSeg % 60;
    display.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    if (tempoAtivoInput) {
      tempoAtivoInput.value = Math.max(1, Math.round(tempoAcumulado / 60000));
    }
    btnIniciar.classList.add('d-none');
    btnPausar.classList.add('d-none');
    btnRetomar.classList.remove('d-none');
    btnFinalizar.classList.remove('d-none');
    // Pausado: as horas ficam editáveis para conferir/ajustar o tempo.
    horaInicio.disabled = false;
    horaFim.disabled = false;

    if (!cronometroFinalizado && typeof CronometroBloqueio !== 'undefined') {
      CronometroBloqueio.assumirPausado('leitura', infoCronometro());
    }
    salvarRascunho();

    if (calculo.motivo === 'sinal-antigo' || calculo.motivo === 'retomada-sem-sinal') {
      const hora = new Date(calculo.congeladoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      Util.toast(`Sessão recuperada, mas o app foi encerrado com a tela bloqueada: congelei o tempo no último sinal de vida (${hora}, ${mins} min contabilizados). Confira e ajuste as horas se precisar, ou toque em Retomar para continuar.`, 'warning');
    } else if (calculo.motivo === 'pausa-notificacao') {
      const hora = new Date(calculo.congeladoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      Util.toast(`Sessão recuperada já pausada às ${hora} pela tela bloqueada (${mins} min contabilizados). Toque em Retomar para continuar ou em Finalizar para registrar.`, 'info');
    } else {
      Util.toast(`Sessão anterior recuperada (${mins} min já contabilizados). Toque em Retomar para continuar ou em Finalizar para registrar.`, 'info');
    }

    return true;
  }

  // Livro atual para metadata da mídia/notificação da tela bloqueada.
  // Precisa refletir o livro selecionado no momento em que o cronômetro
  // inicia/retoma — iniciar sem reselecionar deixaria a metadata vazia e o
  // Android pode se recusar a mostrar os controles sem metadata válida.
  function infoCronometro() {
    const livro = obterLivroSelecionado();
    return {
      titulo: livro?.Título || 'Leitura',
      autor: livro?.Autor || 'calixteca',
      capa: livro?.URLCapa || '',
      sessaoId: sessaoCronometroId
    };
  }

  // Mantido para os pontos que já chamavam ao selecionar/editar livro:
  // só atualiza a metadata se este cronômetro for o dono dos controles.
  function atualizarMediaSession(livro) {
    if (typeof CronometroBloqueio === 'undefined') return;
    if (CronometroBloqueio._internos.estado().donoAtivoId !== 'leitura') return;
    CronometroBloqueio.atualizarEstado('leitura', {
      titulo: livro?.Título || 'Leitura',
      autor: livro?.Autor || 'calixteca',
      capa: livro?.URLCapa || '',
      sessaoId: sessaoCronometroId
    }, { rodando: cronometroAtivo });
  }

  // Registra este cronômetro no módulo de tela bloqueada. Os eventos da
  // notificação que chegam com a página viva são aplicados aqui, valendo
  // pelo horário do toque; com rascunho ainda não restaurado, o evento fica
  // guardado e quem aplica é restaurarRascunhoSeExistir.
  function registrarCronometroBloqueio() {
    if (typeof CronometroBloqueio === 'undefined') return;
    CronometroBloqueio.registrar('leitura', {
      estado: () => ({
        rodando: cronometroAtivo,
        temSessao: cronometroAtivo || tempoAcumulado > 0 || !!sessaoCronometroId,
        finalizado: cronometroFinalizado,
        sessaoId: sessaoCronometroId
      }),
      info: infoCronometro,
      pausarEm: (quando, origem) => pausarCronometroEm(quando, origem),
      retomarEm: (quando, origem) => retomarCronometroEm(quando, origem),
      finalizar: () => finalizarCronometro(),
      aplicarEvento: (evento) => {
        if (cronometroFinalizado) return true; // toque velho: descarta
        if (sessaoCronometroId && evento.sessaoId && evento.sessaoId !== sessaoCronometroId) return true;
        if (!cronometroAtivo && tempoAcumulado === 0 && !sessaoCronometroId) {
          // Sem sessão em memória: se há rascunho, ele ainda vai restaurar e
          // aplicar o evento; sem rascunho, é evento velho e pode descartar.
          let temRascunho = false;
          try { temRascunho = !!Util.lsGet(CHAVE_RASCUNHO); } catch (e) { /* ignora */ }
          return !temRascunho;
        }
        if (evento.tipo === 'pausar') {
          if (cronometroAtivo) pausarCronometroEm(evento.quando, 'notificacao');
          return true;
        }
        if (evento.tipo === 'retomar') {
          if (!cronometroAtivo) retomarCronometroEm(evento.quando, 'notificacao');
          return true;
        }
        return true;
      },
      aoSinalDeVida: (quando) => {
        ultimoSinalVida = quando;
        salvarRascunho();
      },
      aoEsconder: () => salvarRascunho()
    });
  }
  registrarCronometroBloqueio();

  function adicionarItemAnotacao() {
    if (!templateAnotacao || !containerAnotacoes) return;

    const clone = templateAnotacao.content.cloneNode(true);
    const item = clone.querySelector('.anotacao-item');

    // Botão remover
    const btnRemover = item.querySelector('.btn-remover-anotacao');
    btnRemover.addEventListener('click', () => {
      if (containerAnotacoes.children.length > 1) {
        item.remove();
      } else {
        Util.toast('É necessário pelo menos um campo de anotação.', 'warning');
      }
    });

    // Configurar botão de voz para este item
    const btnVoz = item.querySelector('.btn-voz-obs');
    const textarea = item.querySelector('.texto-obs');
    btnVoz.addEventListener('click', () => {
      if (!recognition) {
        Util.toast('Reconhecimento de voz não suportado.', 'warning');
        return;
      }
      if (targetInput === textarea) {
        recognition.stop();
        return;
      }
      if (targetInput) recognition.stop();
      targetInput = textarea;
      btnVoz.innerHTML = '<i class="fas fa-stop"></i>';
      recognition.start();
    });

    // Configurar botão de OCR para este item
    const btnOcr = item.querySelector('.btn-ocr-obs');
    btnOcr.addEventListener('click', () => {
      if (typeof OCR !== 'undefined' && OCR.capturarECapturarTexto) {
        OCR.capturarECapturarTexto(textarea);
      } else {
        Util.toast('Funcionalidade de OCR não carregada.', 'warning');
      }
    });

    containerAnotacoes.appendChild(item);
  }

  function atualizarDisplayLoop() {
    if (!cronometroAtivo) return;
    const agora = Date.now();
    const totalMs = tempoAcumulado + (inicioCronometro ? agora - inicioCronometro : 0);
    const totalSeg = Math.floor(totalMs / 1000);
    const mins = Math.floor(totalSeg / 60);
    const secs = totalSeg % 60;
    display.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    animFrameId = requestAnimationFrame(atualizarDisplayLoop);
  }

  function novoIdSessaoCronometro() {
    return 'leitura-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function iniciarCronometro(opcoes = {}) {
    if (cronometroAtivo) return false;
    const quando = opcoes.quando || Date.now();
    if (tempoAcumulado === 0) {
      horaInicio.value = new Date(quando).toTimeString().slice(0, 5);
      sessaoCronometroId = novoIdSessaoCronometro();
    } else if (!sessaoCronometroId) {
      sessaoCronometroId = novoIdSessaoCronometro();
    }
    cronometroFinalizado = false;
    ajusteManualDeTempo = false;
    ultimoSinalVida = quando;
    inicioCronometro = quando;
    cronometroAtivo = true;
    display.classList.add('pulsando');
    btnIniciar.classList.add('d-none');
    btnPausar.classList.remove('d-none');
    btnRetomar.classList.add('d-none');
    btnFinalizar.classList.remove('d-none');
    horaInicio.disabled = true;
    horaFim.disabled = true;
    atualizarDisplayLoop();

    // Assume os controles de tela bloqueada (mídia + notificação + áudio
    // silencioso + sinal de vida) antes de salvar o rascunho.
    if (typeof CronometroBloqueio !== 'undefined') {
      CronometroBloqueio.reivindicar('leitura', infoCronometro(), opcoes);
    }
    salvarRascunho();
    return true;
  }

  // Pausa valendo a partir de `quando` (toque na tela bloqueada pode ter
  // acontecido antes de a página acordar e reconciliar o evento).
  function pausarCronometroEm(quando, origem) {
    if (!cronometroAtivo) return false;
    cronometroAtivo = false;
    if (animFrameId) cancelAnimationFrame(animFrameId);
    tempoAcumulado += Math.max(0, quando - inicioCronometro);
    inicioCronometro = null;
    ultimoSinalVida = quando;
    if (origem === 'audio-parado') ajusteManualDeTempo = true;
    display.classList.remove('pulsando');
    const totalSegPausa = Math.floor(tempoAcumulado / 1000);
    display.textContent = `${Math.floor(totalSegPausa / 60).toString().padStart(2, '0')}:${(totalSegPausa % 60).toString().padStart(2, '0')}`;
    btnPausar.classList.add('d-none');
    btnRetomar.classList.remove('d-none');
    horaInicio.disabled = false;
    horaFim.disabled = false;
    if (tempoAtivoInput) {
      tempoAtivoInput.value = tempoAcumulado > 0 ? Math.max(1, Math.round(tempoAcumulado / 60000)) : '';
    }

    if (typeof CronometroBloqueio !== 'undefined') {
      CronometroBloqueio.atualizarEstado('leitura', infoCronometro(), { rodando: false });
    }
    salvarRascunho();
    return true;
  }

  function pausarCronometro() {
    return pausarCronometroEm(Date.now(), 'tela');
  }

  // Retoma valendo a partir de `quando`, sem perder o tempo acumulado.
  function retomarCronometroEm(quando, origem, opcoes = {}) {
    if (cronometroAtivo) return false;
    if (!sessaoCronometroId) sessaoCronometroId = novoIdSessaoCronometro();
    cronometroFinalizado = false;
    ajusteManualDeTempo = false;
    ultimoSinalVida = quando;
    inicioCronometro = quando;
    cronometroAtivo = true;
    display.classList.add('pulsando');
    btnIniciar.classList.add('d-none');
    btnRetomar.classList.add('d-none');
    btnPausar.classList.remove('d-none');
    btnFinalizar.classList.remove('d-none');
    horaInicio.disabled = true;
    horaFim.disabled = true;
    atualizarDisplayLoop();

    if (typeof CronometroBloqueio !== 'undefined') {
      CronometroBloqueio.reivindicar('leitura', infoCronometro(), opcoes);
    }
    salvarRascunho();
    return true;
  }

  function retomarCronometro(opcoes = {}) {
    return retomarCronometroEm(Date.now(), 'tela', opcoes);
  }

  function finalizarCronometro(quando = Date.now()) {
    if (cronometroAtivo) {
      cronometroAtivo = false;
      if (animFrameId) cancelAnimationFrame(animFrameId);
      tempoAcumulado += Math.max(0, quando - inicioCronometro);
      inicioCronometro = null;
    }
    cronometroFinalizado = true;
    ultimoSinalVida = quando;
    display.classList.remove('pulsando');
    const totalMs = tempoAcumulado;
    const totalSeg = Math.floor(totalMs / 1000);
    const mins = Math.floor(totalSeg / 60);
    const secs = totalSeg % 60;
    display.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    horaFim.value = new Date(quando).toTimeString().slice(0, 5);
    if (tempoAtivoInput) {
      tempoAtivoInput.value = totalMs > 0 ? Math.max(1, Math.round(totalMs / 60000)) : '';
    }
    calcularTempo();
    btnIniciar.classList.remove('d-none');
    btnPausar.classList.add('d-none');
    btnRetomar.classList.add('d-none');
    btnFinalizar.classList.add('d-none');
    horaInicio.disabled = false;
    horaFim.disabled = false;

    // Finalizar libera os controles de tela bloqueada e fecha a notificação.
    if (typeof CronometroBloqueio !== 'undefined') {
      CronometroBloqueio.liberar('leitura');
    }
    // Mantém o rascunho salvo (com o tempo final já congelado): o usuário
    // ainda precisa clicar em "Registrar Sessão" pra concluir, e se fechar
    // o app antes disso não pode perder o tempo que acabou de finalizar.
    salvarRascunho();
  }

  function resetarCronometro() {
    if (cronometroAtivo) {
      cronometroAtivo = false;
      if (animFrameId) cancelAnimationFrame(animFrameId);
    }
    const sessaoAnterior = sessaoCronometroId;
    tempoAcumulado = 0;
    inicioCronometro = null;
    sessaoCronometroId = null;
    ultimoSinalVida = null;
    cronometroFinalizado = false;
    ajusteManualDeTempo = false;
    display.textContent = '00:00';
    display.classList.remove('pulsando');
    if (tempoAtivoInput) tempoAtivoInput.value = '';
    btnIniciar.classList.remove('d-none');
    btnPausar.classList.add('d-none');
    btnRetomar.classList.add('d-none');
    btnFinalizar.classList.add('d-none');
    horaInicio.disabled = false;
    horaFim.disabled = false;
    horaInicio.value = '';
    horaFim.value = '';

    if (typeof CronometroBloqueio !== 'undefined') {
      CronometroBloqueio.liberar('leitura', { limparEventosDaSessao: sessaoAnterior });
    }
    // Sessão registrada com sucesso ou descartada de propósito (botão
    // "Limpar") — não há mais nada em andamento pra recuperar depois.
    limparRascunho();
  }

  function carregarLivros() {
    promessaLivros = (async () => {
      try {
        livroInput.value = '';
        livroDatalist.innerHTML = '';
        // listAllBooks traz o Formato do livro (listBooks não traz).
        const resp = await API.enviar({ acao: 'listAllBooks' });
        if (resp && Array.isArray(resp)) {
          livrosCache = resp.map(l => ({ ...l, PáginasLidasAcumuladas: l.PáginasLidas }));
          renderizarDatalist();
        }
      } catch (e) {
        Util.toast('Erro ao carregar livros', 'danger');
      }
      aplicarModoRegistro();
    })();
    return promessaLivros;
  }


  // Rótulo do seletor de livro: volumes da mesma obra precisam se distinguir.
  function rotuloLivro(livro) {
    const vol = livro.VolumeNumero ? ` — vol. ${livro.VolumeNumero}${livro.VolumeTotal ? ' de ' + livro.VolumeTotal : ''}` : '';
    const sub = livro.Subtítulo ? `: ${livro.Subtítulo}` : '';
    return `${livro.Título}${sub}${vol} - ${livro.Autor} (${livro.Status})`;
  }

  function renderizarDatalist() {
    livroDatalist.innerHTML = '';
    livroMap = {};
    livrosCache.forEach(livro => {
      const option = document.createElement('option');
      const texto = rotuloLivro(livro);
      option.value = texto;
      livroMap[texto] = livro.ID;
      livroDatalist.appendChild(option);
    });
  }

  // Define automaticamente o livro selecionado no formulário: o livro que
  // está "Lendo" no momento. Se houver mais de um "Lendo", usa o que teve a
  // sessão registrada mais recentemente (com base no histórico). Não faz
  // nada se a pessoa já escolheu um livro manualmente ou se está editando
  // uma sessão existente.
  function selecionarLivroPadrao() {
    if (editandoSessaoID) return;
    if (livroInput.value.trim()) return;

    const lendo = livrosCache.filter(l => l.Status === 'Lendo' || l.Status === 'Relendo');
    if (lendo.length === 0) return;

    let livroPadrao = lendo[0];
    if (lendo.length > 1) {
      const sessaoRecente = sessoesCache.find(sess => lendo.some(l => l.ID === sess.LivroID));
      if (sessaoRecente) {
        livroPadrao = lendo.find(l => l.ID === sessaoRecente.LivroID);
      }
    }

    const texto = rotuloLivro(livroPadrao);
    livroInput.value = texto;
    aplicarModoRegistro({ avisar: true });
    livroInfo.innerHTML = `
      <strong>${livroPadrao.Título}</strong> | ${livroPadrao.Autor}<br>
      Páginas totais: ${livroPadrao.NúmeroPáginas || '?'} | Status: ${livroPadrao.Status} | Lidas: ${livroPadrao.PáginasLidasAcumuladas || 0}
    `;
    atualizarMediaSession(livroPadrao);
    atualizarUltimaPagina();
  }

  // Mostra, bem discreto, a última página lida do livro escolhido (abaixo da "Página inicial").
  let tokenUltimaPagina = 0;
  async function atualizarUltimaPagina() {
    const caixa = document.getElementById('ultima-pagina-lida');
    const valor = document.getElementById('ultima-pagina-valor');
    if (!caixa || !valor) return;
    const id = livroMap[livroInput.value.trim()];
    const meuToken = ++tokenUltimaPagina;
    if (!id) { caixa.hidden = true; return; }
    try {
      const r = await API.enviar({ acao: 'ultimaPaginaLivro', livroID: id });
      if (meuToken !== tokenUltimaPagina) return; // escolheu outro livro enquanto buscava
      if (r && r.pagina != null) {
        const livro = obterLivroSelecionado();
        valor.textContent = emModoPercentual(livro) ? paginaParaPercentual(r.pagina, totalPaginasDoLivro(livro)) + '%' : r.pagina;
        caixa.hidden = false;
      }
      else caixa.hidden = true;
    } catch (e) { if (meuToken === tokenUltimaPagina) caixa.hidden = true; }
  }

  function calcularTempo() {
    // Se o cronômetro foi usado (com ou sem pausas), esse é o tempo real de
    // leitura e tem prioridade sobre a diferença de horários — horaInício/
    // horaFim marcam o intervalo do relógio (útil pra saber quando a sessão
    // aconteceu), mas incluem qualquer tempo pausado no meio.
    const tempoAtivo = tempoAtivoInput && tempoAtivoInput.value ? parseInt(tempoAtivoInput.value, 10) : 0;
    if (tempoAtivo > 0) {
      tempoMinSpan.textContent = tempoAtivo;
      tempoCalculadoDiv.classList.remove('d-none');
      return;
    }
    if (horaInicio.value && horaFim.value) {
      const [hi, mi] = horaInicio.value.split(':').map(Number);
      const [hf, mf] = horaFim.value.split(':').map(Number);
      if (!isNaN(hi) && !isNaN(mi) && !isNaN(hf) && !isNaN(mf)) {
        let minutos = (hf * 60 + mf) - (hi * 60 + mi);
        if (minutos < 0) minutos += 1440;
        tempoMinSpan.textContent = minutos;
        tempoCalculadoDiv.classList.remove('d-none');
      }
    }
  }

  function calcularPaginas() {
    const pi = parseInt(pagInicial.value) || 0;
    const pf = parseInt(pagFinal.value) || 0;
    if (pf > pi) {
      if (modoAtual === 'percentual') {
        const total = totalPaginasDoLivro(obterLivroSelecionado());
        const piEfetivo = inicioPercentualEfetivo(pi);
        const pontos = pf - piEfetivo;
        const equivalentes = Math.max(0, percentualParaPagina(pf, total) - percentualParaPagina(piEfetivo, total));
        pagLidasSpan.textContent = total > 0 ? `${pontos}% (≈ ${equivalentes} págs)` : `${pontos}%`;
      } else {
        let lidas = pf - pi;
        if (pi > 0) lidas += 1;
        pagLidasSpan.textContent = Math.max(0, lidas);
      }
      pagLidasDiv.classList.remove('d-none');
    }
  }

  // Preenche o datalist do campo Local com os nomes de locais que já têm
  // coordenadas salvas, para facilitar reaproveitar um local já cadastrado.
  async function carregarLocaisConhecidos() {
    try {
      const datalist = document.getElementById('locais-conhecidos-datalist');
      if (!datalist) return;
      const nomes = new Map(); // minúsculas -> nome como já foi escrito
      const add = (nome) => { const n = String(nome || '').trim(); if (n && !nomes.has(n.toLowerCase())) nomes.set(n.toLowerCase(), n); };

      const configs = await API.enviar({ acao: 'getConfigs' }).catch(() => null);
      if (configs) {
        Object.keys(configs).filter(c => c.startsWith('local_coord_')).forEach(c => add(c.replace('local_coord_', '').replace(/_/g, ' ')));
      }
      // Também os locais já usados em sessões (mesmo sem coordenada), do mais frequente ao menos.
      const dados = await API.enviar({ acao: 'sessoesDosLocais' }).catch(() => null);
      if (dados && Array.isArray(dados.sessoes)) {
        const contagem = {};
        dados.sessoes.forEach(s => { contagem[s.local] = (contagem[s.local] || 0) + 1; });
        Object.keys(contagem).sort((a, b) => contagem[b] - contagem[a]).forEach(add);
      }
      datalist.innerHTML = '';
      nomes.forEach((nome) => {
        const option = document.createElement('option');
        option.value = nome;
        datalist.appendChild(option);
      });
    } catch (e) {
      console.error('Erro ao carregar locais conhecidos:', e);
    }
  }

  // Distância aproximada entre duas coordenadas, em metros (fórmula de
  // Haversine). Usada só pra achar o local salvo mais próximo — não precisa
  // de precisão geodésica de verdade, só de "qual está mais perto".
  function distanciaEmMetros(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (graus) => (graus * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Ao abrir a tela, sugere sozinho o campo "Local" comparando a posição
  // atual do GPS com as coordenadas já salvas (as mesmas usadas no Mapa).
  // Só preenche se: o campo ainda está vazio (não atropela o que o usuário
  // já digitou), não é uma edição de sessão existente, e algum local salvo
  // está a menos de 150m — fora isso, fica quieto e o usuário digita normal.
  const RAIO_SUGESTAO_METROS = 150;

  async function sugerirLocalPorGPS() {
    const inputLocal = document.getElementById('local-sessao');
    const status = document.getElementById('local-gps-status');
    if (!inputLocal || inputLocal.value.trim() || editandoSessaoID) return;
    if (!navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      async (posicao) => {
        try {
          // Reaproveita o cache de 45s do api.js quando possível (getConfigs
          // é uma ação cacheável) — não gera round-trip extra na maioria dos casos.
          const configs = await API.enviar({ acao: 'getConfigs' });
          if (!configs) return;

          const lat = posicao.coords.latitude;
          const lng = posicao.coords.longitude;

          let melhorNome = null;
          let melhorDistancia = Infinity;

          Object.keys(configs)
            .filter(chave => chave.startsWith('local_coord_'))
            .forEach(chave => {
              const [latSalva, lngSalva] = String(configs[chave]).split(',').map(Number);
              if (isNaN(latSalva) || isNaN(lngSalva)) return;
              const dist = distanciaEmMetros(lat, lng, latSalva, lngSalva);
              if (dist < melhorDistancia) {
                melhorDistancia = dist;
                melhorNome = chave.replace('local_coord_', '').replace(/_/g, ' ');
              }
            });

          if (melhorNome && melhorDistancia <= RAIO_SUGESTAO_METROS && !inputLocal.value.trim()) {
            inputLocal.value = melhorNome;
            if (status) status.textContent = `📍 Local sugerido automaticamente (você pode alterar)`;
          }
        } catch (e) {
          console.warn('Não foi possível sugerir local por GPS:', e);
        }
      },
      () => { /* permissão negada ou indisponível — fica quieto, sem toast */ },
      { timeout: 8000, maximumAge: 300000 }
    );
  }

  // Captura a localização atual pelo GPS/rede do dispositivo e salva a
  // coordenada para o nome de local informado, sem precisar ir em
  // Configurações nem procurar as coordenadas manualmente.
  async function usarLocalizacaoAtual() {
    const inputLocal = document.getElementById('local-sessao');
    const status = document.getElementById('local-gps-status');
    const btn = document.getElementById('btn-local-gps');
    const nomeLocal = inputLocal.value.trim();

    if (!nomeLocal) {
      Util.toast('Digite o nome do local antes de usar a localização atual.', 'warning');
      inputLocal.focus();
      return;
    }

    if (!navigator.geolocation) {
      Util.toast('Seu navegador não suporta geolocalização.', 'danger');
      return;
    }

    const iconeOriginal = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
    if (status) status.textContent = 'Obtendo localização...';

    navigator.geolocation.getCurrentPosition(
      async (posicao) => {
        try {
          const lat = posicao.coords.latitude.toFixed(6);
          const lng = posicao.coords.longitude.toFixed(6);
          const coordenada = `${lat},${lng}`;

          // Se o local já tem coordenada salva e é diferente, confirma antes de sobrescrever
          const configs = await API.enviar({ acao: 'getConfigs' });
          const chave = `local_coord_${nomeLocal.replace(/\s+/g, '_')}`;
          const existente = configs && configs[chave];
          if (existente && existente !== coordenada) {
            const confirmar = await Util.confirmar(
              `"${nomeLocal}" já tem uma coordenada salva (${existente}). Substituir pela localização atual (${coordenada})?`,
              { titulo: 'Coordenada já existe', variante: 'warning', confirmarTexto: 'Substituir', cancelarTexto: 'Manter atual', icone: 'fa-location-dot' }
            );
            if (!confirmar) {
              if (status) status.textContent = '';
              return;
            }
          }

          const resp = await API.enviar({ acao: 'salvarCoordenadaLocal', local: nomeLocal, coordenada });
          if (resp && resp.status === 'ok') {
            Util.toast(`Localização "${nomeLocal}" registrada! Já vai aparecer no mapa.`, 'success');
            if (status) status.textContent = `📍 ${coordenada}`;
            carregarLocaisConhecidos();
          } else {
            Util.toast('Não foi possível salvar a localização.', 'danger');
          }
        } catch (e) {
          console.error('Erro ao salvar coordenada:', e);
          Util.toast('Erro ao salvar a localização.', 'danger');
        } finally {
          btn.disabled = false;
          btn.innerHTML = iconeOriginal;
        }
      },
      (erro) => {
        btn.disabled = false;
        btn.innerHTML = iconeOriginal;
        if (status) status.textContent = '';
        let msg = 'Não foi possível obter sua localização.';
        if (erro.code === erro.PERMISSION_DENIED) {
          msg = 'Permissão de localização negada. Habilite o acesso à localização para este site.';
        } else if (erro.code === erro.TIMEOUT) {
          msg = 'Tempo esgotado ao tentar obter sua localização.';
        }
        Util.toast(msg, 'danger');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  function coletarAnotacoesDoForm(livroID) {
    const anotacoes = [];
    const itens = containerAnotacoes.querySelectorAll('.anotacao-item');
    itens.forEach(item => {
      const tipo = item.querySelector('.tipo-obs').value;
      const texto = item.querySelector('.texto-obs').value.trim();
      if (tipo && texto) {
        anotacoes.push({
          livroID,
          capitulo: item.querySelector('.capitulo-obs').value || '',
          pagina: item.querySelector('.pagina-obs').value || '',
          categoria: tipo,
          resumo: '',
          trecho: '',
          comentario: texto,
          imagem: ''
        });
      }
    });
    return anotacoes;
  }

  async function salvarSessao(e) {
    e.preventDefault();

    if (!form.checkValidity()) {
      form.classList.add('was-validated');
      Util.toast('Preencha os campos obrigatórios.', 'warning');
      return;
    }

    // Edição de sessão existente offline continua bloqueada — sincronizar uma
    // atualização exige mais cuidado (a sessão original já pode ter mudado
    // no servidor nesse meio tempo), então por segurança só sessões NOVAS
    // entram na fila offline.
    if (!navigator.onLine && editandoSessaoID) {
      Util.toast('Você está offline. Conecte-se para editar uma sessão existente.', 'warning');
      return;
    }

    const textoSelecionado = livroInput.value.trim();
    const livroID = livroMap[textoSelecionado] || '';
    if (!livroID) {
      Util.toast('Selecione um livro.', 'warning');
      return;
    }

    const livroSelecionado = livrosCache.find(l => l.ID === livroID);
    const tituloConfirmacao = livroSelecionado ? livroSelecionado.Título : textoSelecionado;
    const acaoConfirmacao = editandoSessaoID ? 'atualizar a sessão' : 'registrar a sessão';
    const confirmouSessao = await Util.confirmar(
      `Confirma ${acaoConfirmacao} para o livro "${tituloConfirmacao}"?`,
      { titulo: editandoSessaoID ? 'Atualizar sessão' : 'Registrar sessão', confirmarTexto: editandoSessaoID ? 'Atualizar' : 'Registrar', icone: 'fa-book-open' }
    );
    if (!confirmouSessao) {
      return;
    }

    const equivalentes = paginasEquivalentesDoForm();
    const sessao = {
      livroID,
      data: dataInput.value,
      horaInicio: sanitizarHora(horaInicio.value),
      horaFim: sanitizarHora(horaFim.value),
      // Kindle/Audiobook: o % já vai convertido em página equivalente
      paginaInicial: modoAtual === 'percentual' ? String(equivalentes.pi) : pagInicial.value,
      paginaFinal: modoAtual === 'percentual' ? String(equivalentes.pf) : pagFinal.value,
      local: document.getElementById('local-sessao').value,
      humor: document.getElementById('humor').value,
      clima: document.getElementById('clima').value,
      distracoes: '',
      observacoes: '', // será ignorado, pois agora usamos múltiplas anotações
      ...lerProgressoFielSessao()
    };

    // Tempo real de leitura, medido pelo cronômetro (já descontando pausas).
    // Só existe se o cronômetro foi usado nesta sessão; sessões digitadas
    // manualmente continuam sem esse campo, e o backend deve calcular a
    // duração a partir de horaInicio/horaFim como já faz hoje.
    const tempoAtivoMinutos = tempoAtivoInput && tempoAtivoInput.value ? parseInt(tempoAtivoInput.value, 10) : 0;
    if (tempoAtivoMinutos > 0) {
      sessao.tempoMinutos = tempoAtivoMinutos;
    }

    const btnSubmit = form.querySelector('button[type="submit"]');

    // Sem conexão e é uma sessão nova: em vez de recusar, guarda tudo
    // localmente numa fila e envia sozinho assim que a internet voltar.
    if (!navigator.onLine && !editandoSessaoID) {
      const anotacoesPendentes = coletarAnotacoesDoForm(livroID);
      await FilaOffline.adicionarSessaoPendente(sessao, anotacoesPendentes);
      Util.toast('Sem conexão — sessão salva no aparelho e será enviada automaticamente quando a internet voltar.', 'info');
      limparFormulario();
      return;
    }

    btnSubmit.disabled = true;
    btnSubmit.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Salvando...';

    try {
      let resposta;
      if (editandoSessaoID) {
        resposta = await API.enviar({ acao: 'updateSession', id: editandoSessaoID, sessao });
      } else {
        resposta = await API.enviar({ acao: 'addSession', sessao });
      }

      if (resposta && resposta.status === 'ok') {
        // Salva múltiplas anotações
        const anotacoesForm = coletarAnotacoesDoForm(livroID);
        for (const anot of anotacoesForm) {
          await API.enviar({ acao: 'addNote', anotacao: anot });
        }

        Util.toast(editandoSessaoID ? 'Sessão atualizada!' : 'Sessão registrada!', 'success');
        limparFormulario();
        editandoSessaoID = null;
        Promise.all([carregarLivros(), carregarHistorico()]).then(selecionarLivroPadrao);
      } else {
        throw new Error(resposta?.erro || 'Falha no servidor');
      }
    } catch (erro) {
      // Se a chamada falhou por causa da rede (não um erro do servidor) e é
      // uma sessão nova, não perde o que a pessoa preencheu — guarda na fila
      // do mesmo jeito que faria se já tivesse detectado offline de início.
      const pareceFalhaDeRede = !navigator.onLine || erro instanceof TypeError;
      if (pareceFalhaDeRede && !editandoSessaoID) {
        const anotacoesPendentes = coletarAnotacoesDoForm(livroID);
        await FilaOffline.adicionarSessaoPendente(sessao, anotacoesPendentes);
        Util.toast('Falha de conexão — sessão salva no aparelho e será enviada automaticamente mais tarde.', 'info');
        limparFormulario();
      } else {
        Util.toast('Erro ao salvar: ' + erro.message, 'danger');
      }
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = '<i class="fas fa-save me-1"></i> ' + (editandoSessaoID ? 'Atualizar Sessão' : 'Registrar Sessão');
    }
  }

  function limparFormulario() {
    form.reset();
    document.querySelectorAll('.btn-icone-opcao.active').forEach(b => b.classList.remove('active'));
    form.classList.remove('was-validated');
    const hojeLimpa = new Date();
    const diaLimpa = String(hojeLimpa.getDate()).padStart(2, '0');
    const mesLimpa = String(hojeLimpa.getMonth() + 1).padStart(2, '0');
    const anoLimpa = hojeLimpa.getFullYear();
    dataInput.value = `${anoLimpa}-${mesLimpa}-${diaLimpa}`;
    tempoCalculadoDiv.classList.add('d-none');
    pagLidasDiv.classList.add('d-none');
    livroInfo.innerHTML = '';
    editandoSessaoID = null;
    aplicarModoRegistro();
    resetarCronometro();
    // Limpa anotações extras e adiciona um item vazio
    if (containerAnotacoes) {
      containerAnotacoes.innerHTML = '';
      adicionarItemAnotacao();
    }
  }

  async function carregarHistorico() {
    if (!historicoContainer) return;
    let sessoes = [];
    try {
      const resp = await API.enviar({ acao: 'listRecentSessions' });
      if (Array.isArray(resp)) {
        sessoes = resp;
        DB.salvarSessoes(resp).catch(e => console.warn('Cache sessões falhou:', e));
      }
    } catch (e) {
      console.warn('Falha na API, tentando cache offline...');
      sessoes = await DB.obterSessoes();
      if (sessoes.length > 0) {
        Util.toast('Modo offline - dados do último acesso.', 'info');
      }
    }

    // listRecentSessions já retorna as sessões da mais recente para a mais
    // antiga (é como a lista de histórico abaixo é montada), então guardamos
    // nessa ordem para usar depois na escolha do livro padrão do formulário.
    sessoesCache = sessoes;

    // Espera os livros carregarem (títulos e formato vêm deles).
    if (promessaLivros) await promessaLivros.catch(() => {});

    if (sessoes.length > 0) {
      historicoContainer.innerHTML = '';
      const mapaTitulos = {};
      livrosCache.forEach(l => mapaTitulos[l.ID] = l.Título || 'Sem título');

      sessoes.slice(0, 20).forEach(sess => {
        const dataFormatada = sess.Data ? new Date(sess.Data).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '?';
        const livroDaSessao = livrosCache.find(l => l.ID === sess.LivroID);
        const pi = sess.PáginaInicial || '?';
        const pf = sess.PáginaFinal || '?';
        const pagLidas = sess.PáginasLidas || 0;
        let posicao = `Pág. ${pi}-${pf} (${pagLidas} pág)`;
        if (emModoPercentual(livroDaSessao)) {
          const total = totalPaginasDoLivro(livroDaSessao);
          const pctI = paginaParaPercentual(sess.PáginaInicial, total);
          const pctF = paginaParaPercentual(sess.PáginaFinal, total);
          posicao = `${pctI}% → ${pctF}% (+${Math.max(0, pctF - pctI)}%)`;
        }
        const tempo = sess.Tempo ? `${sess.Tempo} min` : '';
        const fielPartes = [];
        if (sess.CapituloFinal !== '' && sess.CapituloFinal != null) fielPartes.push('cap. ' + sess.CapituloFinal);
        if (sess.PercentualFinal !== '' && sess.PercentualFinal != null && !emModoPercentual(livroDaSessao)) fielPartes.push(sess.PercentualFinal + '%');
        if (sess.AudioMinutoFinal !== '' && sess.AudioMinutoFinal != null) fielPartes.push('áudio ' + sess.AudioMinutoFinal + ' min');
        const fielTexto = fielPartes.length ? ' · ' + fielPartes.join(' · ') : '';
        const nomeLivro = mapaTitulos[sess.LivroID] || 'Desconhecido';

        const div = document.createElement('div');
        div.className = 'd-flex justify-content-between align-items-center p-2 border-bottom';
        div.innerHTML = `
          <div>
            <strong>${nomeLivro}</strong><br>
            <small>${dataFormatada} - ${posicao} ${tempo}${fielTexto}</small>
            ${sess.Local ? `<br><small class="text-muted">Local: ${sess.Local}</small>` : ''}
          </div>
          <div>
            <button class="btn btn-sm btn-outline-secondary btn-editar-sessao" data-id="${sess.ID}"><i class="fas fa-edit"></i></button>
            <button class="btn btn-sm btn-outline-danger btn-excluir-sessao" data-id="${sess.ID}"><i class="fas fa-trash"></i></button>
          </div>`;
        historicoContainer.appendChild(div);
      });

      document.querySelectorAll('.btn-editar-sessao').forEach(btn => btn.addEventListener('click', () => editarSessao(btn.dataset.id, sessoes)));
      document.querySelectorAll('.btn-excluir-sessao').forEach(btn => btn.addEventListener('click', () => excluirSessao(btn.dataset.id)));
    }
  }

  function editarSessao(id, lista) {
    const sess = lista.find(s => s.ID === id);
    if (!sess) return;
    editandoSessaoID = id;
    if (tempoAtivoInput) tempoAtivoInput.value = '';
    const livroEdit = livrosCache.find(l => l.ID === sess.LivroID);
    if (livroEdit) {
      livroInput.value = rotuloLivro(livroEdit);
      atualizarMediaSession(livroEdit);
    }
    dataInput.value = sess.Data;
    horaInicio.value = sess.HoraInício || '';
    horaFim.value = sess.HoraFim || '';
    aplicarModoRegistro();
    if (modoAtual === 'percentual') {
      const total = totalPaginasDoLivro(livroEdit);
      pagInicial.value = paginaParaPercentual(sess.PáginaInicial, total);
      pagFinal.value = paginaParaPercentual(sess.PáginaFinal, total);
    } else {
      pagInicial.value = sess.PáginaInicial;
      pagFinal.value = sess.PáginaFinal;
    }
    preencherProgressoFielSessao({
      capituloInicial: sess.CapituloInicial, capituloFinal: sess.CapituloFinal,
      percentualInicial: sess.PercentualInicial, percentualFinal: sess.PercentualFinal,
      audioMinutoInicial: sess.AudioMinutoInicial, audioMinutoFinal: sess.AudioMinutoFinal
    });
    document.getElementById('local-sessao').value = sess.Local || '';
    document.getElementById('humor').value = sess.Humor || '';
    document.getElementById('clima').value = sess.Clima || '';
    if (window.sincronizarGrupoIcones) {
      window.sincronizarGrupoIcones('humor');
      window.sincronizarGrupoIcones('clima');
    }

    // Limpa e adiciona um campo de anotação vazio (edição de anotações não é suportada nessa versão)
    if (containerAnotacoes) {
      containerAnotacoes.innerHTML = '';
      adicionarItemAnotacao();
    }

    calcularTempo();
    calcularPaginas();
    form.querySelector('button[type="submit"]').innerHTML = '<i class="fas fa-save me-1"></i> Atualizar Sessão';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Chamada pela Jornada de leitura (js/jornada.js), quando o usuário clica
  // num evento de sessão para ver/editar os detalhes. Diferente de
  // editarSessao(id, lista), que só procura numa lista já carregada na
  // tela, essa busca a sessão direto no banco — necessária porque a
  // Jornada pode apontar pra uma sessão antiga, fora das 20 mais recentes
  // que essa página normalmente carrega.
  async function editarSessaoPorId(id) {
    try {
      const sessao = await API.enviar({ acao: 'getSession', id });
      if (!sessao || sessao.erro) {
        Util.toast('Não foi possível abrir essa sessão.', 'warning');
        return;
      }
      if (!livrosCache.some(l => l.ID === sessao.LivroID)) await carregarLivros();
      editarSessao(id, [sessao]);
    } catch (e) {
      Util.toast('Erro ao abrir sessão: ' + e.message, 'danger');
    }
  }

  async function excluirSessao(id) {
    if (!navigator.onLine) {
      Util.toast('Você está offline. Conecte-se para excluir sessões.', 'warning');
      return;
    }
    const confirmouExcluir = await Util.confirmar('Esta ação não pode ser desfeita.', { titulo: 'Excluir sessão', variante: 'danger', confirmarTexto: 'Excluir' });
    if (confirmouExcluir) {
      try {
        await API.enviar({ acao: 'deleteSession', id });
        carregarHistorico();
        carregarLivros();
        Util.toast('Sessão excluída', 'info');
      } catch (e) {
        Util.toast('Erro ao excluir: ' + e.message, 'danger');
      }
    }
  }

  return { init, editarSessaoPorId };
})();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', Leitura.init);
} else {
  Leitura.init();
}
