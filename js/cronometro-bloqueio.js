// Calixteca — cronômetro com a tela bloqueada (contorno completo, v48)
//
// Três camadas, compartilhadas pelos dois cronômetros do app (página de
// registro de sessão, js/leitura.js, e leitor interno, js/leitor.js):
//
// 1) Controle de mídia completo: handlers Media Session 'pause'/'play'/'stop'
//    ligados ao cronômetro dono ativo, mais os eventos 'pause'/'play' do
//    próprio áudio silencioso (#audio-fantasma) — se o sistema pausar o áudio
//    por fora (tela bloqueada, foco de áudio), o cronômetro pausa junto.
//
// 2) Notificação persistente via service worker com botão Pausar/Retomar.
//    O clique no botão acorda o service worker mesmo com a página congelada
//    ou morta; ele grava o evento com o horário exato do toque em IndexedDB
//    e a página reconcilia depois, valendo pelo horário do toque.
//
// 3) Último sinal de vida: enquanto roda, o cronômetro persiste um sinal
//    periódico junto do rascunho. Se o Android matar a página, a restauração
//    congela o tempo no último sinal em vez de somar o período morto
//    (ver calcularRestauracao). Um toque de pausa na notificação posterior
//    ao último sinal prevalece sobre esse congelamento.
//
// Arbitragem: só UM cronômetro é o "dono" dos controles externos por vez.
// Ao iniciar/retomar, um cronômetro reivindica a posse (pausando o outro se
// ele estava rodando); ao finalizar/resetar, libera.
//
// Os nomes do banco/store/tag abaixo precisam ficar em sincronia com o
// handler 'notificationclick' do service-worker.js.
const CronometroBloqueio = (() => {
  const DB_NOME = 'calixteca-cronometro';
  const DB_STORE = 'eventos';
  const TAG_NOTIFICACAO = 'calixteca-sessao';
  const ICONE = 'img/icons/icon-192x192.png';
  // Heartbeat persistido a cada ~15s; o limiar de "a página morreu" é bem
  // folgado (minutos) porque timers em segundo plano são estrangulados.
  const INTERVALO_SINAL_MS = 15000;
  const LIMIAR_SINAL_MS = 5 * 60 * 1000;
  // Áudio parado há menos que isso ao voltar pra tela é só um soluço do
  // sistema: resincroniza o áudio e o cronômetro segue. Acima disso, trata
  // como pausa efetiva no último sinal de vida.
  const LIMIAR_AUDIO_PARADO_MS = 20000;
  const CHAVE_AVISO_PERMISSAO = 'calixteca_cronometro_notif_negada_avisada';

  const controladores = {};
  let donoAtivoId = null;
  let infoAtual = null;
  let transferindoPosse = false;
  let listenersLigados = false;
  let audioLigado = false;
  let audioJaTocou = false;
  let audioFalhou = false;
  let pausaIntencionalAte = 0;
  let playIntencionalAte = 0;
  let ultimoSinalVida = null;
  let ultimoSinalPersistido = 0;
  let intervaloSinal = null;
  let reconciliacaoEmAndamento = null;
  let avisoPermissaoMostrado = false;

  function audio() {
    return document.getElementById('audio-fantasma');
  }

  function controladorDono() {
    return donoAtivoId ? controladores[donoAtivoId] : null;
  }

  function estadoDono() {
    const c = controladorDono();
    return c && c.estado ? c.estado() : null;
  }

  function registrar(id, controlador) {
    controladores[id] = controlador;
    ligarListeners();
  }

  // ---------- Áudio silencioso ----------
  function tocarAudio() {
    const el = audio();
    if (!el) return;
    ligarAudio();
    el.loop = true;
    playIntencionalAte = Date.now() + 1500;
    const promessa = el.play();
    if (promessa && promessa.catch) {
      promessa.catch(() => {
        // O navegador não deixou o áudio começar (autoplay/política). O
        // cronômetro continua contando pela página; só não tratamos uma
        // eventual pausa externa como pausa do cronômetro.
        audioFalhou = true;
      });
    }
  }

  function pausarAudioIntencional() {
    const el = audio();
    if (!el) return;
    pausaIntencionalAte = Date.now() + 1500;
    try { el.pause(); } catch (e) { /* ignora */ }
  }

  function ligarAudio() {
    const el = audio();
    if (!el || audioLigado) return;
    audioLigado = true;

    el.addEventListener('playing', () => {
      audioJaTocou = true;
      audioFalhou = false;
    });
    el.addEventListener('play', () => {
      audioJaTocou = true;
      audioFalhou = false;
      // Play vindo de fora (tela bloqueada/fone) sem passar pelo handler da
      // Media Session: retoma o cronômetro dono se ele estava pausado.
      if (Date.now() <= playIntencionalAte) return;
      const c = controladorDono();
      const est = estadoDono();
      if (c && est && est.temSessao && !est.rodando && !est.finalizado) {
        c.retomarEm(Date.now(), 'audio-externo');
      }
    });
    el.addEventListener('pause', () => {
      // Pausa do próprio app (botão Pausar/Finalizar/Resetar): o estado do
      // dono já não é "rodando" quando este evento chega, então nada a fazer
      // — é isso que evita o loop de realimentação.
      if (Date.now() <= pausaIntencionalAte) return;
      if (!audioJaTocou || audioFalhou) return;
      const c = controladorDono();
      const est = estadoDono();
      if (c && est && est.rodando) {
        // O sistema pausou o áudio por fora: pausa o cronômetro junto, no
        // instante em que o evento chegou.
        c.pausarEm(Date.now(), 'audio-externo');
      }
    });
    el.addEventListener('ended', () => {
      const est = estadoDono();
      if (est && est.rodando) {
        el.currentTime = 0;
        tocarAudio();
      }
    });
    el.addEventListener('timeupdate', () => sinalDeVida(false));
  }

  // ---------- Media Session ----------
  function configurarMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const handlers = [
      ['play', () => {
        const c = controladorDono();
        const est = estadoDono();
        if (c && est && est.temSessao && !est.rodando && !est.finalizado) {
          c.retomarEm(Date.now(), 'midia');
        }
      }],
      ['pause', () => {
        const c = controladorDono();
        const est = estadoDono();
        if (c && est && est.rodando) c.pausarEm(Date.now(), 'midia');
      }],
      ['stop', () => {
        const c = controladorDono();
        const est = estadoDono();
        if (c && est && est.temSessao && !est.finalizado) c.finalizar();
      }]
    ];
    for (const [acao, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(acao, handler);
      } catch (e) {
        console.log(`Media Session action ${acao} not supported`);
      }
    }
  }

  function atualizarMetadata(info) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: (info && info.titulo) || 'Leitura',
        artist: (info && info.autor) || 'calixteca',
        album: 'Sessão de leitura',
        artwork: [
          { src: (info && info.capa) || 'img/icons/logo.png', sizes: '512x512' },
          { src: (info && info.capa) || 'img/icons/logo.png', sizes: '96x96' }
        ]
      });
    } catch (e) { /* metadata é cosmética; nunca quebra o cronômetro */ }
  }

  function atualizarPlaybackState(rodando) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = rodando === null ? 'none' : (rodando ? 'playing' : 'paused');
    } catch (e) { /* ignora */ }
  }

  // ---------- Notificação persistente ----------
  function registroServiceWorker() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    // navigator.serviceWorker.ready pode nunca resolver se o SW ainda não foi
    // registrado (primeiro carregamento); não trava o cronômetro por isso.
    return Promise.race([
      navigator.serviceWorker.ready,
      new Promise(resolve => setTimeout(() => resolve(null), 3000))
    ]).catch(() => null);
  }

  function avisarPermissaoNegadaUmaVez() {
    if (avisoPermissaoMostrado) return;
    try {
      if (typeof Util !== 'undefined' && Util.lsGet(CHAVE_AVISO_PERMISSAO)) {
        avisoPermissaoMostrado = true;
        return;
      }
      if (typeof Util !== 'undefined') Util.lsSet(CHAVE_AVISO_PERMISSAO, '1');
    } catch (e) { /* ignora */ }
    avisoPermissaoMostrado = true;
    if (typeof Util !== 'undefined' && Util.toast) {
      Util.toast('Sem permissão de notificação, o botão de pausar na tela bloqueada não aparece. O controle de mídia continua funcionando.', 'info');
    }
  }

  async function mostrarNotificacao(id, info, rodando, opcoes = {}) {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) return;
    try {
      if (Notification.permission === 'default') {
        // Só pede permissão a partir do gesto de iniciar/retomar na tela.
        if (!opcoes.pedirPermissao) return;
        const resultado = await Notification.requestPermission();
        if (resultado !== 'granted') {
          if (resultado === 'denied') avisarPermissaoNegadaUmaVez();
          return;
        }
      } else if (Notification.permission === 'denied') {
        if (opcoes.pedirPermissao) avisarPermissaoNegadaUmaVez();
        return;
      }
      const registro = await registroServiceWorker();
      if (!registro || !registro.showNotification) return;
      // Se a posse mudou enquanto esperávamos, não mostra notificação velha.
      if (donoAtivoId !== id) return;
      const tituloLivro = (info && info.titulo) || 'Leitura';
      await registro.showNotification(rodando ? `Lendo: ${tituloLivro}` : `Pausado: ${tituloLivro}`, {
        body: rodando
          ? 'Cronômetro de leitura rodando. Toque em Pausar ao interromper.'
          : 'Cronômetro de leitura pausado. Toque em Retomar para continuar.',
        icon: ICONE,
        badge: 'img/icons/icon-96x96.png',
        tag: TAG_NOTIFICACAO,
        silent: true,
        requireInteraction: true,
        actions: [
          rodando
            ? { action: 'pausar', title: 'Pausar' }
            : { action: 'retomar', title: 'Retomar' }
        ],
        data: {
          tipo: 'calixteca-sessao',
          dono: id,
          sessaoId: (info && info.sessaoId) || null,
          titulo: tituloLivro,
          autor: (info && info.autor) || '',
          capa: (info && info.capa) || '',
          rodando: !!rodando,
          url: id === 'leitor' ? './index.html?page=leitor' : './index.html?page=leitura'
        }
      });
    } catch (e) {
      // Notificação é camada extra: falhar aqui nunca quebra o cronômetro.
      console.warn('Não foi possível mostrar a notificação da sessão:', e);
    }
  }

  async function fecharNotificacao() {
    try {
      const registro = await registroServiceWorker();
      if (!registro || !registro.getNotifications) return;
      const notificacoes = await registro.getNotifications({ tag: TAG_NOTIFICACAO });
      notificacoes.forEach(n => n.close());
    } catch (e) { /* ignora */ }
  }

  // ---------- Sinal de vida ----------
  function sinalDeVida(forcarPersistir) {
    const c = controladorDono();
    const est = estadoDono();
    if (!c || !est || !est.rodando) return;
    const agora = Date.now();
    ultimoSinalVida = agora;
    if (forcarPersistir || agora - ultimoSinalPersistido >= INTERVALO_SINAL_MS) {
      ultimoSinalPersistido = agora;
      if (c.aoSinalDeVida) {
        try { c.aoSinalDeVida(agora); } catch (e) { /* ignora */ }
      }
    }
  }

  function ligarIntervaloSinal() {
    if (intervaloSinal) return;
    intervaloSinal = setInterval(() => sinalDeVida(false), INTERVALO_SINAL_MS);
  }

  // ---------- Posse / estado (chamado pelos cronômetros) ----------
  function reivindicar(id, info, opcoes = {}) {
    ligarListeners();
    if (donoAtivoId && donoAtivoId !== id) {
      const outro = controladores[donoAtivoId];
      const estOutro = outro && outro.estado ? outro.estado() : null;
      if (outro && estOutro && estOutro.rodando) {
        // Só um cronômetro conta por vez: o que estava rodando pausa no
        // instante em que o outro assume.
        transferindoPosse = true;
        try { outro.pausarEm(Date.now(), 'arbitragem'); } finally { transferindoPosse = false; }
      }
    }
    donoAtivoId = id;
    infoAtual = info || infoAtual;
    configurarMediaSession();
    atualizarMetadata(infoAtual);
    atualizarPlaybackState(true);
    audioJaTocou = false;
    audioFalhou = false;
    tocarAudio();
    ligarIntervaloSinal();
    sinalDeVida(true);
    mostrarNotificacao(id, infoAtual, true, opcoes);
  }

  // Cronômetro restaurado já pausado (rascunho): assume os controles sem
  // tocar áudio, só se ninguém mais é dono.
  function assumirPausado(id, info) {
    ligarListeners();
    if (donoAtivoId && donoAtivoId !== id) return false;
    donoAtivoId = id;
    infoAtual = info || infoAtual;
    configurarMediaSession();
    atualizarMetadata(infoAtual);
    atualizarPlaybackState(false);
    mostrarNotificacao(id, infoAtual, false, {});
    return true;
  }

  function atualizarEstado(id, info, opcoes = {}) {
    if (transferindoPosse) return;
    if (donoAtivoId !== id) return;
    if (info) infoAtual = info;
    atualizarMetadata(infoAtual);
    atualizarPlaybackState(!!opcoes.rodando);
    if (opcoes.rodando) {
      tocarAudio();
      ligarIntervaloSinal();
      sinalDeVida(true);
    } else {
      pausarAudioIntencional();
    }
    mostrarNotificacao(id, infoAtual, !!opcoes.rodando, opcoes);
  }

  function liberar(id, opcoes = {}) {
    if (opcoes.limparEventosDaSessao) {
      limparEventosDaSessao(opcoes.limparEventosDaSessao).catch(() => {});
    }
    if (donoAtivoId !== id) return;
    donoAtivoId = null;
    infoAtual = null;
    ultimoSinalVida = null;
    atualizarPlaybackState(null);
    pausarAudioIntencional();
    fecharNotificacao();
  }

  // ---------- IndexedDB de eventos da notificação ----------
  function abrirBanco() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB indisponível')); return; }
      const pedido = indexedDB.open(DB_NOME, 1);
      pedido.onupgradeneeded = () => {
        const db = pedido.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE, { keyPath: 'id', autoIncrement: true });
        }
      };
      pedido.onsuccess = () => resolve(pedido.result);
      pedido.onerror = () => reject(pedido.error);
    });
  }

  async function lerEventos() {
    try {
      const db = await abrirBanco();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const pedido = tx.objectStore(DB_STORE).getAll();
        pedido.onsuccess = () => resolve((pedido.result || []).sort((a, b) => a.quando - b.quando));
        pedido.onerror = () => reject(pedido.error);
      });
    } catch (e) {
      return [];
    }
  }

  async function apagarEventos(ids) {
    if (!ids || !ids.length) return;
    try {
      const db = await abrirBanco();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        ids.forEach(id => store.delete(id));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) { /* ignora */ }
  }

  async function limparEventosDaSessao(sessaoId) {
    if (!sessaoId) return;
    const eventos = await lerEventos();
    await apagarEventos(eventos.filter(e => e.sessaoId === sessaoId).map(e => e.id));
  }

  // Aplica os eventos guardados pelo service worker (toques na notificação
  // enquanto a página estava congelada/morta), em ordem, valendo pelo
  // horário do toque. Evento que o controlador não consumiu (ex.: rascunho
  // ainda não restaurado) fica guardado para a próxima reconciliação.
  function reconciliarEventos() {
    if (reconciliacaoEmAndamento) return reconciliacaoEmAndamento;
    reconciliacaoEmAndamento = (async () => {
      const eventos = await lerEventos();
      const consumidos = [];
      for (const evento of eventos) {
        const c = controladores[evento.dono];
        if (!c || !c.aplicarEvento) continue;
        let consumiu = false;
        try { consumiu = !!c.aplicarEvento(evento); } catch (e) { consumiu = false; }
        if (consumiu) consumidos.push(evento.id);
      }
      await apagarEventos(consumidos);
      return consumidos.length;
    })().catch(() => 0).finally(() => { reconciliacaoEmAndamento = null; });
    return reconciliacaoEmAndamento;
  }

  // ---------- Restauração de rascunho (função pura, testável) ----------
  // rascunho: { tempoAcumulado, cronometroAtivo, inicioCronometro, salvoEm,
  //             ultimoSinalVida, sessaoId, finalizado }
  // eventos:  [{ id, tipo: 'pausar'|'retomar', quando, sessaoId }]
  // Retorna o tempo congelado e o motivo, sem somar período morto:
  // - pausa da notificação vale pelo horário do toque, mesmo depois do
  //   último sinal de vida;
  // - sem pausa e com último sinal antigo além do limiar, congela no sinal;
  // - retomada da notificação recente conta até agora; antiga, congela no
  //   toque da retomada (última prova de vida).
  function calcularRestauracao(rascunho, eventos, agora) {
    const lista = (eventos || [])
      .filter(e => e && (!rascunho.sessaoId || !e.sessaoId || e.sessaoId === rascunho.sessaoId))
      .sort((a, b) => a.quando - b.quando);
    const idsAplicados = lista.map(e => e.id).filter(id => id != null);

    if (rascunho.finalizado) {
      return {
        tempoAcumulado: rascunho.tempoAcumulado || 0,
        congeladoEm: rascunho.salvoEm || agora,
        motivo: 'finalizado',
        idsAplicados
      };
    }

    let tempo = rascunho.tempoAcumulado || 0;
    let inicio = (rascunho.cronometroAtivo && rascunho.inicioCronometro) ? rascunho.inicioCronometro : null;
    const temSinal = !!rascunho.ultimoSinalVida;
    let referencia = Math.max(rascunho.ultimoSinalVida || 0, rascunho.salvoEm || 0) || null;
    let congeladoEm = rascunho.salvoEm || agora;
    let motivo = 'rascunho';
    let ultimaRetomada = null;

    for (const evento of lista) {
      if (evento.tipo === 'pausar' && inicio) {
        tempo += Math.max(0, evento.quando - inicio);
        inicio = null;
        congeladoEm = evento.quando;
        motivo = 'pausa-notificacao';
      } else if (evento.tipo === 'retomar' && !inicio) {
        inicio = evento.quando;
        ultimaRetomada = evento.quando;
        motivo = 'retomada-notificacao';
      }
      if (evento.quando && (!referencia || evento.quando > referencia)) {
        referencia = evento.quando;
      }
    }

    if (inicio) {
      const ref = referencia || inicio;
      if (agora - ref > LIMIAR_SINAL_MS) {
        tempo += Math.max(0, ref - inicio);
        congeladoEm = ref;
        motivo = ultimaRetomada && ultimaRetomada >= ref
          ? 'retomada-sem-sinal'
          : (temSinal ? 'sinal-antigo' : 'rascunho');
      } else if (ultimaRetomada && ultimaRetomada > (rascunho.salvoEm || 0)) {
        tempo += Math.max(0, agora - inicio);
        congeladoEm = agora;
      } else {
        const ponto = Math.max(rascunho.salvoEm || agora, ref);
        tempo += Math.max(0, ponto - inicio);
        congeladoEm = ponto;
      }
    }

    return { tempoAcumulado: tempo, congeladoEm, motivo, idsAplicados };
  }

  // ---------- Volta pra tela: áudio parado pelo sistema ----------
  function verificarAudioParado() {
    const c = controladorDono();
    const est = estadoDono();
    if (!c || !est || !est.rodando) return;
    const el = audio();
    if (!el || !el.paused) return;
    if (!audioJaTocou || audioFalhou) return;
    const agora = Date.now();
    if (ultimoSinalVida && agora - ultimoSinalVida > LIMIAR_AUDIO_PARADO_MS) {
      const quando = ultimoSinalVida;
      c.pausarEm(quando, 'audio-parado');
      if (typeof Util !== 'undefined' && Util.toast) {
        const hora = new Date(quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        Util.toast(`O sistema parou o áudio com a tela bloqueada, então pausei o cronômetro no último sinal de vida (${hora}). Confira o tempo e ajuste se precisar.`, 'warning');
      }
    } else {
      // Soluço curto: resincroniza o áudio pra o próximo toque não ser
      // "engolido" pelo navegador só pra retomar o áudio.
      tocarAudio();
    }
  }

  function ligarListeners() {
    if (listenersLigados) return;
    listenersLigados = true;
    ligarAudio();
    configurarMediaSession();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        sinalDeVida(true);
        const c = controladorDono();
        if (c && c.aoEsconder) { try { c.aoEsconder(); } catch (e) { /* ignora */ } }
      } else if (document.visibilityState === 'visible') {
        reconciliarEventos().then(verificarAudioParado);
      }
    });
    window.addEventListener('pagehide', () => {
      sinalDeVida(true);
      const c = controladorDono();
      if (c && c.aoEsconder) { try { c.aoEsconder(); } catch (e) { /* ignora */ } }
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        const dados = e.data || {};
        if (dados.tipo === 'calixteca-cronometro-evento') {
          reconciliarEventos();
        } else if (dados.tipo === 'calixteca-abrir-pagina' && dados.pagina) {
          const nav = document.querySelector(`[data-page="${dados.pagina}"]`);
          if (nav) nav.click();
        }
      });
    }

    // Reconcilia o que tiver ficado guardado de uma vida anterior da página.
    reconciliarEventos();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ligarListeners);
  } else {
    ligarListeners();
  }

  return {
    registrar,
    reivindicar,
    assumirPausado,
    atualizarEstado,
    liberar,
    reconciliarEventos,
    lerEventos,
    apagarEventos,
    calcularRestauracao,
    LIMIAR_SINAL_MS,
    // Exposto só para os testes simulados.
    _internos: {
      estado: () => ({ donoAtivoId, ultimoSinalVida, audioJaTocou }),
      verificarAudioParado,
      sinalDeVida
    }
  };
})();

if (typeof window !== 'undefined') window.CronometroBloqueio = CronometroBloqueio;
