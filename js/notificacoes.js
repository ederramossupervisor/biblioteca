// Notificações push deste aparelho (Android e computador)
const Notificacoes = (() => {
  const urlFuncao = () => `${CONFIG.SUPABASE_URL}/functions/v1/lembretes`;

  const suportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const b64ParaBytes = b64 => {
    const base = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(base), c => c.charCodeAt(0));
  };

  const registro = () => navigator.serviceWorker.ready;

  // 'nao-suportado' | 'bloqueado' | 'ativo' | 'inativo'
  const estado = async () => {
    if (!suportado()) return 'nao-suportado';
    if (Notification.permission === 'denied') return 'bloqueado';
    const sub = await (await registro()).pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'ativo' : 'inativo';
  };

  const chavePublica = async () => {
    const r = await fetch(urlFuncao());
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.publicKey) throw new Error(j.erro || 'Não foi possível obter a chave das notificações.');
    return j.publicKey;
  };

  const nomeDispositivo = () => {
    const ua = navigator.userAgent;
    const so = /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Aparelho';
    const nav = /Edg\//.test(ua) ? 'Edge' : /Firefox/i.test(ua) ? 'Firefox' : /Chrome/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : 'Navegador';
    return `${so} / ${nav}`;
  };

  const QUER = 'notif-quer';   // o usuário ativou e não desativou de propósito

  const guardar = async sub => {
    const j = sub.toJSON();
    const { error } = await Db.client.from('push_subscriptions').upsert(
      { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo: nomeDispositivo() },
      { onConflict: 'endpoint' }
    );
    if (error) throw error;
  };

  const ativar = async () => {
    const permissao = await Notification.requestPermission();
    if (permissao !== 'granted') throw new Error('A permissão não foi concedida.');
    const reg = await registro();
    const antiga = await reg.pushManager.getSubscription();
    if (antiga) {
      // garante inscrição com a chave atual e não deixa a antiga sobrando no banco
      await Db.client.from('push_subscriptions').delete().eq('endpoint', antiga.endpoint);
      await antiga.unsubscribe();
    }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ParaBytes(await chavePublica())
    });
    await guardar(sub);
    try { localStorage.setItem(QUER, '1'); } catch (_) {}
  };

  const desativar = async () => {
    try { localStorage.removeItem(QUER); } catch (_) {}
    const sub = await (await registro()).pushManager.getSubscription();
    if (!sub) return;
    await Db.client.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  };

  // Ao abrir o app: refaz sozinho a inscrição que o navegador/Android descartou
  // (só é possível sem perguntar se a permissão continua concedida) e devolve ao
  // banco a que o servidor tenha apagado por considerá-la vencida.
  const sincronizar = async () => {
    if (!suportado() || Notification.permission !== 'granted') return;
    const reg = await registro();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      let quer = false;
      try { quer = localStorage.getItem(QUER) === '1'; } catch (_) {}
      if (!quer) return;
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: b64ParaBytes(await chavePublica())
      });
    }
    await guardar(sub);
  };

  // Aviso na tela Hoje quando o aparelho tinha notificações e perdeu
  const aviso = async () => {
    if (!suportado()) return '';
    let quer = false;
    try { quer = localStorage.getItem(QUER) === '1'; } catch (_) {}
    if (!quer || (await estado()) === 'ativo') return '';
    return '<p><a class="texto-alerta" href="#lembretes"><i class="bi bi-bell-slash"></i> As notificações deste aparelho foram desativadas. Toque para reativar.</a></p>';
  };

  const testar = async () => {
    const { data } = await Db.client.auth.getSession();
    const r = await fetch(urlFuncao(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao: 'teste', token: data.session?.access_token })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Falha ao enviar o teste.');
    if (!j.total) throw new Error('Nenhum aparelho está com as notificações ativadas.');
    if (!j.ok) throw new Error('O envio falhou. Desative e ative as notificações de novo.');
    return j;
  };

  return { suportado, estado, ativar, desativar, testar, sincronizar, aviso };
})();
