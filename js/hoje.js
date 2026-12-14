const Hoje = (() => {
  const JANELA_SEM_NOTA_DIAS = 14;   // só avisa de visitas sem nota dos últimos 14 dias
  const MAX_SEM_NOTA = 5;

  // Notas das visitas: quais já existem, quais ficaram para trás e quantas aguardam envio.
  // Se algo falhar, a tela Hoje continua funcionando sem esses avisos.
  const situacaoNotas = async (hoje, visitasHoje) => {
    try {
      const inicio = Utils.paraISO(new Date(Date.now() - JANELA_SEM_NOTA_DIAS * 864e5));
      const { data: passadas, error } = await Db.client.from('agendamentos').select('*, escolas(nome)')
        .eq('cancelado', false).lt('data', hoje).gte('data', inicio)
        .order('data', { ascending: false }).order('hora_inicio', { ascending: false });
      if (error) throw error;
      const comNota = await Agenda.comNota([...visitasHoje, ...passadas].map(a => a.id));
      const aguardando = (await FilaNotas.listar().catch(() => [])).length;
      return {
        comNota,
        semNota: comNota ? passadas.filter(a => !comNota.has(a.id)) : [],
        aguardando
      };
    } catch (e) {
      console.error(e);
      return { comNota: null, semNota: [], aguardando: 0 };
    }
  };

  const render = async view => {
    const hoje = Utils.hojeISO();
    const inicioDia = new Date(`${hoje}T00:00:00`);
    const fimDia = new Date(inicioDia.getTime() + 86400000);
    const [ag, ta, le] = await Promise.all([
      Db.client.from('agendamentos').select('*, escolas(nome)')
        .eq('cancelado', false).gte('data', hoje).order('data').order('hora_inicio').limit(6),
      Db.client.from('tarefas').select('*, escolas(nome), agendamentos(data)')
        .eq('status', 'pendente')
        .order('prazo', { ascending: true, nullsFirst: false }).limit(8),
      Db.client.from('lembretes').select('*')
        .gte('data_hora', inicioDia.toISOString()).lt('data_hora', fimDia.toISOString()).order('data_hora')
    ]);
    if (ag.error) throw ag.error;
    if (ta.error) throw ta.error;
    if (le.error) throw le.error;

    const semVeiculo = ag.data.filter(a => Agenda.precisaVeiculo(a) && !a.veiculo_solicitado).length;

    const [avisoCircuito, notas, avisoNotif] = await Promise.all([
      Circuito.aviso().catch(e => { console.error(e); return ''; }),
      situacaoNotas(hoje, ag.data.filter(a => a.data === hoje)),
      Notificacoes.aviso().catch(() => '')
    ]);

    // Só as visitas de hoje mostram se já têm nota
    const temNota = a => (notas.comNota && a.data === hoje ? notas.comNota.has(a.id) : undefined);
    const semNota = notas.semNota.slice(0, MAX_SEM_NOTA);

    const avisoEnvio = notas.aguardando
      ? `<p><a class="texto-alerta" href="#notas"><i class="bi bi-cloud-upload"></i> ${notas.aguardando} ${notas.aguardando > 1 ? 'notas aguardam' : 'nota aguarda'} envio</a></p>`
      : '';

    view.innerHTML = `
      <div class="cabecalho">
        <h1 class="data-hoje">${Utils.dataLonga(new Date())}</h1>
      </div>

      ${avisoNotif}
      ${avisoCircuito}
      ${avisoEnvio}

      <h2 class="secao">Próximas visitas</h2>
      ${ag.data.length ? `<ul class="lista">${ag.data.map(a => Agenda.itemHtml(a, { temNota: temNota(a) })).join('')}</ul>` : Utils.vazio('Nenhuma visita agendada.')}
      <div class="rodape-secao">
        ${semVeiculo ? `<span class="texto-alerta"><i class="bi bi-car-front"></i> ${semVeiculo} sem veículo solicitado</span>` : '<span></span>'}
        <a href="#agenda">Ver agenda</a>
      </div>

      ${semNota.length ? `
        <h2 class="secao">Visitas sem nota <span class="contagem">${notas.semNota.length}</span></h2>
        <ul class="lista">${semNota.map(a => Agenda.itemHtml(a, { temNota: false, compacto: true })).join('')}</ul>
        <div class="rodape-secao">
          <span class="small text-secondary">${notas.semNota.length > MAX_SEM_NOTA ? `Mostrando ${MAX_SEM_NOTA} de ${notas.semNota.length}. ` : ''}Últimos ${JANELA_SEM_NOTA_DIAS} dias</span>
          <a href="#agenda">Ver agenda</a>
        </div>` : ''}

      ${le.data.length ? `<h2 class="secao">Lembretes de hoje</h2><ul class="lista">${le.data.map(Lembretes.itemHtml).join('')}</ul><div class="rodape-secao"><span></span><a href="#lembretes">Ver lembretes</a></div>` : ''}

      <h2 class="secao">Tarefas pendentes</h2>
      <div id="hoje-tarefas">${ta.data.length ? `<ul class="lista">${ta.data.map(Tarefas.itemHtml).join('')}</ul>` : Utils.vazio('Tudo em dia.', 'Nenhuma tarefa pendente.')}</div>
      <div class="rodape-secao"><span></span><a href="#tarefas">Ver todas as tarefas</a></div>`;

    const recarregar = () => render(view);
    const visitas = [...ag.data, ...semNota];
    Agenda.ligarVeiculo(view, ag.data, recarregar);
    Agenda.ligarNotas(view, visitas, recarregar);
    Agenda.ligarTarefas(view, visitas, recarregar);
    Roteiro.ligarVisitas(view, visitas);
    Tarefas.ligar(view.querySelector('#hoje-tarefas'), ta.data, recarregar);
  };

  return { render };
})();
