// Notas guardadas no aparelho quando não há internet; são enviadas quando a conexão volta.
const FilaNotas = (() => {
  const BANCO = 'supervisao-fila';
  const LOJA = 'notas';
  let sincronizando = null;

  const abrir = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(BANCO, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(LOJA, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const operar = async (modo, fn) => {
    const db = await abrir();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LOJA, modo);
      const r = fn(tx.objectStore(LOJA));
      tx.oncomplete = () => { db.close(); resolve(r?.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    });
  };

  const guardar = item => operar('readwrite', s => s.put({ ...item, criado: item.criado ?? Date.now() }));
  const listar = () => operar('readonly', s => s.getAll()).then(l => (l ?? []).sort((a, b) => a.criado - b.criado)).catch(() => []);
  const remover = id => operar('readwrite', s => s.delete(id));

  const eRede = e => !navigator.onLine || /failed to fetch|networkerror|network request failed|load failed|fetch/i.test(`${e?.message ?? e}`);

  // Grava a nota no banco. "novo" tenta inserir; se já existir (envio repetido), atualiza.
  const gravar = async (dados, novo) => {
    const tabela = Db.client.from('notas');
    if (novo) {
      const { error } = await tabela.insert(dados);
      if (!error) return;
      if (error.code !== '23505') throw error;
    }
    const { id, ...resto } = dados;
    const { error } = await tabela.update(resto).eq('id', id);
    if (error) throw error;
  };

  const enviarItem = async item => {
    for (const a of item.audios.novos) { await AudioNota.subir(a); }
    for (const f of item.fotos.novos) { await FotoNota.subir(f); }
    await guardar(item);   // lembra dos caminhos já enviados, se algo falhar depois
    const audios = [...item.audios.mantidos, ...item.audios.novos]
      .map(({ caminho, mime, duracao, transcricao }) => ({ caminho, mime, duracao, ...(transcricao && { transcricao }) }));
    const fotos = [...item.fotos.mantidos, ...item.fotos.novos].map(({ caminho }) => ({ caminho }));
    await gravar({ ...item.dados, audios, fotos }, item.novo);
    AudioNota.apagar(item.audios.removidos);
    FotoNota.apagar(item.fotos.removidos);
  };

  // Devolve quantas notas foram enviadas
  const sincronizar = () => {
    if (sincronizando) return sincronizando;
    sincronizando = (async () => {
      if (!navigator.onLine) return 0;
      let enviadas = 0;
      for (const item of await listar()) {
        try {
          await enviarItem(item);
          await remover(item.id);
          enviadas++;
        } catch (e) {
          console.warn('Nota pendente não enviada:', e);
          if (eRede(e)) break;
          await guardar({ ...item, erro: e.message });
        }
      }
      return enviadas;
    })().finally(() => { sincronizando = null; });
    return sincronizando;
  };

  return { guardar, listar, remover, sincronizar, gravar, eRede };
})();
