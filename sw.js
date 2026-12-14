const VERSAO = 'supervisao-v25';
const SHELL = [
  './', 'index.html', 'manifest.json', 'css/style.css',
  'js/config.js', 'js/utils.js', 'js/db.js', 'js/auth.js', 'js/email.js',
  'js/tarefas.js', 'js/audio-nota.js', 'js/foto-nota.js', 'js/fila-notas.js', 'js/exportar-nota.js', 'js/transcricao-worker.js', 'js/notas.js', 'js/agenda.js', 'js/conta.js', 'js/roteiro-conteudo.js', 'js/roteiro.js', 'js/circuito.js', 'js/hoje.js',
  'js/drive.js', 'js/links.js', 'js/edocs.js', 'js/legislacoes.js', 'js/leitura.js', 'js/lote.js', 'js/modelos.js', 'js/biblioteca.js', 'js/pareceres.js', 'js/lote-pareceres.js', 'js/notificacoes.js', 'js/lembretes.js', 'js/busca.js', 'js/app.js'
];
const CDN = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Arquivos do próprio app: rede primeiro, cache como reserva
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req).then(res => {
        const copia = res.clone();
        caches.open(VERSAO).then(c => c.put(req, copia));
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match('index.html')))
    );
    return;
  }

  // Bibliotecas e fontes: cache primeiro
  if (CDN.includes(url.hostname)) {
    e.respondWith(
      caches.match(req).then(r => r || fetch(req).then(res => {
        const copia = res.clone();
        caches.open(VERSAO).then(c => c.put(req, copia));
        return res;
      }))
    );
  }
  // Supabase e demais: não intercepta
});

// ---------- Notificações push ----------
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Supervisão', {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    tag: d.tag || undefined,
    data: { url: d.url || './#hoje' }
  }));
});

// Se o navegador trocar a inscrição, tenta renová-la; o app a devolve ao banco na próxima abertura
self.addEventListener('pushsubscriptionchange', e => {
  const opcoes = e.oldSubscription && e.oldSubscription.options;
  if (!opcoes) return;
  e.waitUntil(self.registration.pushManager.subscribe(opcoes).catch(() => {}));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const alvo = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(janelas => {
      for (const j of janelas) {
        if (j.url.startsWith(self.registration.scope)) {
          return j.focus().then(c => (c && c.navigate ? c.navigate(alvo).catch(() => c) : c));
        }
      }
      return self.clients.openWindow(alvo);
    })
  );
});
