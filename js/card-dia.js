// Card do dia — stories diário da trajetória de leitura (pedido do Eder
// em 01/01/2027: "dia 1 de 365, o que eu fiz naquele dia", com todos os
// blocos: diário de bordo, citação do dia, progresso do livro, grade dos
// 365 dias, meta do dia e onde leu). Cartaz 540×960 renderizado em
// escala 2 (1080×1920), mesmo pipeline da retrospectiva: a prévia no
// modal é o mesmo cartaz reduzido e o arquivo sai dele, então prévia e
// arquivo são idênticos. Proporção fixa 9:16 — conteúdo longo cabe
// encolhendo fonte/espaçamentos/capas, nunca esticando o cartão.
const CardDia = (() => {
  const LARGURA = 540, ALTURA = 960;
  let dadosAtual = null;
  let dataSelecionada = null; // 'YYYY-MM-DD'
  const blocos = { citacao: true, progresso: true, meta: true, lugar: true, grade: true };
  const cacheCapasProxy = new Map();
  let salvandoMeta = null;

  const esc = (v) => Util.escapeHTML(String(v ?? ''));
  const fmt = (n) => (Number(n) || 0).toLocaleString('pt-BR');
  function hojeIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmtMinutos(min) {
    min = Math.round(Number(min) || 0);
    if (min < 60) return min + ' min';
    const h = Math.floor(min / 60), m = min % 60;
    return m ? h + 'h' + String(m).padStart(2, '0') : h + 'h';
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
    ['cd-meta-paginas', 'cd-meta-minutos'].forEach((id) => {
      const input = document.getElementById(id);
      if (input) input.addEventListener('change', salvarMeta);
    });
    const baixar = document.getElementById('btn-baixar-card-dia');
    if (baixar) baixar.addEventListener('click', () => gerarImagem('baixar'));
    const compartilhar = document.getElementById('btn-compartilhar-card-dia');
    if (compartilhar) compartilhar.addEventListener('click', () => gerarImagem('compartilhar'));
    window.addEventListener('resize', ajustarPrevia);
  }

  function abrir() {
    const modalEl = document.getElementById('modal-card-dia');
    if (!modalEl) return;
    dataSelecionada = hojeIso();
    const inputData = document.getElementById('cd-data');
    if (inputData) { inputData.max = hojeIso(); inputData.value = dataSelecionada; }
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
      const metaPag = document.getElementById('cd-meta-paginas');
      const metaMin = document.getElementById('cd-meta-minutos');
      if (metaPag) metaPag.value = dados.meta.paginas;
      if (metaMin) metaMin.value = dados.meta.minutos;
      desenhar();
    } catch (e) {
      console.error(e);
      if (corpo) corpo.innerHTML = '<div class="cd-carregando">Não consegui montar o card. Tente de novo.</div>';
    }
  }

  // Meta diária: salva em `configuracoes` (saveConfig), na conta do
  // próprio usuário. Salva ao sair do campo; indicador discreto.
  async function salvarMeta() {
    if (!dadosAtual || salvandoMeta) return;
    const paginas = Math.max(0, Number(document.getElementById('cd-meta-paginas')?.value) || 0);
    const minutos = Math.max(0, Number(document.getElementById('cd-meta-minutos')?.value) || 0);
    const aviso = document.getElementById('cd-meta-aviso');
    salvandoMeta = (async () => {
      try {
        await API.enviar({ acao: 'saveConfig', chave: 'cardDiaMetaPaginas', valor: String(paginas) });
        await API.enviar({ acao: 'saveConfig', chave: 'cardDiaMetaMinutos', valor: String(minutos) });
        dadosAtual.meta = { paginas, minutos };
        if (aviso) aviso.textContent = 'Meta salva ✓';
        desenhar();
      } catch (e) {
        console.error(e);
        if (aviso) aviso.textContent = 'Não salvou — tente de novo.';
      } finally {
        salvandoMeta = null;
        setTimeout(() => { if (aviso) aviso.textContent = ''; }, 3000);
      }
    })();
    return salvandoMeta;
  }

  function dataExtenso(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    const texto = new Date(a, m - 1, d).toLocaleDateString('pt-BR',
      { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  function cartaoHtml(d) {
    const principal = d.livrosDia[0] || null;
    const numeros = [
      { valor: fmt(d.paginasDia), rotulo: d.paginasDia === 1 ? 'página hoje' : 'páginas hoje' },
      { valor: fmtMinutos(d.minutosDia), rotulo: 'de leitura' },
      { valor: fmt(d.sequencia), rotulo: d.sequencia === 1 ? 'dia de sequência' : 'dias de sequência' },
      { valor: fmt(d.paginasAno), rotulo: 'páginas no ano' }
    ].map((n) => `<div class="cd-numero"><div class="cd-numero-valor">${esc(n.valor)}</div>` +
      `<div class="cd-numero-rotulo">${esc(n.rotulo)}</div></div>`).join('');

    let livrosHtml;
    if (!d.leuNoDia) {
      const quebrada = d.sequenciaAnterior > 1
        ? ` A sequência de ${fmt(d.sequenciaAnterior)} dias quebrou — amanhã recomeça.`
        : ' Amanhã a gente recomeça.';
      livrosHtml = `<div class="cd-bloco"><div class="cd-sem-leitura">Hoje não li nada.${esc(quebrada)}</div></div>`;
    } else {
      livrosHtml = '<div class="cd-bloco"><div class="cd-bloco-titulo">O que eu li hoje</div>' +
        d.livrosDia.map((l) => {
          const capa = l.capa
            ? `<div class="cd-capa"><img src="${esc(l.capa)}" alt="" crossorigin="anonymous"></div>`
            : `<div class="cd-capa cd-capa-sem-imagem">${esc(l.titulo)}</div>`;
          const parou = l.totalPaginas
            ? ` · parei na página ${fmt(l.paginaAtual)} de ${fmt(l.totalPaginas)}`
            : (l.paginaAtual ? ` · parei na página ${fmt(l.paginaAtual)}` : '');
          return `<div class="cd-livro">${capa}<div class="cd-livro-info">` +
            `<div class="cd-livro-titulo">${esc(l.titulo)}</div>` +
            (l.autor ? `<div class="cd-livro-autor">${esc(l.autor)}</div>` : '') +
            `<div class="cd-livro-detalhe">${fmt(l.paginas)} ${l.paginas === 1 ? 'página' : 'páginas'} · ${esc(fmtMinutos(l.minutos))}${esc(parou)}</div>` +
            '</div></div>';
        }).join('') + '</div>';
    }

    let progressoHtml = '';
    if (blocos.progresso && principal && principal.progresso !== null) {
      progressoHtml = '<div class="cd-bloco"><div class="cd-bloco-titulo">Progresso no livro</div>' +
        `<div class="cd-progresso-trilho"><div class="cd-progresso-preenchimento" style="width:${principal.progresso}%"></div></div>` +
        `<div class="cd-progresso-texto"><span>${esc(principal.titulo)} — página ${fmt(principal.paginaAtual)} de ${fmt(principal.totalPaginas)}</span>` +
        `<span class="cd-progresso-pct">${principal.progresso}%</span></div></div>`;
    }

    let citacaoHtml = '';
    if (blocos.citacao && d.citacao && d.citacao.trecho) {
      const fonte = [d.citacao.livroTitulo, d.citacao.autor].filter(Boolean).join(' — ') +
        (d.citacao.pagina ? `, p. ${d.citacao.pagina}` : '');
      citacaoHtml = '<div class="cd-bloco"><div class="cd-bloco-titulo">Citação do dia</div>' +
        `<p class="cd-citacao-texto">“${esc(d.citacao.trecho)}”</p>` +
        (fonte ? `<div class="cd-citacao-fonte">${esc(fonte)}</div>` : '') + '</div>';
    }

    let metaHtml = '';
    if (blocos.meta && (d.meta.paginas > 0 || d.meta.minutos > 0)) {
      const partes = [];
      let cumprida = true;
      if (d.meta.paginas > 0) {
        const faltou = d.meta.paginas - d.paginasDia;
        if (faltou > 0) cumprida = false;
        partes.push(faltou > 0
          ? `faltaram ${fmt(faltou)} ${faltou === 1 ? 'página' : 'páginas'}`
          : `${fmt(d.paginasDia)} de ${fmt(d.meta.paginas)} páginas`);
      }
      if (d.meta.minutos > 0) {
        const faltou = d.meta.minutos - d.minutosDia;
        if (faltou > 0) cumprida = false;
        partes.push(faltou > 0
          ? `faltaram ${esc(fmtMinutos(faltou))}`
          : `${esc(fmtMinutos(d.minutosDia))} de ${esc(fmtMinutos(d.meta.minutos))}`);
      }
      const metaDesc = [
        d.meta.paginas > 0 ? fmt(d.meta.paginas) + ' páginas' : '',
        d.meta.minutos > 0 ? fmtMinutos(d.meta.minutos) : ''
      ].filter(Boolean).join(' · ');
      metaHtml = '<div class="cd-bloco"><div class="cd-bloco-titulo">Meta do dia · ' + esc(metaDesc) + '</div>' +
        `<div class="cd-meta-texto">${cumprida
          ? '<span class="cd-meta-ok">Meta cumprida ✓</span> — ' + esc(partes.join(' · '))
          : '<span class="cd-meta-faltou">Não bateu hoje</span> — ' + esc(partes.join(' · '))}</div></div>`;
    }

    let lugarHtml = '';
    if (blocos.lugar && d.lugares.length) {
      lugarHtml = '<div class="cd-bloco"><div class="cd-bloco-titulo">Onde eu li</div>' +
        `<div class="cd-lugar-texto">📍 ${esc(d.lugares.map((l) => l.nome).join(' · '))}</div></div>`;
    }

    let gradeHtml = '';
    if (blocos.grade) {
      const lidos = new Set(d.diasComLeituraAno);
      let quadradinhos = '';
      for (let i = 1; i <= d.totalDiasAno; i++) {
        const data = new Date(d.ano, 0, i);
        const chave = data.getFullYear() + '-' + String(data.getMonth() + 1).padStart(2, '0') +
          '-' + String(data.getDate()).padStart(2, '0');
        const classes = 'cd-quadradinho' + (lidos.has(chave) ? ' lido' : '') +
          (i === d.diaDoAno ? ' hoje' : '');
        quadradinhos += `<div class="${classes}"></div>`;
      }
      gradeHtml = '<div class="cd-bloco"><div class="cd-bloco-titulo">A jornada do ano</div>' +
        `<div class="cd-grade">${quadradinhos}</div>` +
        `<div class="cd-grade-legenda">${fmt(d.diasLidosAno)} ${d.diasLidosAno === 1 ? 'dia lido' : 'dias lidos'} de ${fmt(d.diaDoAno)} até aqui · ${fmt(d.totalDiasAno)} no ano</div></div>`;
    }

    return `<div class="cd-cartao">
      <div class="cd-cabecalho">
        <h2 class="cd-dia">Dia ${fmt(d.diaDoAno)} de ${fmt(d.totalDiasAno)}</h2>
        <div class="cd-data">${esc(dataExtenso(d.data))}</div>
      </div>
      <div class="cd-numeros">${numeros}</div>
      ${livrosHtml}
      ${progressoHtml}
      ${citacaoHtml}
      ${metaHtml}
      ${lugarHtml}
      ${gradeHtml}
      <div class="cd-rodape"><span class="cd-rodape-marca">${esc(d.marca || 'calixteca')}</span> · diário de leitura</div>
    </div>`;
  }

  // Cabe encolhendo: reduz --cd-escala até o conteúdo caber nos 960px.
  // O cartão em si nunca muda de tamanho.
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
      cartaoHtml(dadosAtual) + '</div></div>' +
      '<p class="cd-ajuda">Imagem em 1080×1920, pronta para os Stories.</p>';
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
    palco.innerHTML = cartaoHtml(dadosAtual);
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

  return { init, _cartaoHtml: cartaoHtml, _ajustarParaCaber: ajustarParaCaber };
})();
