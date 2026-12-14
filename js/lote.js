// Importação de várias legislações de uma vez, com revisão antes de salvar
const Lote = (() => {
  const VERSAO_PDFJS = '3.11.174';
  const BASE_PDFJS = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${VERSAO_PDFJS}/build/`;
  const TIPOS = ['Lei Complementar', 'Lei', 'Decreto', 'Portaria', 'Resolução', 'Instrução Normativa', 'Parecer', 'Orientação', 'Ofício Circular', 'Outro'];
  const MAX_ARQUIVOS = 30;

  let carregandoPdfJs = null;
  let linhas = [];

  // O leitor de PDF só é baixado quando você usa o lote
  const carregarPdfJs = () => {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!carregandoPdfJs) {
      carregandoPdfJs = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = `${BASE_PDFJS}pdf.min.js`;
        s.onload = () => {
          // O worker vem de outro domínio: um "embrulho" local permite carregá-lo
          const embrulho = new Blob([`importScripts("${BASE_PDFJS}pdf.worker.min.js");`], { type: 'text/javascript' });
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(embrulho);
          resolve(window.pdfjsLib);
        };
        s.onerror = () => { carregandoPdfJs = null; reject(new Error('Não foi possível carregar o leitor de PDF. Verifique a internet.')); };
        document.head.appendChild(s);
      });
    }
    return carregandoPdfJs;
  };

  const lerPdf = async arquivo => {
    const pdfjs = await carregarPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
    const meta = await pdf.getMetadata().catch(() => null);
    let texto = '';
    for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) {
      const pg = await pdf.getPage(i);
      const tc = await pg.getTextContent();
      texto += tc.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('') + '\n';
    }
    return { texto, tituloPdf: meta?.info?.Title || '' };
  };

  const analisar = async arquivo => {
    const nome = Leitura.doNome(arquivo.name);
    let lido = { texto: '', tituloPdf: '' };
    if (/\.pdf$/i.test(arquivo.name)) {
      try { lido = await lerPdf(arquivo); } catch (e) { console.warn('Leitura do PDF falhou:', e); }
    }
    return Leitura.combinar(nome, lido.texto, lido.tituloPdf);
  };

  const chave = (tipo, numero, ano) => [tipo, numero, ano].map(v => String(v ?? '').trim().toLowerCase()).join('|');

  const marcarDuplicadas = () => {
    const existentes = new Set(Legislacoes.existentes().filter(l => l.numero).map(l => chave(l.tipo, l.numero, l.ano)));
    const vistas = new Set();
    linhas.forEach(l => {
      if (l.status === 'ok') return;
      const k = l.numero ? chave(l.tipo, l.numero, l.ano) : null;
      l.duplicada = !!k && (existentes.has(k) || vistas.has(k));
      if (k) vistas.add(k);
    });
  };

  const linhaHtml = (l, i) => `
    <div class="lote-item ${l.status === 'ok' ? 'lote-ok' : l.status === 'erro' ? 'lote-erro' : ''}" data-i="${i}">
      <div class="lote-topo">
        <label class="d-flex align-items-start gap-2 mb-0">
          <input type="checkbox" class="form-check-input mt-1" data-campo="incluir" ${l.incluir ? 'checked' : ''} ${l.status === 'ok' ? 'disabled' : ''} aria-label="Incluir ${Utils.esc(l.arquivo.name)}">
          <span class="lote-arquivo">${Utils.esc(l.arquivo.name)}</span>
        </label>
        <span class="lote-estado" data-estado></span>
      </div>
      <input class="form-control form-control-sm mb-2" data-campo="titulo" placeholder="Título" aria-label="Título" value="${Utils.esc(l.titulo)}">
      <div class="row g-2">
        <div class="col-6 col-md-3"><input class="form-control form-control-sm" data-campo="tipo" list="tipos-lote" placeholder="Tipo" aria-label="Tipo" value="${Utils.esc(l.tipo)}"></div>
        <div class="col-6 col-md-3"><input class="form-control form-control-sm" data-campo="numero" placeholder="Número" aria-label="Número" value="${Utils.esc(l.numero)}"></div>
        <div class="col-4 col-md-2"><input class="form-control form-control-sm" data-campo="ano" type="number" min="1900" max="2100" placeholder="Ano" aria-label="Ano" value="${l.ano ?? ''}"></div>
        <div class="col-8 col-md-4"><input class="form-control form-control-sm" data-campo="tema" list="temas-lote" placeholder="Tema" aria-label="Tema" value="${Utils.esc(l.tema)}"></div>
      </div>
      <div class="lote-avisos">
        ${l.duplicada ? '<span class="texto-alerta"><i class="bi bi-exclamation-triangle"></i> Parece já estar cadastrada (mesmo tipo, número e ano).</span>' : ''}
        ${l.avisos.map(a => `<span>${Utils.esc(a)}</span>`).join('')}
      </div>
    </div>`;

  const pintarEstado = (el, i) => {
    const l = linhas[i];
    const box = el.querySelector(`.lote-item[data-i="${i}"]`);
    if (!box) return;
    box.classList.toggle('lote-ok', l.status === 'ok');
    box.classList.toggle('lote-erro', l.status === 'erro');
    const est = box.querySelector('[data-estado]');
    est.textContent = { pendente: '', enviando: 'Enviando…', ok: '✓ Salva', erro: `Erro: ${l.erro}` }[l.status] ?? '';
    est.className = `lote-estado ${l.status === 'erro' ? 'texto-alerta' : l.status === 'ok' ? 'texto-ok' : ''}`;
    if (l.status === 'ok') box.querySelectorAll('input').forEach(inp => { inp.disabled = true; });
  };

  const abrir = (aoConcluir, arquivosIniciais = []) => {
    linhas = [];
    let salvouAlgo = false;
    const temas = [...new Set(Legislacoes.existentes().map(l => l.tema).filter(Boolean))];

    const el = Modal.abrir({
      titulo: 'Importar legislações em lote',
      corpo: `
        <datalist id="tipos-lote">${TIPOS.map(t => `<option value="${t}">`).join('')}</datalist>
        <datalist id="temas-lote">${temas.map(t => `<option value="${Utils.esc(t)}">`).join('')}</datalist>
        <div id="lote-corpo">
          <label class="form-label" for="lote-arquivos">Escolha ou arraste os arquivos (até ${MAX_ARQUIVOS})</label>
          <input id="lote-arquivos" type="file" class="form-control mb-2" multiple accept=".pdf,.doc,.docx,application/pdf">
          <p class="small text-secondary mb-0">O sistema lê o nome e o texto de cada PDF para sugerir tipo, número, ano e título. Você revisa tudo antes de salvar.</p>
        </div>`,
      rodape: `
        <button type="button" class="btn btn-light" data-bs-dismiss="modal" id="lote-fechar">Fechar</button>
        <button type="button" class="btn btn-primary" id="lote-salvar" disabled>Salvar</button>`
    });

    el.querySelector('.modal-dialog').classList.add('modal-xl');
    el.addEventListener('hidden.bs.modal', () => {
      el.querySelector('.modal-dialog').classList.remove('modal-xl');
      if (salvouAlgo) aoConcluir();
    }, { once: true });

    const corpo = el.querySelector('#lote-corpo');
    const btnSalvar = el.querySelector('#lote-salvar');

    const atualizarBotao = () => {
      const n = linhas.filter(l => l.incluir && l.status !== 'ok').length;
      btnSalvar.disabled = n === 0;
      btnSalvar.textContent = n ? `Salvar ${n} arquivo${n > 1 ? 's' : ''}` : 'Salvar';
    };

    const desenharRevisao = () => {
      marcarDuplicadas();
      corpo.innerHTML = `
        <div class="d-flex flex-wrap gap-2 align-items-end mb-3">
          <div class="flex-grow-1" style="min-width:220px">
            <label class="form-label small mb-1" for="lote-tema-todos">Tema para todos</label>
            <input id="lote-tema-todos" class="form-control form-control-sm" list="temas-lote" placeholder="Ex.: Calendário escolar">
          </div>
          <button type="button" class="btn btn-sm btn-light" id="lote-aplicar-tema">Aplicar a todos</button>
        </div>
        <div id="lote-linhas">${linhas.map(linhaHtml).join('')}</div>`;
      linhas.forEach((_, i) => pintarEstado(el, i));
      atualizarBotao();

      corpo.querySelector('#lote-aplicar-tema').onclick = () => {
        const tema = corpo.querySelector('#lote-tema-todos').value.trim();
        linhas.forEach((l, i) => {
          if (l.status === 'ok') return;
          l.tema = tema;
          corpo.querySelector(`.lote-item[data-i="${i}"] [data-campo="tema"]`).value = tema;
        });
      };

      const area = corpo.querySelector('#lote-linhas');
      const atualizarCampo = e => {
        const campo = e.target.dataset.campo;
        if (!campo) return;
        const i = Number(e.target.closest('.lote-item').dataset.i);
        const l = linhas[i];
        if (campo === 'incluir') l.incluir = e.target.checked;
        else if (campo === 'ano') l.ano = e.target.value ? Number(e.target.value) : null;
        else l[campo] = e.target.value;
        atualizarBotao();
      };
      area.addEventListener('input', atualizarCampo);
      area.addEventListener('change', atualizarCampo);
    };

    // 1) escolher e ler os arquivos
    let lendo = false;
    const processar = async lista => {
      if (lendo || linhas.length) { Utils.toast('Termine esta importação antes de adicionar outros arquivos.', 'erro'); return; }
      const validos = [...lista].filter(a => /\.(pdf|docx?)$/i.test(a.name));
      if (validos.length < lista.length) Utils.toast('Só são aceitos arquivos PDF ou Word.', 'erro');
      const arquivos = validos.slice(0, MAX_ARQUIVOS);
      if (!arquivos.length) return;
      lendo = true;
      if (validos.length > MAX_ARQUIVOS) Utils.toast(`Só os primeiros ${MAX_ARQUIVOS} arquivos foram considerados.`, 'erro');
      linhas = [];
      for (let i = 0; i < arquivos.length; i++) {
        corpo.innerHTML = `<div class="carregando">Lendo arquivos… ${i + 1} de ${arquivos.length}</div>`;
        const a = arquivos[i];
        let sug;
        try { sug = await analisar(a); } catch (err) { sug = { titulo: a.name.replace(/\.[^.]+$/, ''), tipo: '', numero: '', ano: null, avisos: ['Não foi possível ler o arquivo.'] }; }
        linhas.push({ arquivo: a, incluir: true, status: 'pendente', erro: '', duplicada: false, tema: '', ...sug, avisos: sug.avisos ?? [] });
      }
      // Duplicadas começam desmarcadas
      marcarDuplicadas();
      linhas.forEach(l => { if (l.duplicada) l.incluir = false; });
      desenharRevisao();
      lendo = false;
    };

    el.querySelector('#lote-arquivos').addEventListener('change', e => processar(e.target.files));
    Utils.arrastarNaJanela(el, processar);
    if (arquivosIniciais.length) processar(arquivosIniciais);

    // 2) salvar um por vez, sem parar nos erros
    btnSalvar.onclick = async () => {
      const fila = linhas.map((l, i) => ({ l, i })).filter(({ l }) => l.incluir && l.status !== 'ok');
      btnSalvar.disabled = true;
      el.querySelector('#lote-fechar').disabled = true;
      let ok = 0, falhas = 0;

      for (const { l, i } of fila) {
        const tipo = String(l.tipo).trim();
        const titulo = String(l.titulo).trim();
        if (!tipo || !titulo) {
          l.status = 'erro'; l.erro = 'informe título e tipo'; falhas++; pintarEstado(el, i); continue;
        }
        l.status = 'enviando'; l.erro = ''; pintarEstado(el, i);
        let enviado = null;
        try {
          enviado = await Drive.enviar(l.arquivo, ['Legislações', tipo]);
          const { error } = await Db.client.from('legislacoes').insert({
            titulo, tipo,
            numero: String(l.numero).trim() || null,
            ano: l.ano || null,
            tema: String(l.tema).trim() || null,
            ementa: l.ementa || null,
            drive_file_id: enviado.id, nome_arquivo: enviado.nome, mime_type: enviado.mime, tamanho: enviado.tamanho
          });
          if (error) throw error;
          l.status = 'ok'; ok++; salvouAlgo = true;
        } catch (err) {
          if (enviado) Drive.excluir(enviado.id).catch(() => {});
          l.status = 'erro'; l.erro = err.message || 'falha ao salvar'; falhas++;
        }
        pintarEstado(el, i);
      }

      el.querySelector('#lote-fechar').disabled = false;
      atualizarBotao();
      Utils.toast(falhas ? `${ok} salva(s), ${falhas} com erro. Corrija e tente de novo.` : `${ok} legislação(ões) salva(s).`, falhas ? 'erro' : 'ok');
      if (!falhas) el.querySelector('#lote-fechar').textContent = 'Concluir';
    };
  };

  return { abrir };
})();
