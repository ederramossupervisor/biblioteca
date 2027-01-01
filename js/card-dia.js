// Card do dia — stories diário da trajetória de leitura (pedido do Eder
// em 01/01/2027; refeito no mesmo dia com pegada de rede social:
// espaço para uma foto que ele tira/insere, "Dia X de 365" + data,
// livro que está lendo com progresso, citação do dia e "onde eu li"
// discreto numa linhazinha. Sem grade do ano, sem meta, sem números
// soltos). A foto fica só na geração do card — nunca é enviada nem
// salva no servidor. Cartaz 540×960 renderizado em escala 2
// (1080×1920), mesmo pipeline da retrospectiva. Proporção fixa 9:16 —
// conteúdo longo cabe encolhendo fonte/espaçamentos, nunca esticando.
const CardDia = (() => {
  const LARGURA = 540, ALTURA = 960;
  let dadosAtual = null;
  let dataSelecionada = null; // 'YYYY-MM-DD'
  const blocos = { citacao: true, lugar: true };
  const cacheCapasProxy = new Map();
  // Foto inserida pelo usuário: dataUrl local + posição vertical do
  // enquadramento (0 = topo, 100 = base). Não sai do aparelho.
  let foto = null; // { dataUrl }
  let fotoPosY = 50;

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
        foto = { dataUrl: await prepararFoto(arquivo) };
        fotoPosY = 50;
        const slider = document.getElementById('cd-foto-posicao');
        if (slider) slider.value = '50';
        atualizarControlesFoto();
        desenhar();
      } catch (e) {
        console.error(e);
        Util.toast('Não consegui usar essa foto. Tente outra imagem.', 'warning');
      }
    });
    const removerFoto = document.getElementById('cd-foto-remover');
    if (removerFoto) removerFoto.addEventListener('click', () => {
      foto = null;
      atualizarControlesFoto();
      desenhar();
    });
    const slider = document.getElementById('cd-foto-posicao');
    if (slider) slider.addEventListener('input', () => {
      fotoPosY = Number(slider.value) || 50;
      // Ajuste ao vivo sem redesenhar tudo: só muda o enquadramento.
      document.querySelectorAll('#cd-previa .cd-foto img').forEach((img) => {
        img.style.objectPosition = '50% ' + fotoPosY + '%';
      });
    });
    const baixar = document.getElementById('btn-baixar-card-dia');
    if (baixar) baixar.addEventListener('click', () => gerarImagem('baixar'));
    const compartilhar = document.getElementById('btn-compartilhar-card-dia');
    if (compartilhar) compartilhar.addEventListener('click', () => gerarImagem('compartilhar'));
    window.addEventListener('resize', ajustarPrevia);
  }

  function atualizarControlesFoto() {
    const comFoto = !!foto;
    const rotulo = document.getElementById('cd-foto-rotulo');
    if (rotulo) rotulo.textContent = comFoto ? 'Trocar foto' : 'Adicionar foto';
    const remover = document.getElementById('cd-foto-remover');
    if (remover) remover.classList.toggle('d-none', !comFoto);
    const posicao = document.getElementById('cd-foto-posicao-campo');
    if (posicao) posicao.classList.toggle('d-none', !comFoto);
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

  // opcoes.previa: placeholder do espaço da foto só na prévia do modal,
  // nunca no arquivo baixado/compartilhado.
  function cartaoHtml(d, opcoes) {
    const previa = !!(opcoes && opcoes.previa);
    const principal = d.livrosDia[0] || null;
    const outros = d.livrosDia.slice(1);

    const ondeLi = (blocos.lugar && d.lugares.length)
      ? `<div class="cd-onde-li">📍 ${esc(d.lugares.map((l) => l.nome).join(' · '))}</div>`
      : '';

    let fotoHtml = '';
    if (foto) {
      fotoHtml = `<div class="cd-foto"><img src="${foto.dataUrl}" alt="" style="object-position:50% ${fotoPosY}%"></div>`;
    } else if (previa) {
      fotoHtml = '<div class="cd-foto cd-foto-vazia"><span>📷<br>Espaço para a sua foto<br><small>Toque em “Adicionar foto” aqui em cima</small></span></div>';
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

    return `<div class="cd-cartao${foto ? ' cd-com-foto' : ' cd-sem-foto'}">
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
      '<p class="cd-ajuda">Imagem em 1080×1920, pronta para os Stories. A foto fica só no seu aparelho.</p>';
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
      if (b) b.disabled = !ativo;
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
    palco.innerHTML = cartaoHtml(dadosAtual); // sem placeholder: arquivo limpo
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    init, _cartaoHtml: cartaoHtml, _ajustarParaCaber: ajustarParaCaber,
    _definirFoto: (dataUrl, posY) => { foto = dataUrl ? { dataUrl } : null; if (posY !== undefined) fotoPosY = posY; }
  };
})();
