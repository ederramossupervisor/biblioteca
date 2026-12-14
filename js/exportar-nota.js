// Compartilhar uma nota, gerar PDF e guardar no Drive
const ExportarNota = (() => {
  const JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
  let carregando = null;

  const carregarPdf = () => carregando ??= new Promise((resolve, reject) => {
    if (window.jspdf) return resolve();
    const s = document.createElement('script');
    s.src = JSPDF;
    s.onload = resolve;
    s.onerror = () => { carregando = null; reject(new Error('Sem conexão para carregar o gerador de PDF.')); };
    document.head.appendChild(s);
  });

  const dataUrl = blob => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Não foi possível ler a foto.'));
    r.readAsDataURL(blob);
  });
  const medidas = url => new Promise(resolve => {
    const i = new Image();
    i.onload = () => resolve({ w: i.naturalWidth, h: i.naturalHeight });
    i.onerror = () => resolve(null);
    i.src = url;
  });

  const limparNome = s => String(s).replace(/[\\/:*?"<>|#&'()]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Nota';
  const dataBR = () => new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');

  // dados: { titulo, escola, visita, conteudo, fotos: Blob[], audios: número }
  const gerarPdf = async dados => {
    await carregarPdf();
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    const M = 15, L = 210 - 2 * M, ALTURA = 297 - M;
    let y = M;
    const garantir = h => { if (y + h > ALTURA) { doc.addPage(); y = M; } };
    const texto = (t, { tam = 11, estilo = 'normal', cor = 30, folga = 1.4 } = {}) => {
      doc.setFont('helvetica', estilo);
      doc.setFontSize(tam);
      doc.setTextColor(cor);
      const passo = tam * 0.3528 * 1.35;
      doc.splitTextToSize(t, L).forEach(linha => { garantir(passo); doc.text(linha, M, y + tam * 0.3528); y += passo; });
      y += folga;
    };

    texto(dados.titulo || 'Nota', { tam: 17, estilo: 'bold', folga: 2 });
    const meta = [dados.escola, dados.visita, new Date().toLocaleDateString('pt-BR')].filter(Boolean).join('  ·  ');
    texto(meta, { tam: 9.5, cor: 100, folga: 4 });
    if (dados.conteudo?.trim()) texto(dados.conteudo.trim(), { folga: 4 });
    if (dados.audios) texto(`${dados.audios} áudio${dados.audios > 1 ? 's' : ''} anexado${dados.audios > 1 ? 's' : ''} à nota no aplicativo.`, { tam: 9.5, cor: 100, folga: 4 });

    for (const blob of dados.fotos ?? []) {
      const url = await dataUrl(blob);
      const m = await medidas(url);
      if (!m) continue;
      let w = L, h = (m.h / m.w) * w;
      const maxH = ALTURA - M - 10;
      if (h > maxH) { h = maxH; w = (m.w / m.h) * h; }
      garantir(h + 4);
      doc.addImage(url, 'JPEG', M, y, w, h);
      y += h + 4;
    }
    return doc.output('blob');
  };

  const arquivoPdf = async dados => new File([await gerarPdf(dados)], `${limparNome(dados.titulo)} - ${dataBR()}.pdf`, { type: 'application/pdf' });

  const textoSimples = d => [d.titulo, [d.escola, d.visita].filter(Boolean).join(' · '), d.conteudo?.trim()].filter(Boolean).join('\n\n');

  const compartilhar = async dados => {
    const texto = textoSimples(dados);
    if (!navigator.share) { await Utils.copiar(texto); Utils.toast('Este navegador não compartilha; o texto foi copiado.'); return; }
    const fotos = (dados.fotos ?? []).map((b, i) => new File([b], `foto-${i + 1}.jpg`, { type: 'image/jpeg' }));
    const payload = { title: dados.titulo, text: texto };
    if (fotos.length && navigator.canShare?.({ files: fotos })) payload.files = fotos;
    try { await navigator.share(payload); }
    catch (e) { if (e.name !== 'AbortError') throw e; }
  };

  const baixarPdf = async dados => {
    Utils.toast('Gerando PDF…');
    const arq = await arquivoPdf(dados);
    const url = URL.createObjectURL(arq);
    const a = document.createElement('a');
    a.href = url;
    a.download = arq.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const salvarNoDrive = async dados => {
    Utils.toast('Enviando para o Drive…');
    const arq = await arquivoPdf(dados);
    await Drive.enviar(arq, ['Notas', Utils.escolaCurta(dados.escola) || 'Sem escola']);
    Utils.toast('PDF salvo no Drive, na pasta Notas.');
  };

  return { compartilhar, baixarPdf, salvarNoDrive, textoSimples };
})();
