// Comunicação com o Apps Script (upload, download e exclusão no Drive)
const Drive = (() => {
  const LIMITE_MB = 25;

  const chamar = async payload => {
    if (!CONFIG.APPS_SCRIPT_URL) throw new Error('Configure APPS_SCRIPT_URL em js/config.js.');
    const { data } = await Db.client.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sessão expirada. Entre novamente.');
    // Sem cabeçalho Content-Type: evita a requisição de pré-verificação (CORS) do Apps Script
    const res = await fetch(CONFIG.APPS_SCRIPT_URL, { method: 'POST', body: JSON.stringify({ ...payload, token }) });
    const json = await res.json();
    if (!json.ok) throw new Error(json.erro || 'Falha ao falar com o Drive.');
    return json;
  };

  const lerBase64 = arquivo => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(arquivo);
  });

  // caminho: ['Legislações'] ou ['Pareceres', 'Escola', 'Tema']
  const enviar = async (arquivo, caminho) => {
    if (arquivo.size > LIMITE_MB * 1024 * 1024) throw new Error(`Arquivo maior que ${LIMITE_MB} MB.`);
    const base64 = await lerBase64(arquivo);
    return chamar({ acao: 'upload', caminho, nome: arquivo.name, mime: arquivo.type, base64 });
  };

  // Busca o arquivo pelo Apps Script e devolve um endereço temporário (blob:) para o navegador
  const blobDe = async id => {
    const r = await chamar({ acao: 'download', id });
    const bytes = Uint8Array.from(atob(r.base64), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    return { url, nome: r.nome, mime: r.mime };
  };

  const baixar = async (id, nomeFallback = 'arquivo') => {
    Utils.toast('Baixando…');
    const { url, nome } = await blobDe(id);
    const a = document.createElement('a');
    a.href = url;
    a.download = nome || nomeFallback;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // Tipos que o navegador mostra sozinho; os demais (Word, Excel…) abrem na visualização do Drive
  const mostravel = (mime, nome) =>
    /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)/i.test(mime || '') ||
    /\.(pdf|png|jpe?g|gif|webp|txt)$/i.test(nome || '');

  const visualizadorInterno = ({ url, nome, mime }) => {
    const imagem = /^image\//i.test(mime) || /\.(png|jpe?g|gif|webp)$/i.test(nome);
    Modal.abrir({
      titulo: nome,
      corpo: imagem
        ? `<img src="${url}" alt="${Utils.esc(nome)}" class="img-fluid d-block mx-auto">`
        : `<iframe class="visualizador" src="${url}" title="${Utils.esc(nome)}"></iframe>`,
      rodape: `<a class="btn btn-light me-auto" href="${url}" download="${Utils.esc(nome)}"><i class="bi bi-download"></i> Baixar</a>
               <button type="button" class="btn btn-primary" data-bs-dismiss="modal">Fechar</button>`
    });
  };

  const ver = async (id, mime, nome) => {
    if (!mostravel(mime, nome)) {
      window.open(`https://drive.google.com/file/d/${encodeURIComponent(id)}/view`, '_blank', 'noopener');
      return;
    }
    // Abre a janela já no clique, antes da espera, para o navegador não bloquear
    const janela = window.open('', '_blank');
    try {
      Utils.toast('Abrindo…');
      const arq = await blobDe(id);
      if (janela) janela.location.href = arq.url;
      else visualizadorInterno(arq);
    } catch (e) {
      janela?.close();
      throw e;
    }
  };

  const excluir = id => chamar({ acao: 'excluir', id });

  const mover = (id, caminho) => chamar({ acao: 'mover', id, caminho });

  // Botões "Ver" e "Baixar" de um documento da lista
  const botoesHtml = titulo => `
    <div class="acoes">
      <button class="btn btn-sm btn-light" data-acao="ver" aria-label="Ver ${Utils.esc(titulo)}" title="Ver"><i class="bi bi-eye"></i></button>
      <button class="btn btn-sm btn-primary" data-acao="baixar" aria-label="Baixar ${Utils.esc(titulo)}" title="Baixar"><i class="bi bi-download"></i></button>
    </div>`;

  const ligarBotoes = (li, reg) => {
    [['ver', () => ver(reg.drive_file_id, reg.mime_type, reg.nome_arquivo)],
     ['baixar', () => baixar(reg.drive_file_id, reg.nome_arquivo)]].forEach(([acao, fn]) => {
      const bt = li.querySelector(`[data-acao="${acao}"]`);
      bt.addEventListener('click', async () => {
        bt.disabled = true;
        try { await fn(); } catch (e) { Utils.erro(e); } finally { bt.disabled = false; }
      });
    });
  };

  const tamanho = b => {
    if (!b) return '';
    return b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`;
  };

  // HTML do campo de arquivo; obrigatorio = true ao criar
  const campoArquivo = (obrigatorio, atual) => `
    <label class="form-label" for="f-arquivo">${obrigatorio ? 'Arquivo' : 'Trocar arquivo (opcional)'}</label>
    <input id="f-arquivo" name="arquivo" type="file" class="form-control mb-1" ${obrigatorio ? 'required' : ''}>
    ${atual ? `<p class="small text-secondary mb-3">Atual: ${Utils.esc(atual)}</p>` : '<div class="mb-3"></div>'}`;

  return { enviar, baixar, ver, excluir, mover, tamanho, campoArquivo, botoesHtml, ligarBotoes };
})();
