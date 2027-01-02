// Calixteca – Service Worker (shell completo + cache sob demanda para libs pesadas + cache de imagens/capas + notificação do cronômetro)
const CACHE_NAME = 'leituras-v61';
const RUNTIME_CACHE_NAME = 'leituras-runtime-v15';

// App shell: tudo que o app precisa pra funcionar offline logo de cara.
// Instalado eagerly (cache.addAll) — por isso fica restrito a recursos
// essenciais e leves; libs pesadas específicas de uma função ficam de
// fora daqui (ver RUNTIME_PATTERNS) pra não travar a instalação do SW
// se um CDN estiver lento/fora do ar.
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/variables.css',
  './css/layout.css',
  './css/livros.css',
  './css/leitura.css',
  './css/leitor.css',
  './css/dashboard.css',
  './css/biblioteca.css',
  './css/avaliacao.css',
  './css/auditoria.css',
  './css/estatisticas.css',
  './css/metas.css',
  './css/anotacoes.css',
  './css/desejos.css',
  './css/exportar.css',
  './css/configuracoes.css',
  './css/retrospectiva.css',
  './css/card-dia.css',
  './css/skeleton.css',
  './css/dark-mode.css',
  './css/splash.css',
  './css/login.css',
  './css/instalar-app.css',
  './css/temas.css',
  './js/instalar-app.js',
  './js/supabase-client.js',
  './js/icones-arte.js',
  './js/perfil.js',
  './js/circulo.js',
  './js/circulo-pagina.js',
  './js/util.js',
  './js/avaliacao.js',
  './js/bingo-dados.js',
  './js/seletor-icones.js',
  './js/api.js',
  './js/auth.js',
  './js/db.js',
  './js/fila-offline.js',
  './js/classificacao.js',
  './js/livros.js',
  './js/ocr.js',
  './js/cronometro-bloqueio.js',
  './js/leitura.js',
  './js/dashboard.js',
  './js/biblioteca.js',
  './js/estatisticas.js',
  './js/retrospectiva.js',
  './js/card-dia.js',
  './js/calendario.js',
  './js/mapa.js',
  './js/metas.js',
  './js/conquistas.js',
  './js/anotacoes.js',
  './js/desejos.js',
  './js/exportar.js',
  './js/configuracoes.js',
  './js/temas.js',
  './js/tema-sazonal.js',
  './js/sync-status.js',
  './js/lembretes.js',
  './js/auditoria.js',
  './js/leitor.js',
  './js/app.js',
  './audio/silencio.wav',
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/js/bootstrap.bundle.min.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
  'https://unpkg.com/dexie@3.2.4/dist/dexie.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

// Libs pesadas e usadas só por funções específicas (OCR, leitor de EPUB,
// scanner de código de barras, exportação de imagem, fontes do Google).
// Cacheadas em cache-first assim que forem pedidas pela primeira vez, sem
// entrar no install — evita que o SW inteiro falhe se um desses CDNs
// estiver indisponível no momento da instalação.
const RUNTIME_PATTERNS = [
  '@supabase/supabase-js',
  'tesseract.js',
  'quagga2',
  'html2canvas',
  'jszip',
  'epubjs',
  'open-dyslexic',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

// Instalação: força ativação imediata
self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      // Um arquivo faltando não pode derrubar a instalação inteira do SW.
      Promise.allSettled(ASSETS.map(asset => cache.add(asset)))
    )
  );
});

// Ativação: limpa caches antigos (de qualquer versão) e assume controle de todos os clientes
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_NAME && key !== RUNTIME_CACHE_NAME).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Interceptação de rede
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = request.url;

  const isShellAsset = ASSETS.includes(url);
  const isFont = url.endsWith('.woff2') || url.endsWith('.woff') || url.endsWith('.ttf');
  // Qualquer requisição de imagem (capas de livro vindas do Google Drive, Google
  // Books, etc.) entra no cache de runtime também — elas não mudam depois de
  // publicadas, então cache-first evita rebaixar a mesma capa toda vez que a
  // Biblioteca/Dashboard é aberta.
  const isImage = request.destination === 'image';
  const isRuntimeAsset = !isShellAsset && (isImage || RUNTIME_PATTERNS.some(padrao => url.includes(padrao)));

  // Qualquer coisa fora do shell/fontes/libs pesadas conhecidas: deixa o
  // navegador buscar normalmente, sem qualquer interferência (ex.: as
  // chamadas pro Google Apps Script nunca passam por aqui).
  if (!isShellAsset && !isFont && !isRuntimeAsset) {
    return;
  }

  const cacheName = isRuntimeAsset ? RUNTIME_CACHE_NAME : CACHE_NAME;

  // Cache-first com atualização em background
  event.respondWith(
    caches.match(request).then(cached => {
      const fetchPromise = fetch(request).then(response => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(cacheName).then(cache => cache.put(request, clone));
        }
        return response;
      }).catch(() => cached); // fallback offline

      return cached || fetchPromise;
    })
  );
});

