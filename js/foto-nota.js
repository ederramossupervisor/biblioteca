// Fotos de uma nota: tirar (ou escolher), ver e remover. Os arquivos ficam no Supabase Storage.
const FotoNota = (() => {
  const BUCKET = 'notas-fotos';
  const LADO_MAX = 2000;
  const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const IDIOMA = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/por/4.0.0_best_int';

  const arquivos = () => Db.client.storage.from(BUCKET);

  const apagar = async lista => {
    if (!lista.length) return;
    const { error } = await arquivos().remove(lista.map(f => f.caminho));
    if (error) console.warn('Foto não apagada:', error.message);
  };

  // Envia uma foto nova ao Storage (se ainda não foi) e anota o caminho
  const subir = async f => {
    if (f.caminho) return f;
    const caminho = `${crypto.randomUUID()}.jpg`;
    const { error } = await arquivos().upload(caminho, f.blob, { contentType: 'image/jpeg' });
    if (error) throw new Error(`Não foi possível enviar a foto: ${error.message}`);
    f.caminho = caminho;
    return f;
  };

  // Leitura de texto na foto (OCR), carregada só quando alguém pede
  let carregandoOcr = null;
  const carregarOcr = () => carregandoOcr ??= new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = TESSERACT;
    s.onload = resolve;
    s.onerror = () => { carregandoOcr = null; reject(new Error('Sem conexão para carregar o leitor de texto.')); };
    document.head.appendChild(s);
  });
  const lerTexto = async (blob, aoProgresso) => {
    await carregarOcr();
    const r = await Tesseract.recognize(blob, 'por', {
      langPath: IDIOMA,
      logger: m => { if (m.status === 'recognizing text') aoProgresso(Math.round(m.progress * 100)); }
    });
    return r.data.text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  };

  // Reduz a foto da câmera (vários MB) para algo leve, respeitando a orientação
  const reduzir = file => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * escala);
      c.height = Math.round(img.naturalHeight * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => (b ? resolve(b) : reject(new Error('Não foi possível processar a foto.'))), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler esta imagem.')); };
    img.src = url;
  });

  const montar = (box, salvas, opcoes = {}) => {
    const { inserir } = opcoes;
    let mantidas = [...salvas];
    const removidas = [];
    const novas = [];
    let ocupado = false;

    box.innerHTML = `
      <span class="form-label d-block">Fotos</span>
      <div class="fotos"></div>
      <button type="button" class="btn btn-light" data-foto><i class="bi bi-camera"></i> Tirar foto</button>
      <input type="file" accept="image/*" capture="environment" hidden>`;
    const grade = box.querySelector('.fotos');
    const botao = box.querySelector('[data-foto]');
    const entrada = box.querySelector('input');

    const item = (f, url, nova) => {
      const fig = document.createElement('figure');
      fig.innerHTML = `
        <a target="_blank" rel="noopener" aria-label="Abrir foto"><img alt="Foto da nota"></a>
        <button type="button" class="btn btn-sm btn-light" data-remover aria-label="Remover foto"><i class="bi bi-trash"></i></button>
        ${nova ? '<figcaption>não salva</figcaption>' : ''}
        ${inserir ? '<button type="button" class="btn btn-sm btn-link btn-discreto btn-ocr" title="Transformar o texto da foto em anotação">Extrair texto</button>' : ''}`;
      const poe = u => { fig.querySelector('img').src = u; fig.querySelector('a').href = u; };
      if (url) poe(url);
      const btnOcr = fig.querySelector('.btn-ocr');
      if (btnOcr) btnOcr.onclick = async () => {
        if (ocupado) { Utils.toast('Já há uma leitura em andamento.', 'erro'); return; }
        ocupado = true;
        btnOcr.disabled = true;
        const rotulo = btnOcr.textContent;
        btnOcr.textContent = 'Lendo…';
        try {
          const blob = f.blob ?? (await (async () => {
            const { data, error } = await arquivos().download(f.caminho);
            if (error) throw new Error('Não foi possível carregar a foto.');
            return data;
          })());
          const texto = await lerTexto(blob, pct => { btnOcr.textContent = `Lendo ${pct}%`; });
          if (texto.replace(/\s/g, '').length < 3) Utils.toast('Não encontrei texto nesta foto.', 'erro');
          else { inserir(texto); Utils.toast('Texto da foto adicionado à anotação.'); }
        } catch (e) {
          Utils.erro(e);
        } finally {
          ocupado = false;
          btnOcr.disabled = false;
          btnOcr.textContent = rotulo;
        }
      };
      fig.querySelector('[data-remover]').onclick = () => {
        if (!confirm('Remover esta foto?')) return;
        if (nova) { novas.splice(novas.indexOf(f), 1); URL.revokeObjectURL(url); }
        else { mantidas = mantidas.filter(x => x !== f); removidas.push(f); }
        fig.remove();
      };
      grade.appendChild(fig);
      return poe;
    };

    mantidas.forEach(f => {
      const poe = item(f, '', false);
      arquivos().createSignedUrl(f.caminho, 3600).then(({ data }) => { if (data) poe(data.signedUrl); });
    });

    botao.onclick = () => entrada.click();
    entrada.onchange = async () => {
      const file = entrada.files[0];
      entrada.value = '';
      if (!file) return;
      botao.disabled = true;
      try {
        const blob = await reduzir(file);
        const f = { blob };
        novas.push(f);
        item(f, URL.createObjectURL(blob), true);
      } catch (e) {
        Utils.erro(e);
      } finally {
        botao.disabled = false;
      }
    };

    return {
      pendente: () => novas.length > 0,
      total: () => mantidas.length + novas.length,
      enviar: async () => {
        for (const f of novas) await subir(f);
        return [...mantidas, ...novas].map(({ caminho }) => ({ caminho }));
      },
      exportar: () => ({ mantidos: [...mantidas], removidos: [...removidas], novos: [...novas] }),
      // Todas as fotos como arquivos (para PDF e compartilhamento)
      blobs: async () => {
        const lista = [];
        for (const f of [...mantidas, ...novas]) {
          if (f.blob) { lista.push(f.blob); continue; }
          const { data } = await arquivos().download(f.caminho);
          if (data) lista.push(data);
        }
        return lista;
      },
      confirmar: () => apagar(removidas)
    };
  };

  return { montar, apagar, subir };
})();
