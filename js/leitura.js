// Leitura automática dos dados de uma legislação (nome do arquivo + texto/metadados do PDF)
// Funções puras: não mexem na tela nem no banco.
const Leitura = (() => {
  const TIPOS = {
    'LEI COMPLEMENTAR': 'Lei Complementar', 'LEI': 'Lei', 'DECRETO': 'Decreto', 'PORTARIA': 'Portaria',
    'RESOLUÇÃO': 'Resolução', 'INSTRUÇÃO NORMATIVA': 'Instrução Normativa', 'PARECER': 'Parecer', 'ORIENTAÇÃO': 'Orientação'
  };
  const MESES = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };

  const limpar = s => String(s ?? '').replace(/\s+/g, ' ').trim();
  const semAcento = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ehMaiuscula = s => /[A-ZÀ-Ý]/.test(s) && s === s.toUpperCase();
  const frase = s => {
    s = limpar(s);
    return ehMaiuscula(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s;
  };
  const tipoCanonico = s => {
    const k = Object.keys(TIPOS).find(t => semAcento(t) === semAcento(s));
    return k ? TIPOS[k] : '';
  };

  // Ex.: "051-R_-_Cria_Ensino_Fundamental_-_Anos_Finais_EEEF_-_2026-9NVF74_-_DIOES_DE_05_02.pdf"
  // O " - " do título original também vira "_-_", por isso lemos pelas pontas do nome.
  const doNome = nomeArquivo => {
    const base = String(nomeArquivo).replace(/\.[^.]+$/, '');
    const partes = base.split('_-_');
    const r = { tipo: '', numero: '', ano: null, titulo: '', edocs: '', anoEdocs: null };

    if (partes.length > 1 && /^DIO-?ES[_ ]DE[_ ]\d{2}[_ ]\d{2}$/i.test(partes[partes.length - 1])) partes.pop();

    const ult = partes[partes.length - 1];
    if (partes.length > 1 && /^\d{4}-[A-Z0-9]{5,8}$/i.test(ult)) {
      r.edocs = ult.toUpperCase();
      r.anoEdocs = Number(ult.slice(0, 4));
      partes.pop();
    }

    const p0 = partes[0].replace(/_/g, ' ').trim();
    const m = p0.match(/^(?:(Lei Complementar|Lei|Decreto|Portaria|Resolu[cç][aã]o|Instru[cç][aã]o Normativa|Parecer|Orienta[cç][aã]o)\s+)?(?:n[ºo°]\s*)?(\d{1,4}(?:\.\d{3})?(?:-[A-Za-z])?)(?:\/(\d{4}))?$/i);
    if (m && partes.length > 1) {
      r.tipo = m[1] ? tipoCanonico(m[1]) : '';
      r.numero = m[2].toUpperCase();
      r.ano = m[3] ? Number(m[3]) : null;
      partes.shift();
    }
    r.titulo = frase(partes.map(p => p.replace(/_/g, ' ')).join(' - '));
    return r;
  };

  // Procura o cabeçalho do ato ("PORTARIA Nº 150-R, DE 29 DE MAIO DE 2026.") e a ementa logo depois.
  // Se o número já é conhecido (pelo nome do arquivo), só aceita o ato desse número:
  // uma página do Diário Oficial costuma trazer vários atos.
  const doTexto = (texto, numero) => {
    const t = limpar(texto);
    const r = { tipo: '', numero: '', ano: null, dataAto: '', ementa: '' };
    if (!t) return r;

    const numRx = numero ? `0*${esc(String(numero).replace(/^0+/, ''))}` : '\\d{1,4}(?:\\.\\d{3})?(?:-[A-Za-z])?';
    const rx = new RegExp(
      `(LEI COMPLEMENTAR|LEI|DECRETO|PORTARIA|RESOLUÇÃO|INSTRUÇÃO NORMATIVA|PARECER|ORIENTAÇÃO)\\s+N[ºo°]\\s*(${numRx})\\s*,?\\s*(?:DE|de)\\s+(\\d{1,2})[º°]?\\s+(?:DE|de)\\s+([A-Za-zÇç]+)\\s+(?:DE|de)\\s+(\\d{4})`
    );
    const m = t.match(rx);
    if (!m) return r;

    r.tipo = TIPOS[m[1]] || '';
    r.numero = m[2].toUpperCase();
    r.ano = Number(m[5]);
    const mes = MESES[semAcento(m[4])];
    if (mes) r.dataAto = `${m[5]}-${String(mes).padStart(2, '0')}-${m[3].padStart(2, '0')}`;

    const resto = t.slice(m.index + m[0].length).replace(/^[\s.]+/, '');
    const fim = resto.search(/\b(?:A|O)\s+(?:SECRET[ÁA]RI[AO]|GOVERNADOR|PRESIDENTE|DIRETOR)\b|\bRESOLVE\b|\bDECRETA\b|\bArt\.\s*1/);
    const ementa = limpar(fim > 0 ? resto.slice(0, fim) : '');
    r.ementa = ementa.length >= 15 && ementa.length <= 500 ? ementa : '';
    return r;
  };

  const anoDoCabecalho = texto => {
    const m = limpar(texto).match(/Vit[óo]ria \(ES\),[^.]*?\b(?:de|DE)\s+(20\d{2})/);
    return m ? Number(m[1]) : null;
  };
  // Ex.: "diario_oficial_2026-02-05_completo.pdf"
  const anoDoTituloPdf = titulo => {
    const m = String(titulo ?? '').match(/(20\d{2})-\d{2}-\d{2}/);
    return m ? Number(m[1]) : null;
  };

  const combinar = (nome, texto, tituloPdf) => {
    const t = doTexto(texto, nome.numero);
    const avisos = [];
    const r = {
      titulo: nome.titulo,
      tipo: nome.tipo || t.tipo || '',
      numero: nome.numero || t.numero || '',
      ano: nome.ano || t.ano || anoDoTituloPdf(tituloPdf) || nome.anoEdocs || anoDoCabecalho(texto) || null,
      ementa: t.ementa,
      edocs: nome.edocs,
      avisos
    };
    if (!r.tipo) {
      if (/-[A-Za-z]$/.test(r.numero)) { r.tipo = 'Portaria'; avisos.push('Tipo presumido (Portaria) pelo formato do número. Confira.'); }
      else avisos.push('Não consegui identificar o tipo.');
    }
    if (!r.titulo) r.titulo = (t.ementa || '').slice(0, 120);
    if (!limpar(texto)) avisos.push('PDF sem texto (escaneado): dados lidos só do nome do arquivo.');
    if (!r.numero) avisos.push('Número não identificado.');
    if (!r.ano) avisos.push('Ano não identificado.');
    return r;
  };

  return { doNome, doTexto, combinar, anoDoCabecalho, anoDoTituloPdf };
})();
