const Email = (() => {
  const saudacao = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Bom dia.' : h < 18 ? 'Boa tarde.' : 'Boa noite.';
  };

  // ags: agendamentos com a escola junto (a.escolas.nome)
  const gerar = ags => {
    const ordenados = [...ags].sort((a, b) => (a.data + a.hora_inicio).localeCompare(b.data + b.hora_inicio));
    const blocos = ordenados.map(a =>
      `Destino: ${a.escolas?.nome ?? ''}\n` +
      `Horário: ${Utils.fmtHora(a.hora_inicio)} às ${Utils.fmtHora(a.hora_fim)}\n` +
      `Data: ${Utils.fmtData(a.data)}\n` +
      `Finalidade: ${a.finalidade}`
    );
    const corpo = `Prezadas,\n${saudacao()}\n\nSolicito agendamento de veículo conforme cronograma abaixo:\n${blocos.join('\n\n')}`;
    return { assunto: 'Agendamento de Veículo', corpo };
  };

  const abrir = (ags, aoSolicitar) => {
    const { assunto, corpo } = gerar(ags);
    const el = Modal.abrir({
      titulo: 'E-mail de agendamento de veículo',
      corpo: `
        <label class="form-label" for="em-assunto">Assunto</label>
        <input id="em-assunto" class="form-control mb-3" value="${Utils.esc(assunto)}">
        <label class="form-label" for="em-corpo">Texto</label>
        <textarea id="em-corpo" class="form-control texto-email" rows="${Math.min(22, 7 + ags.length * 5)}">${Utils.esc(corpo)}</textarea>
        <p class="small text-secondary mt-2 mb-0">O “Atenciosamente” e a assinatura já ficam no seu e-mail.</p>`,
      rodape: `
        <button type="button" class="btn btn-light me-auto" id="em-solicitado"><i class="bi bi-check2"></i> Marcar como solicitado</button>
        <button type="button" class="btn btn-outline-primary" id="em-copiar"><i class="bi bi-clipboard"></i> Copiar</button>
        <button type="button" class="btn btn-primary" id="em-abrir"><i class="bi bi-envelope"></i> Abrir no e-mail</button>`
    });

    const valores = () => ({
      assunto: el.querySelector('#em-assunto').value,
      corpo: el.querySelector('#em-corpo').value
    });

    el.querySelector('#em-copiar').onclick = async () => {
      try {
        await navigator.clipboard.writeText(valores().corpo);
        Utils.toast('Texto copiado.');
      } catch (e) {
        el.querySelector('#em-corpo').select();
        Utils.toast('Selecione o texto e copie manualmente.', 'erro');
      }
    };

    el.querySelector('#em-abrir').onclick = () => {
      const v = valores();
      const para = CONFIG.EMAIL_VEICULO || '';
      const q = `subject=${encodeURIComponent(v.assunto)}&body=${encodeURIComponent(v.corpo.replace(/\n/g, '\r\n'))}`;
      window.location.href = `mailto:${para}?${q}`;
    };

    el.querySelector('#em-solicitado').onclick = async () => {
      try {
        await aoSolicitar(ags.map(a => a.id));
        Modal.fechar();
        Utils.toast('Marcado como solicitado.');
      } catch (e) { Utils.erro(e); }
    };
  };

  return { gerar, abrir };
})();
