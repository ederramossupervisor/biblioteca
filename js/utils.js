const Utils = (() => {
  const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const paraISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hojeISO = () => paraISO(new Date());
  const paraData = iso => new Date(`${iso}T12:00:00`);

  const fmtData = iso => (iso ? iso.split('-').reverse().join('/') : '');
  const fmtHora = t => {
    if (!t) return '';
    const [h, m] = t.split(':');
    return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
  };
  const horaInput = t => (t ? t.slice(0, 5) : '');

  const escolaCurta = nome => String(nome ?? '').replace(/^(EEEFM|EEEM|CEEFMTI|EE)\s+/i, '');

  const dataRelativa = iso => {
    if (iso === hojeISO()) return 'Hoje';
    const amanha = new Date();
    amanha.setDate(amanha.getDate() + 1);
    if (iso === paraISO(amanha)) return 'Amanhã';
    const d = paraData(iso);
    return `${DIAS_CURTOS[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  };

  const dataLonga = d => `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;

  const toast = (msg, tipo = 'ok') => {
    const t = document.createElement('div');
    t.className = `toast-msg toast-${tipo}`;
    t.textContent = msg;
    document.getElementById('toasts').appendChild(t);
    setTimeout(() => t.remove(), 3500);
  };
  const erro = e => {
    console.error(e);
    toast(e?.message || 'Algo deu errado.', 'erro');
  };

  const copiar = async texto => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch (_) {
      const t = document.createElement('textarea');
      t.value = texto;
      t.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      if (!ok) { toast('Não foi possível copiar.', 'erro'); return false; }
    }
    toast('Copiado.');
    return true;
  };

  const vazio = (titulo, texto = '') =>
    `<div class="vazio"><p class="vazio-titulo">${esc(titulo)}</p>${texto ? `<p>${esc(texto)}</p>` : ''}</div>`;

  const temArquivos = e => [...(e.dataTransfer?.types ?? [])].includes('Files');

  // Área que aceita arquivos arrastados. Atribuição direta, para não acumular handlers.
  // ativo() diz se a área ainda está na tela (o elemento pode ser reaproveitado).
  const arrastar = (alvo, aoSoltar, ativo = () => true) => {
    alvo.ondragover = e => {
      if (!ativo() || !temArquivos(e)) return;
      e.preventDefault();
      alvo.classList.add('arrastando');
    };
    alvo.ondragleave = e => {
      if (!e.relatedTarget || !alvo.contains(e.relatedTarget)) alvo.classList.remove('arrastando');
    };
    alvo.ondrop = e => {
      alvo.classList.remove('arrastando');
      if (!ativo() || !temArquivos(e)) return;
      e.preventDefault();
      const arquivos = [...e.dataTransfer.files];
      if (arquivos.length) aoSoltar(arquivos);
    };
  };

  // O mesmo, dentro da janela aberta; desliga quando ela fecha
  const arrastarNaJanela = (el, aoSoltar) => {
    const corpo = el.querySelector('.modal-body');
    arrastar(corpo, aoSoltar);
    el.addEventListener('hidden.bs.modal', () => {
      corpo.ondragover = corpo.ondragleave = corpo.ondrop = null;
      corpo.classList.remove('arrastando');
    }, { once: true });
  };

  // Coloca o arquivo arrastado no campo "Arquivo" do formulário e sugere o título
  const receberArquivo = (el, arquivo) => {
    const dt = new DataTransfer();
    dt.items.add(arquivo);
    el.querySelector('#f-arquivo').files = dt.files;
    const titulo = el.querySelector('[name="titulo"]');
    if (!titulo.value.trim()) titulo.value = arquivo.name.replace(/\.[^.]+$/, '');
    toast(`Arquivo escolhido: ${arquivo.name}`);
  };

  return {
    arrastar, arrastarNaJanela, receberArquivo,
    DIAS_CURTOS, MESES_CURTOS, esc, hojeISO, paraISO, paraData, fmtData, fmtHora, horaInput,
    escolaCurta, dataRelativa, dataLonga, toast, erro, vazio, copiar
  };
})();

const Modal = (() => {
  let el, inst;

  const init = () => {
    el = document.getElementById('modal');
    inst = new bootstrap.Modal(el);
  };

  const abrir = ({ titulo, corpo, rotuloSalvar = 'Salvar', aoSalvar, aoExcluir, rodape }) => {
    el.querySelector('.modal-title').textContent = titulo;
    el.querySelector('.modal-body').innerHTML = corpo;
    const f = el.querySelector('.modal-footer');
    f.innerHTML = rodape ?? `
      ${aoExcluir ? '<button type="button" class="btn btn-outline-danger me-auto" id="modal-excluir">Excluir</button>' : ''}
      <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancelar</button>
      <button type="button" class="btn btn-primary" id="modal-salvar">${rotuloSalvar}</button>`;

    const btnSalvar = f.querySelector('#modal-salvar');
    if (aoSalvar && btnSalvar) {
      btnSalvar.onclick = async () => {
        btnSalvar.disabled = true;
        try {
          if ((await aoSalvar(el)) !== false) inst.hide();
        } catch (e) { Utils.erro(e); } finally { btnSalvar.disabled = false; }
      };
    }
    const btnExcluir = f.querySelector('#modal-excluir');
    if (aoExcluir && btnExcluir) {
      btnExcluir.onclick = async () => {
        if (!confirm('Excluir este item? Essa ação não pode ser desfeita.')) return;
        try { await aoExcluir(); inst.hide(); } catch (e) { Utils.erro(e); }
      };
    }
    inst.show();
    return el;
  };

  const fechar = () => inst.hide();
  return { init, abrir, fechar };
})();
