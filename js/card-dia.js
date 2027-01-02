// Card do dia — stories diário da trajetória de leitura (pedido do Eder
// em 01/01/2027; refeito no mesmo dia com pegada de rede social:
// espaço para uma foto ou vídeo que ele tira/insere ("Tem como
// colocar vídeo?", 01/01/2027 à noite), "Dia X de 365" + data,
// livro que está lendo com progresso, citação do dia e "onde eu li"
// discreto numa linhazinha. Sem grade do ano, sem meta, sem números
// soltos). Foto e vídeo ficam só na geração do card — nunca são
// enviados nem salvos no servidor. Com vídeo, além do PNG (um frame)
// dá para baixar/compartilhar o card animado: card estático via
// html2canvas + frames do vídeo recortados na área da mídia, gravado
// com canvas + MediaRecorder, mudo, até 15s (um story). Cartaz 540×960 renderizado em escala 2
// (1080×1920), mesmo pipeline da retrospectiva. Proporção fixa 9:16 —
// conteúdo longo cabe encolhendo fonte/espaçamentos, nunca esticando.
const CardDia = (() => {
  const LARGURA = 540, ALTURA = 960;
  let dadosAtual = null;
  let dataSelecionada = null; // 'YYYY-MM-DD'
  const blocos = { citacao: true, lugar: true };
  const cacheCapasProxy = new Map();
  // Mídia inserida pelo usuário + posição vertical do enquadramento
  // (0 = topo, 100 = base). Não sai do aparelho.
  // foto: { tipo:'foto', dataUrl } · vídeo: { tipo:'video', url,
  // duracao (s, pode ser null), nome } com url de objeto local.
  let midia = null;
  let fotoPosY = 50;
  const DURACAO_MAX_VIDEO = 15; // um story
  let gravandoVideo = false;

  const esc = (v) => Util.escapeHTML(String(v ?? ''));
  const fmt = (n) => (Number(n) || 0).toLocaleString('pt-BR');
  function hojeIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
  }

  function init() {
    const btn = document.getElementById('btn-card-dia');
    if (!btn || btn.dataset.cdLigado) return;
    btn.dataset.cdLigado = '1';
    btn.addEventListener('click', abrir);
    const inputData = document.getElementById('cd-data');
    if (inputData) inputData.addEventListener('change', () => {
      if (!inputData.value) return;
      dataSelecionada = inputData.value > hojeIso() ? hojeIso() : inputData.value;
      inputData.value = dataSelecionada;
      carregar();
    });
    document.querySelectorAll('#modal-card-dia [data-cd-bloco]').forEach((input) => {
      input.addEventListener('change', () => {
        blocos[input.dataset.cdBloco] = input.checked;
        desenhar();
      });
    });
    const inputFoto = document.getElementById('cd-foto-input');
    if (inputFoto) inputFoto.addEventListener('change', async () => {
      const arquivo = inputFoto.files && inputFoto.files[0];
      inputFoto.value = '';
      if (!arquivo) return;
      try {
        if ((arquivo.type || '').startsWith('video/')) {
          midia = await prepararVideo(arquivo);
        } else {
          liberarMidia();
          midia = { tipo: 'foto', dataUrl: await prepararFoto(arquivo) };
        }
        fotoPosY = 50;
        const slider = document.getElementById('cd-foto-posicao');
        if (slider) slider.value = '50';
        atualizarControlesFoto();
        desenhar();
      } catch (e) {
        console.error(e);
        Util.toast('Não consegui usar esse arquivo. Tente outra foto ou vídeo.', 'warning');
      }
    });
    const removerFoto = document.getElementById('cd-foto-remover');
    if (removerFoto) removerFoto.addEventListener('click', () => {
      liberarMidia();
      midia = null;
      atualizarControlesFoto();
      desenhar();
    });
    const slider = document.getElementById('cd-foto-posicao');
    if (slider) slider.addEventListener('input', () => {
      fotoPosY = Number(slider.value) || 50;
      // Ajuste ao vivo sem redesenhar tudo: só muda o enquadramento.
      document.querySelectorAll('#cd-previa .cd-foto img, #cd-previa .cd-foto video').forEach((el) => {
        el.style.objectPosition = '50% ' + fotoPosY + '%';
      });
    });
    const baixar = document.getElementById('btn-baixar-card-dia');
    if (baixar) baixar.addEventListener('click', () => gerarImagem('baixar'));
    const compartilhar = document.getElementById('btn-compartilhar-card-dia');
    if (compartilhar) compartilhar.addEventListener('click', () => gerarImagem('compartilhar'));
    const baixarVideo = document.getElementById('btn-baixar-video-card-dia');
    if (baixarVideo) baixarVideo.addEventListener('click', () => gerarVideo('baixar'));
    const compartilharVideo = document.getElementById('btn-compartilhar-video-card-dia');
    if (compartilharVideo) compartilharVideo.addEventListener('click', () => gerarVideo('compartilhar'));
    window.addEventListener('resize', ajustarPrevia);
  }

  function liberarMidia() {
    if (midia && midia.tipo === 'video' && midia.url) {
      try { URL.revokeObjectURL(midia.url); } catch (e) { /* já liberada */ }
    }
  }

  function atualizarControlesFoto() {
    const comMidia = !!midia;
    const ehVideo = !!(midia && midia.tipo === 'video');
    const rotulo = document.getElementById('cd-foto-rotulo');
    if (rotulo) rotulo.textContent = comMidia
      ? (ehVideo ? 'Trocar vídeo' : 'Trocar foto')
      : 'Adicionar foto ou vídeo';
    const remover = document.getElementById('cd-foto-remover');
    if (remover) remover.classList.toggle('d-none', !comMidia);
    const posicao = document.getElementById('cd-foto-posicao-campo');
    if (posicao) posicao.classList.toggle('d-none', !comMidia);
    ['btn-baixar-video-card-dia', 'btn-compartilhar-video-card-dia'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.classList.toggle('d-none', !ehVideo);
    });
    const info = document.getElementById('cd-midia-info');
    if (info) {
      let texto = '';
      if (ehVideo) {
        const dur = midia.duracao;
        if (dur && dur > DURACAO_MAX_VIDEO) {
          texto = 'Vídeo de ' + Math.round(dur) + 's: o card animado usa os primeiros ' +
            DURACAO_MAX_VIDEO + 's (um story) e sai mudo.';
        } else if (dur) {
          texto = 'Vídeo de ' + Math.max(1, Math.round(dur)) +
            's: o card animado sai com essa duração, mudo.';
        } else {
          texto = 'O card animado sai mudo, com até ' + DURACAO_MAX_VIDEO + 's.';
        }
      }
      info.textContent = texto;
      info.classList.toggle('d-none', !texto);
    }
    definirBotoes(!!dadosAtual);
  }

  // Vídeo escolhido/tirado no celular: guarda só a url de objeto local
  // e lê a duração dos metadados. Nada é enviado a servidor algum.
  async function prepararVideo(arquivo) {
    liberarMidia();
    const url = URL.createObjectURL(arquivo);
    const duracao = await new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'metadata';
      let pronto = false;
      const terminar = (valor) => { if (!pronto) { pronto = true; resolve(valor); } };
      v.onloadedmetadata = () => {
        if (isFinite(v.duration) && v.duration > 0) terminar(v.duration);
        else {
          // Alguns WebM gravados no aparelho vêm com duração infinita:
          // pular para o fim força o navegador a calculá-la.
          v.ontimeupdate = () => {
            v.ontimeupdate = null;
            terminar(isFinite(v.duration) && v.duration > 0 ? v.duration : null);
          };
          try { v.currentTime = Number.MAX_SAFE_INTEGER; } catch (e) { terminar(null); }
          setTimeout(() => terminar(null), 2500);
        }
      };
      v.onerror = () => terminar(null);
      setTimeout(() => terminar(null), 4000);
      v.src = url;
    });
    return { tipo: 'video', url, duracao, nome: arquivo.name || 'video' };
  }

  // Reduz a foto no próprio aparelho (lado maior ≤ 1440px, JPEG) para
  // o html2canvas não engasgar com foto de câmera de vários MB, já
  // respeitando a orientação EXIF. Nada é enviado a servidor algum.
  async function prepararFoto(arquivo) {
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
    } catch (e) { bitmap = null; }
    if (!bitmap) {
      bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(arquivo);
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = (err) => { URL.revokeObjectURL(url); reject(err); };
        img.src = url;
      });
    }
    const larguraOriginal = bitmap.width, alturaOriginal = bitmap.height;
    const escala = Math.min(1, 1440 / Math.max(larguraOriginal, alturaOriginal));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(larguraOriginal * escala));
    canvas.height = Math.max(1, Math.round(alturaOriginal * escala));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.88);
  }

  function abrir() {
    const modalEl = document.getElementById('modal-card-dia');
    if (!modalEl) return;
    dataSelecionada = hojeIso();
    const inputData = document.getElementById('cd-data');
    if (inputData) { inputData.max = hojeIso(); inputData.value = dataSelecionada; }
    atualizarControlesFoto();
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
    carregar();
  }

  async function carregar() {
    const corpo = document.getElementById('card-dia-corpo');
    if (corpo) corpo.innerHTML = '<div class="cd-carregando"><span class="spinner-border spinner-border-sm me-2"></span>Montando o card do dia…</div>';
    definirBotoes(false);
    try {
      const dados = await API.enviar({ acao: 'cardDia', data: dataSelecionada });
      if (!dados || dados.erro) throw new Error((dados && dados.erro) || 'Sem dados.');
      dadosAtual = dados;
      desenhar();
    } catch (e) {
      console.error(e);
      if (corpo) corpo.innerHTML = '<div class="cd-carregando">Não consegui montar o card. Tente de novo.</div>';
    }
  }

  function dataExtenso(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    const texto = new Date(a, m - 1, d).toLocaleDateString('pt-BR',
      { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  // opcoes.previa: placeholder do espaço da mídia só na prévia do
  // modal, nunca no arquivo. opcoes.frameDataUrl: frame do vídeo para
  // o PNG e para a base estática do card animado.
  function cartaoHtml(d, opcoes) {
    const previa = !!(opcoes && opcoes.previa);
    const principal = d.livrosDia[0] || null;
    const outros = d.livrosDia.slice(1);

    const ondeLi = (blocos.lugar && d.lugares.length)
      ? `<div class="cd-onde-li">📍 ${esc(d.lugares.map((l) => l.nome).join(' · '))}</div>`
      : '';

    let fotoHtml = '';
    const frame = opcoes && opcoes.frameDataUrl;
    if (frame) {
      fotoHtml = `<div class="cd-foto"><img src="${frame}" alt="" style="object-position:50% ${fotoPosY}%"></div>`;
    } else if (midia && midia.tipo === 'foto') {
      fotoHtml = `<div class="cd-foto"><img src="${midia.dataUrl}" alt="" style="object-position:50% ${fotoPosY}%"></div>`;
    } else if (midia && midia.tipo === 'video' && previa) {
      fotoHtml = `<div class="cd-foto"><video src="${midia.url}" autoplay muted loop playsinline style="object-position:50% ${fotoPosY}%"></video></div>`;
    } else if (midia && midia.tipo === 'video') {
      // Base estática sem frame: área vazia, os frames entram por cima.
      fotoHtml = '<div class="cd-foto"></div>';
    } else if (previa) {
      fotoHtml = '<div class="cd-foto cd-foto-vazia"><span>📷<br>Espaço para a sua foto ou vídeo<br><small>Toque em “Adicionar foto ou vídeo” aqui em cima</small></span></div>';
    }

    let livroHtml;
    if (!principal) {
      livroHtml = '<div class="cd-bloco cd-sem-leitura-bloco">' +
        '<div class="cd-sem-leitura">Hoje não li nada.<br><span>Amanhã a gente recomeça.</span></div></div>';
    } else {
      const capa = principal.capa
        ? `<div class="cd-capa"><img src="${esc(principal.capa)}" alt="" crossorigin="anonymous"></div>`
        : `<div class="cd-capa cd-capa-sem-imagem">${esc(principal.titulo)}</div>`;
      let progressoHtml = '';
      if (principal.progresso !== null && principal.totalPaginas) {
        progressoHtml =
          `<div class="cd-progresso-trilho"><div class="cd-progresso-preenchimento" style="width:${principal.progresso}%"></div></div>` +
          `<div class="cd-progresso-texto"><span>página ${fmt(principal.paginaAtual)} de ${fmt(principal.totalPaginas)}</span>` +
          `<span class="cd-progresso-pct">${principal.progresso}%</span></div>`;
      } else if (principal.paginaAtual) {
        progressoHtml = `<div class="cd-progresso-texto"><span>página ${fmt(principal.paginaAtual)}</span></div>`;
      }
      const outrosHtml = outros.length
        ? `<div class="cd-outros-livros">+ também li: ${esc(outros.map((l) => l.titulo).join(' · '))}</div>`
        : '';
      livroHtml = '<div class="cd-bloco cd-livro-bloco">' +
        `<div class="cd-livro">${capa}<div class="cd-livro-info">` +
        '<div class="cd-bloco-titulo">Estou lendo</div>' +
        `<div class="cd-livro-titulo">${esc(principal.titulo)}</div>` +
        (principal.autor ? `<div class="cd-livro-autor">${esc(principal.autor)}</div>` : '') +
        '</div></div>' + progressoHtml + outrosHtml + '</div>';
    }

    let citacaoHtml = '';
    if (blocos.citacao && d.citacao && d.citacao.trecho) {
      const fonte = [d.citacao.livroTitulo, d.citacao.autor].filter(Boolean).join(' — ') +
        (d.citacao.pagina ? `, p. ${d.citacao.pagina}` : '');
      citacaoHtml = '<div class="cd-bloco cd-citacao-bloco">' +
        `<p class="cd-citacao-texto">“${esc(d.citacao.trecho)}”</p>` +
        (fonte ? `<div class="cd-citacao-fonte">${esc(fonte)}</div>` : '') + '</div>';
    }

    return `<div class="cd-cartao${midia ? ' cd-com-foto' : ' cd-sem-foto'}">
      <div class="cd-cabecalho">
        <h2 class="cd-dia">Dia ${fmt(d.diaDoAno)} de ${fmt(d.totalDiasAno)}</h2>
        <div class="cd-data">${esc(dataExtenso(d.data))}</div>
        ${ondeLi}
      </div>
      ${fotoHtml}
      ${livroHtml}
      ${citacaoHtml}
      <div class="cd-rodape"><img class="cd-rodape-icone" src="${esc((document.querySelector('[data-app-logo]') || {}).src || 'img/icons/icon-128x128.png')}" alt="${esc(d.marca || 'calixteca')}"></div>
    </div>`;
  }

  // Cabe encolhendo: reduz --cd-escala até o conteúdo caber nos 960px.
  // A foto é flexível (encolhe primeiro); o cartão nunca muda de tamanho.
  function ajustarParaCaber(cartao) {
    if (!cartao) return;
    let escala = 1;
    cartao.style.setProperty('--cd-escala', '1');
    while (escala > 0.45 && cartao.scrollHeight > ALTURA + 1) {
      escala = Math.round((escala - 0.03) * 100) / 100;
      cartao.style.setProperty('--cd-escala', String(escala));
    }
  }

  function desenhar() {
    const corpo = document.getElementById('card-dia-corpo');
    if (!corpo || !dadosAtual) return;
    corpo.innerHTML =
      '<div class="cd-previa" id="cd-previa"><div class="cd-previa-escala" id="cd-previa-escala">' +
      cartaoHtml(dadosAtual, { previa: true }) + '</div></div>' +
      '<p class="cd-ajuda">' + (midia && midia.tipo === 'video'
        ? 'Imagem ou vídeo em 1080×1920, prontos para os Stories. O vídeo sai mudo e fica só no seu aparelho.'
        : 'Imagem em 1080×1920, pronta para os Stories. A foto fica só no seu aparelho.') + '</p>';
    ajustarParaCaber(corpo.querySelector('.cd-cartao'));
    requestAnimationFrame(ajustarPrevia);
    definirBotoes(true);
  }

  function ajustarPrevia() {
    const previa = document.getElementById('cd-previa');
    const escalaEl = document.getElementById('cd-previa-escala');
    if (!previa || !escalaEl) return;
    const escala = Math.min(1, (previa.clientWidth || LARGURA) / LARGURA);
    escalaEl.style.width = LARGURA + 'px';
    escalaEl.style.height = ALTURA + 'px';
    escalaEl.style.transform = 'scale(' + escala + ')';
    previa.style.height = Math.round(ALTURA * escala) + 'px';
  }

  function definirBotoes(ativo) {
    ['btn-baixar-card-dia', 'btn-compartilhar-card-dia'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = !ativo || gravandoVideo;
    });
    const ehVideo = !!(midia && midia.tipo === 'video');
    ['btn-baixar-video-card-dia', 'btn-compartilhar-video-card-dia'].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = !ativo || !ehVideo || gravandoVideo;
    });
  }

  // Mesmo cuidado da retrospectiva: capa sem CORS mancha o canvas, então
  // troca pelo dataUrl do proxy; se falhar, vira bloco com o título.
  // A foto do usuário já é dataUrl local e não passa por aqui.
  async function prepararCapas(clone) {
    const imagens = Array.from(clone.querySelectorAll('.cd-capa img'));
    const urls = [...new Set(imagens.map((img) => img.getAttribute('src')).filter((u) => u && u.startsWith('http')))];
    let indice = 0;
    async function trabalhador() {
      while (indice < urls.length) {
        const url = urls[indice++];
        if (!cacheCapasProxy.has(url)) {
          try {
            const resp = await API.enviar({ acao: 'proxyImage', url });
            cacheCapasProxy.set(url, resp && resp.dataUrl ? resp.dataUrl : null);
          } catch (e) { cacheCapasProxy.set(url, null); }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, urls.length) }, trabalhador));
    imagens.forEach((img) => {
      const dataUrl = cacheCapasProxy.get(img.getAttribute('src'));
      if (dataUrl) { img.removeAttribute('crossorigin'); img.src = dataUrl; }
      else if ((img.getAttribute('src') || '').startsWith('http')) {
        img.parentNode.classList.add('cd-capa-sem-imagem');
        img.parentNode.textContent = img.alt || '';
        img.remove();
      }
    });
    await Promise.all(Array.from(clone.querySelectorAll('img')).map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.onload = resolve; img.onerror = resolve;
        setTimeout(resolve, 3000);
      });
    }));
  }

  // Frame atual do vídeo (o da prévia, se estiver tocando) como imagem,
  // para o PNG sair com o momento que ele está vendo.
  async function capturarFrameVideo() {
    if (!midia || midia.tipo !== 'video') return null;
    let v = document.querySelector('#cd-previa .cd-foto video');
    let temporario = false;
    if (!v || !v.videoWidth) {
      v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.src = midia.url;
      temporario = true;
      await new Promise((resolve) => {
        v.onloadeddata = resolve; v.onerror = resolve;
        setTimeout(resolve, 4000);
      });
      try { v.currentTime = Math.min(0.1, (midia.duracao || 1) / 2); } catch (e) { /* fica no início */ }
      await new Promise((resolve) => {
        v.onseeked = resolve; setTimeout(resolve, 1500);
      });
    }
    if (!v.videoWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext('2d').drawImage(v, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.9);
  }

  async function gerarImagem(modo) {
    if (!dadosAtual) return;
    if (typeof html2canvas === 'undefined') {
      Util.toast('Biblioteca de imagem não carregada. Tente recarregar a página.', 'warning');
      return;
    }
    const botao = document.getElementById(modo === 'compartilhar'
      ? 'btn-compartilhar-card-dia' : 'btn-baixar-card-dia');
    const textoOriginal = botao ? botao.innerHTML : '';
    definirBotoes(false);
    if (botao) botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Gerando...';
    const palco = document.createElement('div');
    palco.className = 'cd-palco';
    const frame = (midia && midia.tipo === 'video')
      ? await capturarFrameVideo().catch(() => null) : null;
    palco.innerHTML = cartaoHtml(dadosAtual, { frameDataUrl: frame }); // sem placeholder: arquivo limpo
    document.body.appendChild(palco);
    try {
      const clone = palco.querySelector('.cd-cartao');
      await prepararCapas(clone);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      ajustarParaCaber(clone);
      const canvas = await html2canvas(clone, {
        backgroundColor: null, scale: 2, useCORS: true, allowTaint: false,
        width: LARGURA, height: ALTURA, windowWidth: LARGURA, windowHeight: ALTURA
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Não foi possível gerar a imagem.');
      const nomeArquivo = 'card-do-dia-' + dadosAtual.data + '.png';
      const arquivo = new File([blob], nomeArquivo, { type: 'image/png' });
      if (modo === 'compartilhar' && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], title: 'Dia ' + dadosAtual.diaDoAno + ' de ' + dadosAtual.totalDiasAno });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = nomeArquivo; a.click();
        URL.revokeObjectURL(url);
        Util.toast(modo === 'compartilhar'
          ? 'Compartilhamento não disponível aqui — imagem baixada.'
          : 'Imagem baixada!', 'success');
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.error(e);
      Util.toast('Erro ao gerar imagem.', 'danger');
    } finally {
      palco.remove();
      if (botao) botao.innerHTML = textoOriginal;
      definirBotoes(!!dadosAtual);
    }
  }

  // ---------- Card animado (vídeo) ----------
  // Base estática do card (html2canvas, área da mídia vazia) + frames
  // do vídeo do usuário recortados nessa área, gravados com canvas +
  // MediaRecorder. Mudo sempre: é um story de leitura e o áudio do
  // ambiente raramente ajuda; sem toggle para não prometer o que o
  // navegador pode não entregar. Duração: a do vídeo, limitada a 15s
  // (um story); vídeo mais curto sai com a própria duração, sem
  // esticar em loop artificial.
  function formatoVideoCard() {
    if (typeof Retrospectiva !== 'undefined' && Retrospectiva._video &&
        Retrospectiva._video.escolherMimeVideo &&
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported) {
      return Retrospectiva._video.escolherMimeVideo((m) => MediaRecorder.isTypeSupported(m));
    }
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return null;
    const candidatos = [
      { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extensao: 'mp4' },
      { mime: 'video/mp4', extensao: 'mp4' },
      { mime: 'video/webm;codecs=vp9', extensao: 'webm' },
      { mime: 'video/webm', extensao: 'webm' }
    ];
    return candidatos.find((c) => {
      try { return !!MediaRecorder.isTypeSupported(c.mime); } catch (e) { return false; }
    }) || null;
  }

  function desenharVideoCover(ctx, v, x, y, largura, altura, posY) {
    const escala = Math.max(largura / v.videoWidth, altura / v.videoHeight);
    const dw = v.videoWidth * escala, dh = v.videoHeight * escala;
    const dx = x + (largura - dw) / 2;
    const dy = y + (altura - dh) * (posY / 100);
    ctx.save();
    ctx.beginPath();
    const r = 36; // 18px do cartaz em escala 2
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + largura, y, x + largura, y + altura, r);
    ctx.arcTo(x + largura, y + altura, x, y + altura, r);
    ctx.arcTo(x, y + altura, x, y, r);
    ctx.arcTo(x, y, x + largura, y, r);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(v, dx, dy, dw, dh);
    ctx.restore();
  }

  async function gerarVideo(modo) {
    if (!dadosAtual || !midia || midia.tipo !== 'video' || gravandoVideo) return;
    if (typeof html2canvas === 'undefined') {
      Util.toast('Biblioteca de imagem não carregada. Tente recarregar a página.', 'warning');
      return;
    }
    const formato = formatoVideoCard();
    const testeCanvas = document.createElement('canvas');
    if (!formato || !testeCanvas.captureStream) {
      Util.toast('Este navegador não grava vídeo aqui. Baixe a imagem do card.', 'warning');
      return;
    }
    const duracao = Math.min(midia.duracao || DURACAO_MAX_VIDEO, DURACAO_MAX_VIDEO);
    const botao = document.getElementById(modo === 'compartilhar'
      ? 'btn-compartilhar-video-card-dia' : 'btn-baixar-video-card-dia');
    const textoOriginal = botao ? botao.innerHTML : '';
    gravandoVideo = true;
    definirBotoes(true);
    const progresso = (texto) => {
      if (botao) botao.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> ' + texto;
    };
    progresso('Preparando…');
    const palco = document.createElement('div');
    palco.className = 'cd-palco';
    palco.innerHTML = cartaoHtml(dadosAtual); // área da mídia vazia
    document.body.appendChild(palco);
    let cancelado = false;
    const aoOcultar = () => { if (document.hidden) cancelado = true; };
    document.addEventListener('visibilitychange', aoOcultar);
    try {
      const clone = palco.querySelector('.cd-cartao');
      await prepararCapas(clone);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      ajustarParaCaber(clone);
      const areaMidia = clone.querySelector('.cd-foto');
      const retCartao = clone.getBoundingClientRect();
      const retMidia = areaMidia.getBoundingClientRect();
      const retangulo = {
        x: (retMidia.left - retCartao.left) * 2,
        y: (retMidia.top - retCartao.top) * 2,
        largura: retMidia.width * 2,
        altura: retMidia.height * 2
      };
      const base = await html2canvas(clone, {
        backgroundColor: null, scale: 2, useCORS: true, allowTaint: false,
        width: LARGURA, height: ALTURA, windowWidth: LARGURA, windowHeight: ALTURA
      });
      palco.remove();

      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.src = midia.url;
      await new Promise((resolve, reject) => {
        v.onloadeddata = resolve;
        v.onerror = () => reject(new Error('Não consegui ler o vídeo.'));
        setTimeout(() => reject(new Error('Não consegui ler o vídeo.')), 8000);
      });

      const canvas = document.createElement('canvas');
      canvas.width = LARGURA * 2; canvas.height = ALTURA * 2;
      const ctx = canvas.getContext('2d');
      const desenharQuadro = () => {
        ctx.drawImage(base, 0, 0);
        if (v.videoWidth) {
          desenharVideoCover(ctx, v, retangulo.x, retangulo.y,
            retangulo.largura, retangulo.altura, fotoPosY);
        }
      };
      desenharQuadro();

      const stream = canvas.captureStream(30);
      const gravador = new MediaRecorder(stream, {
        mimeType: formato.mime, videoBitsPerSecond: 8000000
      });
      const pedacos = [];
      gravador.ondataavailable = (e) => { if (e.data && e.data.size) pedacos.push(e.data); };
      const gravacao = new Promise((resolve, reject) => {
        gravador.onstop = resolve;
        gravador.onerror = () => reject(new Error('Erro ao gravar o vídeo.'));
      });

      v.currentTime = 0;
      await v.play();
      const inicio = performance.now();
      gravador.start(250);
      await new Promise((resolve) => {
        const passo = () => {
          const decorrido = (performance.now() - inicio) / 1000;
          desenharQuadro();
          progresso('Gravando ' + Math.min(duracao, decorrido).toFixed(0) +
            's de ' + Math.ceil(duracao) + 's… deixe esta tela aberta');
          if (cancelado || decorrido >= duracao || v.ended) { resolve(); return; }
          requestAnimationFrame(passo);
        };
        requestAnimationFrame(passo);
      });
      const segundosGravados = (performance.now() - inicio) / 1000;
      try { v.pause(); } catch (e) { /* já pausado */ }
      if (gravador.state !== 'inactive') gravador.stop();
      await gravacao;

      if (cancelado) {
        Util.toast('Geração do vídeo cancelada porque a tela foi ocultada. ' +
          'Deixe esta tela aberta e tente de novo.', 'warning');
        return;
      }
      // Nunca entregar arquivo parcial em silêncio.
      if (segundosGravados < duracao - 1.5) {
        Util.toast('A geração foi interrompida no meio e o vídeo sairia incompleto. ' +
          'Deixe esta tela aberta e tente de novo.', 'warning');
        return;
      }
      const tipo = formato.mime.split(';')[0];
      let blob = new Blob(pedacos, { type: tipo });
      if (typeof Retrospectiva !== 'undefined' && Retrospectiva._video &&
          Retrospectiva._video.corrigirDuracaoVideo) {
        blob = await Retrospectiva._video.corrigirDuracaoVideo(blob, formato, duracao);
      }
      if (!blob.size) throw new Error('Erro ao gerar o vídeo.');
      const nomeArquivo = 'card-do-dia-' + dadosAtual.data + '.' + formato.extensao;
      const arquivo = new File([blob], nomeArquivo, { type: tipo });
      const avisoWebm = formato.extensao === 'webm'
        ? ' Saiu em WebM porque este navegador não grava MP4 — se o Instagram recusar, baixe a imagem.'
        : '';
      if (modo === 'compartilhar' && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], title: 'Dia ' + dadosAtual.diaDoAno + ' de ' + dadosAtual.totalDiasAno });
        if (avisoWebm) Util.toast('Vídeo compartilhado.' + avisoWebm, 'warning');
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = nomeArquivo; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        Util.toast((modo === 'compartilhar'
          ? 'Compartilhamento não disponível aqui — vídeo baixado.'
          : 'Vídeo baixado!') + avisoWebm, avisoWebm ? 'warning' : 'success');
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.error(e);
      Util.toast((e && e.message) || 'Erro ao gerar o vídeo. Baixe a imagem do card.', 'danger');
    } finally {
      document.removeEventListener('visibilitychange', aoOcultar);
      palco.remove();
      gravandoVideo = false;
      if (botao) botao.innerHTML = textoOriginal;
      definirBotoes(!!dadosAtual);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    init, _cartaoHtml: cartaoHtml, _ajustarParaCaber: ajustarParaCaber,
    _definirFoto: (dataUrl, posY) => { midia = dataUrl ? { tipo: 'foto', dataUrl } : null; if (posY !== undefined) fotoPosY = posY; },
    _definirVideo: (url, duracao, posY) => { midia = url ? { tipo: 'video', url, duracao: duracao || null } : null; if (posY !== undefined) fotoPosY = posY; atualizarControlesFoto(); },
    _gerarVideo: gerarVideo, _gerarImagem: gerarImagem,
    _definirDados: (dados) => { dadosAtual = dados; }
  };
})();
