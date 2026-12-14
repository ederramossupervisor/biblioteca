// Conteúdo dos roteiros de visita (Cadernos Formativos ForSuper, GENPRO/SEDU, 2024).
//
// IMPORTANTE: as respostas salvas em cada visita guardam o id do item (ex.: "pront.3").
// Por isso NÃO mude o id de itens existentes nem reordene a numeração: para
// acrescentar um item, use o próximo número livre da seção (a ordem de exibição
// é a ordem da lista). Para tirar um item, apague-o; respostas antigas são ignoradas.
const RoteiroConteudo = (() => {
  const S = (id, titulo, itens, extra = {}) => ({
    id, titulo, ...extra,
    itens: itens.map((texto, i) => ({ id: `${id}.${i + 1}`, texto }))
  });

  // ---------- Blocos reaproveitados nos roteiros da rede estadual ----------
  const B = {
    prontuarios: S('pront', 'Prontuários dos estudantes', [
      'Ficha de Matrícula do SEGES no prontuário, com telefone de contato e as 3 assinaturas (Diretor, ASE e responsável). Matrícula anterior a 2016: conferir se a ficha traz alguma especificidade da época',
      'Menor matriculado por quem não é responsável legal: há Termo de Compromisso de guarda e ele tem menos de 30 dias (se passou, levar ao gestor para ajuste de prazo)',
      'Idade mínima legal respeitada (1º ano do fundamental, EJA fundamental e EJA médio)',
      'Programa Sucesso Escolar: alunos do 6º/7º ano são mesmo público-alvo (distorção idade-série)',
      'Menor no turno noturno: "Declaração para Adolescente Trabalhador" assinada pelos responsáveis',
      'Aluno com NEE: laudo médico no prontuário e professor da educação especial na escola',
      'Atendimento domiciliar: atestados médicos, registro de entrega de atividades e faltas justificadas no SEGES',
      'Documentos pessoais: certidão/RG/passaporte, CPF (e do responsável, se menor), 2 fotos 3x4, comprovante de residência, cartão de vacinação ou declaração da unidade de saúde (até 18 anos)',
      'Histórico escolar parcial: sem rasuras, ano/série coerente com o SEGES, atos autorizativos do CEE de origem, carga horária e componentes, complementação curricular, lacunas na trajetória',
      'Declaração de escolaridade: original sem rasuras, emissão há menos de 30 dias, regime de progressão parcial, ano/série coerente',
      'Item obrigatório de matrícula não entregue: Termo de Compromisso lavrado; prazo de 30 dias monitorado; prazo legal do ajustamento pedagógico não está vencendo (evitar RVE)',
      'Termo de Uso de Imagem assinado pelo estudante e responsável'
    ]),

    ajustamento: S('ajust', 'Ajustamento pedagógico (Classificação, Reclassificação, Avanço)', [
      'Prontuário do aluno tem cópia da ata do ajustamento e a Ata Especial assinada (professores, equipe pedagógica, direção e CASF)',
      'Provas arquivadas no prontuário e, na escola, por 6 meses em local adequado',
      'Processos feitos conforme Res. CEE-ES 3.777/2014 e Portaria SEDU 168-R/2020',
      'Livro de ajustamento: termos de abertura/encerramento, escrituração completa (aluno, ano/série de origem e de destino, data, pedagogo, assinatura do Diretor) e a observação exigida sobre Ata Especial enviada à SRE',
      'Registro do ajustamento escriturado nos Diários de Classe (origem e destino, quando ocorre durante o ano)'
    ]),

    diarios: S('diario', 'Diários de Classe Digitais (SEGES)', [
      'Registro de conteúdos e metodologias de ensino e avaliação',
      'Registro da recuperação paralela (com mudança de pontuação) e da recuperação trimestral',
      'Alinhamento entre Plano de Ensino e Diário de Classe',
      'Registro de alunos promovidos por Classificação, Reclassificação ou Avanço',
      'Registro de alunos amparados por lei quanto às faltas',
      'Diários do trimestre impressos, assinados e arquivados em local que preserva a integridade',
      'Inconformidades já apresentadas aos docentes para correção'
    ]),

    ponto: S('ponto', 'Livros de Ponto (eletrônico, E-docs - Portaria SEDU 018-R/2024)', [
      'Folhas de todos os dias de trabalho do período lançadas e nomeadas corretamente, com modelos adequados',
      'Todos os profissionais relacionados assinaram',
      'Dias lançados conferem com o calendário escolar',
      'Observações e ocorrências diárias preenchidas; atestados médicos e demais documentos entranhados',
      'Termo de abertura (1º dia útil) e de encerramento (último dia útil) entranhados; processos encerrados pelo Diretor ao final do ano'
    ]),

    conselho: S('conselho', 'Atas de Conselho de Classe', [
      'Livro de Atas existe, conforme o Regimento Escolar',
      'Termo de abertura e de encerramento (livros encerrados)',
      'Escrituração descritiva, com detalhe dos alunos promovidos excepcionalmente por decisão do Conselho',
      'Sem rasuras; com data e assinatura dos participantes'
    ]),

    outrosLivros: S('livros', 'Livros e pastas da escola', [
      'Livro/pasta de ocorrências de alunos escriturado pelo Coordenador de turno, conforme o Regimento; atendimentos aos responsáveis arquivados no prontuário',
      'Atas de reunião de pais: termo de abertura/encerramento, objetivos, fatos decididos e assinaturas dos presentes',
      'Pastas de professores e do corpo técnico-pedagógico (contato, formação, documentos e diplomas); Quadros 2 e 3 do automonitoramento preenchidos'
    ]),

    higiene: S('higiene', 'Estrutura, higiene e segurança', [
      'Condições de higiene e segurança conferidas (Quadro 4, Anexo IV do automonitoramento)',
      'Secretaria escolar: acervo documental organizado, em local seguro e salubre, prontuários em ordem alfabética'
    ]),

    docsEscolares: S('docs', 'Escrituração, entrega e registro de documentos escolares (semestral)', [
      'Base legal dos Históricos, Certificados e Diplomas é a vigente à época em que o aluno cursou',
      'Pasta com todos os atos oficiais da escola publicados no DOES, atualizada; atos conferem com o carimbo da escola e estão corretos no SEGES',
      'Nenhum curso, etapa ou modalidade sem ato oficial ou com ato a renovar; Anexo 1 (atos autorizativos) preenchido',
      'Modelos conformes ao Guia de Documentos Escolares (Portaria SEDU 020-R/2023)',
      'Livro de Registro e Controle de entrega de Certificados/Diplomas/Históricos: termos, folhas rubricadas, dados do titulado, assinaturas, data de entrega'
    ]),

    calendarioOrg: S('calorg', 'Calendário e Organização Curricular (início do ano e do semestre na EJA)', [
      'Calendário Escolar do ano aprovado pelo Supervisor Referência e assinado no E-docs; calendários de anos anteriores impressos e arquivados',
      'Organizações Curriculares de todas as etapas e modalidades conforme Portaria SEDU 279-R/2021 e atualizações, lançadas corretamente no SEGES; as de anos anteriores arquivadas',
      'Cursos técnicos: pasta de cada curso com resoluções de autorização/renovação e pareceres',
      'CEEJA (quando houver): documentação conferida'
    ]),

    anuais: S('anual', 'Itens anuais', [
      'Atas de Resultados Finais e Lista de Alunos Concluintes: base legal vigente e prazos da Portaria SEDU 163-R/2018 (envio à SRE até 30/04)',
      'Regimento Escolar elaborado com participação da comunidade e coerente com o PPP e as normas da rede',
      'PPP com todos os elementos (identificação, contexto, gestão, educação inclusiva, proposta pedagógica, plano de ação, autoavaliação)',
      'PAI: relatório do ano vigente, instrumentos aplicados e tabulados, resultados divulgados e ações de melhoria registradas',
      'PDI (somente educação profissional/superior): elementos exigidos presentes'
    ])
  };

  const finalizarRelatorio = S('relat', 'Relatório anual de regulação (fim do ano)', [
    'Relatório reúne os registros de regulação das Atas das VTs e visitas complementares',
    'Assinado pelo Supervisor, equipe gestora (Diretor, CASF e CP), Assessor Pedagógico e Superintendente',
    'Arquivado no drive da SRE e da escola e enviado à GENPRO pelo link da CI do fim do ano'
  ]);

  const ROTEIROS = {
    est_planejamento: {
      nome: 'Aspectos da Regulação Escolar · Planejamento',
      curto: 'Regulação · Planejamento',
      grupo: 'Circuito de Gestão',
      quando: 'VT 03 da etapa de Planejamento (início do ano).',
      fonte: 'Caderno 3, bloco B (itens 3 e 4)',
      secoes: [
        S('est-pl-antes', 'Antes da visita', [
          'Analisar o instrumento de automonitoramento preenchido pela escola',
          'Extrair do SEGES o Mapa de Classe Anual e o Quadro Totalizador (nº de alunos por sala conforme Res. CEE-ES 3.777/2014)',
          'Ter em mãos o instrumento de monitoramento do Supervisor (I.M.R.) para preencher'
        ]),
        S('est-pl-foco', 'Orientações desta visita', [
          'Orientar a equipe gestora sobre a atualização do PPP',
          'Orientar a produção das Atas de Resultados Finais e das Listas de Alunos Concluintes',
          'Verificar a escrituração dos Livros de Ponto (registro eletrônico no E-docs)',
          'Registrar os encaminhamentos de cada situação apresentada, orientando a equipe sobre o automonitoramento'
        ]),
        B.prontuarios, B.ajustamento, B.ponto, B.calendarioOrg, B.anuais,
        S('est-pl-depois', 'Depois da visita', [
          'Preencher o instrumento de monitoramento sobre aspectos de regulação das escolas estaduais',
          'Anexar o instrumento à Ata da VT-3 no Sigae'
        ])
      ]
    },

    est_execucao: {
      nome: 'Aspectos da Regulação Escolar · Execução',
      curto: 'Regulação · Execução',
      grupo: 'Circuito de Gestão',
      quando: 'VT de Aspectos da Regulação Escolar das etapas Execução I (VT 02), Execução II (VT 01) e Execução III (VT 01).',
      fonte: 'Caderno 3, bloco B (itens 3 e 4)',
      secoes: [
        S('est-ex-antes', 'Antes da visita', [
          'Analisar novamente o instrumento de automonitoramento da escola',
          'Rever os encaminhamentos da visita anterior e o que ficou pendente'
        ]),
        S('est-ex-foco', 'Orientações desta visita', [
          'Verificar os documentos dos estudantes',
          'Orientar sobre ajustamento pedagógico e regularização de vida escolar',
          'Buscar informações sobre a produção das Listas de Alunos Concluintes e das Atas de Resultados Finais',
          'Verificar o ponto eletrônico da escola'
        ]),
        B.prontuarios, B.ajustamento, B.diarios, B.ponto, B.conselho, B.outrosLivros, B.higiene,
        { ...B.docsEscolares, titulo: 'Se for início de semestre: documentos escolares' },
        { ...B.calendarioOrg, titulo: 'Se for início de semestre (EJA): calendário e organização curricular' },
        S('est-ex-depois', 'Depois da visita', [
          'Orientações necessárias dadas e registradas',
          'Preencher o instrumento de monitoramento e anexá-lo à Ata de Reunião no Sigae',
          'Transformar as pendências em tarefas com prazo (botão abaixo)'
        ])
      ]
    }
    ,
    vt_diagnostico: {
      nome: 'Diagnóstico e identificação de desafios',
      curto: 'Diagnóstico',
      grupo: 'Circuito de Gestão',
      quando: 'VT 01 da etapa de Planejamento.',
      fonte: 'Cronograma 2026 (temática); itens-base',
      rascunho: true,
      secoes: [
        S('dg-antes', 'Antes da visita', [
          'Levantar os dados da escola do ano anterior (resultados, frequência, aprovação e reprovação, aulas dadas)',
          'Ler o Plano de Ação do ano anterior e as pendências deixadas na última VT'
        ]),
        S('dg-durante', 'Durante a visita', [
          'Conduzir com a equipe gestora e a equipe escolar a identificação dos principais desafios, a partir dos dados',
          'Conferir se professores e equipe pedagógica participaram do diagnóstico, e não só a direção',
          'Priorizar os desafios e registrar as causas apontadas pela equipe',
          'Anotar o que a escola precisa de apoio da SRE ou da SEDU'
        ]),
        S('dg-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae',
          'Guardar os desafios priorizados para conferir na VT de aprimoramento do Plano de Ação'
        ])
      ]
    },

    vt_aprimoramento: {
      nome: 'Aprimoramento do Plano de Ação',
      curto: 'Aprimoramento do Plano',
      grupo: 'Circuito de Gestão',
      quando: 'VT 02 da etapa de Planejamento (antes da postagem da versão final do Plano de Ação).',
      fonte: 'Cronograma 2026 (temática); itens-base',
      rascunho: true,
      secoes: [
        S('ap-antes', 'Antes da visita', [
          'Ler a 1ª versão do Plano de Ação postada pela escola',
          'Ter em mãos os desafios priorizados no diagnóstico'
        ]),
        S('ap-durante', 'Durante a visita', [
          'As ações respondem aos desafios identificados no diagnóstico',
          'Cada ação tem responsável, prazo e forma de acompanhar o resultado',
          'As metas são claras e possíveis de cumprir',
          'Orientar os ajustes necessários e combinar quem os fará, antes da versão final'
        ]),
        S('ap-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae',
          'Acompanhar se a escola postou a versão final no prazo'
        ])
      ]
    },

    vt_analise: {
      nome: 'Análise da execução do Plano de Ação',
      curto: 'Análise da execução',
      grupo: 'Circuito de Gestão',
      quando: 'VT 01 da etapa Execução I.',
      fonte: 'Cronograma 2026 (temática); itens-base',
      rascunho: true,
      secoes: [
        S('an-antes', 'Antes da visita', [
          'Consultar o andamento das ações do Plano e os dados do Circuito (aulas dadas, frequência e notas)',
          'Rever os encaminhamentos da VT anterior'
        ]),
        S('an-durante', 'Durante a visita', [
          'Levantar com a equipe o que foi executado, o que está atrasado e o que não começou',
          'Identificar os entraves de cada ação atrasada',
          'Orientar ajustes e combinar prazos',
          'Registrar o que a escola pede de apoio da SRE'
        ]),
        S('an-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae, com os encaminhamentos e prazos',
          'Transformar as pendências em tarefas (botão abaixo)'
        ])
      ]
    },

    vt_reflexao: {
      nome: 'Reflexão sobre a incidência das ações',
      curto: 'Reflexão sobre as ações',
      grupo: 'Circuito de Gestão',
      quando: 'Execução I (VT 03), Execução II (VT 02) e Execução III (VT 02).',
      fonte: 'Cronograma 2026 (temática); itens-base',
      rascunho: true,
      secoes: [
        S('rf-antes', 'Antes da visita', [
          'Levantar os indicadores da escola antes e depois das ações já executadas',
          'Rever as ações do Plano que já foram realizadas'
        ]),
        S('rf-durante', 'Durante a visita', [
          'Discutir com a equipe se as ações realizadas estão mudando os resultados',
          'Separar as ações que estão funcionando das que precisam ser ajustadas ou trocadas',
          'Ouvir professores e equipe pedagógica, não só a direção',
          'Combinar com a equipe os ajustes e quem fará cada um'
        ]),
        S('rf-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae, com os ajustes combinados',
          'Acompanhar os ajustes na próxima VT'
        ])
      ]
    },

    vt_tempo_integral: {
      nome: 'Específica para as Escolas em Tempo Integral',
      curto: 'Tempo Integral',
      grupo: 'Circuito de Gestão',
      quando: 'Só escolas em tempo integral: Execução I (VT 04) e Execução II (VT 03).',
      fonte: 'Cronograma 2026 (temática); itens-base',
      rascunho: true,
      secoes: [
        S('ti-antes', 'Antes da visita', [
          'Obter a Instrução Técnica desta VT com o Assessor Pedagógico ou a SEDU',
          'Rever o Plano de Ação da escola e os registros da última VT'
        ]),
        S('ti-durante', 'Durante a visita', [
          'Verificar os itens específicos do tempo integral previstos na Instrução Técnica',
          'Registrar com a equipe as dificuldades próprias do tempo integral',
          'Orientar ajustes e combinar prazos'
        ]),
        S('ti-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae'
        ])
      ]
    },

    vt_prioritarias: {
      nome: 'Exclusiva para as Escolas Prioritárias',
      curto: 'Escolas Prioritárias',
      grupo: 'Circuito de Gestão',
      quando: 'Só escolas prioritárias: Execução I (VT 05), Execução II (VT 04) e Execução III (VT 04).',
      fonte: 'Cronograma 2026 (temática); itens-base',
      rascunho: true,
      secoes: [
        S('pr-antes', 'Antes da visita', [
          'Obter a Instrução Técnica desta VT com o Assessor Pedagógico ou a SEDU',
          'Rever os resultados da escola e o que ficou combinado na VT anterior'
        ]),
        S('pr-durante', 'Durante a visita', [
          'Verificar os itens específicos das escolas prioritárias previstos na Instrução Técnica',
          'Conferir o andamento das ações voltadas aos pontos mais críticos da escola',
          'Orientar ajustes e combinar prazos'
        ]),
        S('pr-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae',
          'Transformar as pendências em tarefas (botão abaixo)'
        ])
      ]
    },

    vt_smar: {
      nome: 'SMAR · N1 Análise dos resultados',
      curto: 'SMAR · N1',
      grupo: 'Circuito de Gestão',
      quando: 'VT da SMAR I (junho) e da SMAR II (setembro/outubro), após a preparação e homologação dos relatórios.',
      fonte: 'Cronograma 2026 (temática); itens-base',
      rascunho: true,
      secoes: [
        S('sm-antes', 'Antes da visita', [
          'Obter o relatório da SMAR da escola (resultados do período, com a data de corte)',
          'Separar os indicadores que mais chamam atenção'
        ]),
        S('sm-durante', 'Durante a visita', [
          'Analisar os resultados com a equipe gestora e a equipe escolar',
          'Identificar o que melhorou, o que piorou e por quê, segundo a equipe',
          'Registrar os pontos que a escola quer levar para a revisão do Plano de Ação'
        ]),
        S('sm-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae',
          'Levar a análise das escolas para a reunião de análise de resultados da regional (N2)'
        ])
      ]
    },

    vt_correcao: {
      nome: 'Correção de Rotas · Revisão do Plano de Ação',
      curto: 'Correção de Rotas',
      grupo: 'Circuito de Gestão',
      quando: 'VT da etapa Correção de Rotas I (junho/julho) e Correção de Rotas II (outubro).',
      fonte: 'Cronograma 2026 (temática); Caderno 3 (itens de regulação)',
      rascunho: true,
      secoes: [
        S('cr-antes', 'Antes da visita', [
          'Rever os resultados da SMAR da escola e o andamento do Plano de Ação'
        ]),
        S('cr-durante', 'Durante a visita', [
          'Revisar com a equipe quais ações manter, ajustar ou substituir',
          'Conferir se as metas ainda fazem sentido diante dos resultados',
          'Combinar quem faz cada ajuste e até quando'
        ]),
        S('cr-regulacao', 'Regulação, se a escola ainda tiver pendências (Caderno 3)', [
          'Orientar a equipe quanto à finalização da atualização do PPP',
          'Verificar o ponto eletrônico da escola'
        ]),
        S('cr-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae, com as alterações do Plano acordadas'
        ])
      ]
    },

    vt_balanco: {
      nome: 'Balanço da Execução do Plano de Ação',
      curto: 'Balanço da Execução',
      grupo: 'Circuito de Gestão',
      quando: 'VT 03 da etapa Execução III (fim do ano, antes do fechamento da execução do Plano).',
      fonte: 'Cronograma 2026 (temática); Caderno 3 (relatório anual)',
      rascunho: true,
      secoes: [
        S('bl-antes', 'Antes da visita', [
          'Levantar o andamento de todas as ações do Plano no ano',
          'Reunir os resultados do ano e as metas definidas'
        ]),
        S('bl-durante', 'Durante a visita', [
          'Classificar com a equipe cada ação do Plano: feita, parcial ou não feita',
          'Comparar os resultados alcançados com as metas',
          'Registrar o que facilitou e o que dificultou a execução',
          'Anotar o que a escola deve levar para o Plano do ano seguinte'
        ]),
        S('bl-depois', 'Depois da visita', [
          'Registrar a ata da VT no Sigae'
        ]),
        finalizarRelatorio
      ]
    }
  };

  // Escolhe o roteiro pela etapa e pela temática da VT cadastrada no Circuito
  const tipoDaVt = (etapa, tematica) => {
    const sem = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const e = sem(etapa), t = sem(tematica);
    if (t.includes('regulacao')) return e.startsWith('planejamento') ? 'est_planejamento' : 'est_execucao';
    if (t.includes('diagnostico')) return 'vt_diagnostico';
    if (t.includes('aprimoramento')) return 'vt_aprimoramento';
    if (t.includes('analise da execucao')) return 'vt_analise';
    if (t.includes('reflexao')) return 'vt_reflexao';
    if (t.includes('tempo integral')) return 'vt_tempo_integral';
    if (t.includes('prioritaria')) return 'vt_prioritarias';
    if (t.includes('analise dos resultados')) return 'vt_smar';
    if (t.includes('revisao do plano')) return 'vt_correcao';
    if (t.includes('balanco')) return 'vt_balanco';
    return null;
  };

  const itensDe = r => r.secoes.flatMap(s => s.itens.map(i => ({ ...i, secao: s.titulo })));

  return { ROTEIROS, itensDe, tipoDaVt, AVISO_RASCUNHO: 'Roteiro-base montado a partir da temática desta VT no Cronograma 2026. Os documentos que tenho não detalham o que fazer nela: confira a Instrução Técnica da VT e ajuste os itens.' };
})();