// ---------- Notificação do cronômetro de leitura (tela bloqueada) ----------
// Botões Pausar/Retomar da notificação persistente da sessão. O clique acorda
// este service worker mesmo com a página congelada ou morta: gravamos o
// evento com o horário EXATO do toque em IndexedDB (service worker não tem
// localStorage), avisamos as páginas abertas e trocamos a notificação para o
// estado oposto — sem abrir/focar o app à força num toque de botão. A página
// reconcilia depois, valendo pelo horário do toque (js/cronometro-bloqueio.js).
// Nomes abaixo em sincronia com js/cronometro-bloqueio.js.
const CRONOMETRO_DB = 'calixteca-cronometro';
const CRONOMETRO_STORE = 'eventos';
const CRONOMETRO_TAG = 'calixteca-sessao';

function cronometroAbrirBanco() {
  return new Promise((resolve, reject) => {
    const pedido = indexedDB.open(CRONOMETRO_DB, 1);
    pedido.onupgradeneeded = () => {
      const db = pedido.result;
      if (!db.objectStoreNames.contains(CRONOMETRO_STORE)) {
        db.createObjectStore(CRONOMETRO_STORE, { keyPath: 'id', autoIncrement: true });
      }
    };
    pedido.onsuccess = () => resolve(pedido.result);
    pedido.onerror = () => reject(pedido.error);
  });
}

async function cronometroGravarEvento(evento) {
  const db = await cronometroAbrirBanco();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(CRONOMETRO_STORE, 'readwrite');
    tx.objectStore(CRONOMETRO_STORE).add(evento);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

self.addEventListener('notificationclick', (event) => {
  const dados = (event.notification && event.notification.data) || {};
  if (dados.tipo !== 'calixteca-sessao') return;

  const acao = event.action;
  if (acao === 'pausar' || acao === 'retomar') {
    const quando = Date.now();
    const rodandoAgora = acao === 'retomar';
    const tituloLivro = dados.titulo || 'Leitura';
    event.waitUntil((async () => {
      await cronometroGravarEvento({
        tipo: acao,
        quando,
        dono: dados.dono || 'leitura',
        sessaoId: dados.sessaoId || null
      });
      // Avisa as páginas abertas para reconciliarem na hora, se estiverem vivas.
      const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      janelas.forEach(janela => {
        try {
          janela.postMessage({
            tipo: 'calixteca-cronometro-evento',
            evento: { tipo: acao, quando, dono: dados.dono || 'leitura', sessaoId: dados.sessaoId || null }
          });
        } catch (e) { /* ignora */ }
      });
      // Troca a notificação para o estado oposto usando os dados guardados
      // nela (mesma tag substitui a anterior, sem fechar/abrir o app).
      await self.registration.showNotification(
        rodandoAgora ? `Lendo: ${tituloLivro}` : `Pausado: ${tituloLivro}`,
        {
          body: rodandoAgora
            ? 'Cronômetro de leitura rodando. Toque em Pausar ao interromper.'
            : 'Cronômetro de leitura pausado. Toque em Retomar para continuar.',
          icon: 'img/icons/icon-192x192.png',
          badge: 'img/icons/icon-96x96.png',
          tag: CRONOMETRO_TAG,
          silent: true,
          requireInteraction: true,
          actions: [
            rodandoAgora
              ? { action: 'pausar', title: 'Pausar' }
              : { action: 'retomar', title: 'Retomar' }
          ],
          data: { ...dados, rodando: rodandoAgora }
        }
      );
    })());
    return;
  }

  // Toque no corpo da notificação: abre/foca o app na página da sessão.
  event.notification.close();
  const pagina = dados.dono === 'leitor' ? 'leitor' : 'leitura';
  const alvo = new URL(dados.url || `./index.html?page=${pagina}`, self.registration.scope).href;
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const janela of janelas) {
      if (janela.url.startsWith(self.registration.scope)) {
        try { janela.postMessage({ tipo: 'calixteca-abrir-pagina', pagina }); } catch (e) { /* ignora */ }
        return janela.focus();
      }
    }
    return self.clients.openWindow(alvo);
  })());
});
