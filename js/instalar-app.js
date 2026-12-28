/* Badge de instalação na tela inicial.
 *
 * Aparece para quem abre a calixteca pelo navegador do celular e ainda não
 * instalou o app. Some quando o app já está instalado (aberto pela tela
 * inicial, em modo standalone), quando a instalação é concluída, ou por
 * 30 dias se a pessoa fechar o badge.
 *
 * No Android/Chrome, o botão usa o prompt nativo de instalação
 * (beforeinstallprompt). No iPhone e nos navegadores sem prompt nativo,
 * o botão abre as instruções manuais daquela plataforma.
 *
 * Este arquivo é carregado no <head> de propósito: o evento
 * beforeinstallprompt pode disparar cedo, antes do restante do app.
 */
(function () {
  'use strict';

  var CHAVE_INSTALADO = 'calixteca-app-instalado';
  var CHAVE_ADIADO = 'calixteca-instalar-adiado-ate';
  var DIAS_ADIAR = 30;

  var promptNativo = null;
  var badge = null;

  function ler(chave) {
    try { return window.localStorage.getItem(chave); } catch (e) { return null; }
  }
  function gravar(chave, valor) {
    try { window.localStorage.setItem(chave, valor); } catch (e) { /* sem armazenamento: segue sem lembrar */ }
  }
  function apagar(chave) {
    try { window.localStorage.removeItem(chave); } catch (e) { /* ignora */ }
  }

  function jaInstalado() {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.navigator.standalone === true) return true; // iOS, aberto pela tela inicial
    if (document.referrer && document.referrer.indexOf('android-app://') === 0) return true;
    return ler(CHAVE_INSTALADO) === '1';
  }

  function adiado() {
    var ate = parseInt(ler(CHAVE_ADIADO) || '0', 10);
    return ate > Date.now();
  }

  function ehCelularOuTablet() {
    if (window.innerWidth <= 767) return true; // layout mobile do app
    var toque = navigator.maxTouchPoints > 0;
    var ponteiroGrosso = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return toque && ponteiroGrosso && Math.min(window.innerWidth, window.innerHeight) <= 900;
  }

  function plataforma() {
    var ua = navigator.userAgent || '';
    if (/WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Line\//i.test(ua)) return 'inapp';
    if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    return 'outro';
  }

  function instrucoes() {
    switch (plataforma()) {
      case 'ios':
        return 'No Safari, toque no botão <strong>Compartilhar</strong> ' +
          '<i class="fas fa-arrow-up-from-bracket" aria-hidden="true"></i> e depois em ' +
          '<strong>“Adicionar à Tela de Início”</strong>.';
      case 'inapp':
        return 'Você abriu pelo navegador de outro aplicativo. Toque no menu <strong>⋮</strong> e escolha ' +
          '<strong>“Abrir no navegador”</strong> (Chrome ou Safari); lá dentro, use <strong>“Instalar aplicativo”</strong> ' +
          'ou <strong>“Adicionar à tela inicial”</strong>.';
      case 'android':
        return 'Toque no menu <strong>⋮</strong> do navegador e escolha ' +
          '<strong>“Instalar aplicativo”</strong> ou <strong>“Adicionar à tela inicial”</strong>.';
      default:
        return 'Abra o menu do navegador e escolha <strong>“Instalar aplicativo”</strong> ' +
          'ou <strong>“Adicionar à tela inicial”</strong>.';
    }
  }

  function esconder() {
    if (badge) { badge.remove(); badge = null; }
  }

  function adiar() {
    gravar(CHAVE_ADIADO, String(Date.now() + DIAS_ADIAR * 24 * 60 * 60 * 1000));
    esconder();
  }

  function marcarInstalado() {
    gravar(CHAVE_INSTALADO, '1');
    apagar(CHAVE_ADIADO);
    esconder();
  }

  function mostrar() {
    if (badge || jaInstalado() || adiado() || !ehCelularOuTablet()) return;
    if (!document.body) return;

    badge = document.createElement('section');
    badge.className = 'instalar-app-badge';
    badge.setAttribute('role', 'region');
    badge.setAttribute('aria-label', 'Instalar o aplicativo na tela inicial');
    badge.innerHTML =
      '<img class="instalar-app-icone" src="img/icons/logo.png" data-app-logo alt="" width="44" height="44">' +
      '<div class="instalar-app-texto">' +
        '<strong>Instale na tela inicial</strong>' +
        '<span>Abra como aplicativo, sem passar pelo navegador.</span>' +
      '</div>' +
      '<button type="button" class="instalar-app-botao">' +
        (promptNativo ? 'Instalar' : 'Como instalar') +
      '</button>' +
      '<button type="button" class="instalar-app-fechar" aria-label="Fechar aviso de instalação">' +
        '<i class="fas fa-xmark" aria-hidden="true"></i>' +
      '</button>' +
      '<p class="instalar-app-instrucoes" hidden></p>';

    // Se o perfil já trocou nome/ícone, aproveita o ícone atual da página.
    var logoAtual = document.querySelector('[data-app-logo]');
    if (logoAtual && logoAtual.getAttribute('src')) {
      badge.querySelector('.instalar-app-icone').src = logoAtual.src;
    }

    var botao = badge.querySelector('.instalar-app-botao');
    var painel = badge.querySelector('.instalar-app-instrucoes');

    botao.addEventListener('click', function () {
      if (promptNativo) {
        var prompt = promptNativo;
        promptNativo = null;
        prompt.prompt();
        if (prompt.userChoice && prompt.userChoice.then) {
          prompt.userChoice.then(function (escolha) {
            if (escolha && escolha.outcome === 'accepted') marcarInstalado();
            else adiar();
          }).catch(function () { /* mantém o badge */ });
        }
        return;
      }
      if (painel.hidden) {
        painel.innerHTML = instrucoes();
        painel.hidden = false;
        botao.textContent = 'Entendi';
      } else {
        adiar();
      }
    });

    badge.querySelector('.instalar-app-fechar').addEventListener('click', adiar);

    document.body.appendChild(badge);
    // Entrada suave, sem empurrar o conteúdo da página.
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        if (badge) badge.classList.add('visivel');
      });
    });
  }

  // Prompt nativo (Android/Chrome e afins): guarda para o botão do badge.
  window.addEventListener('beforeinstallprompt', function (evento) {
    evento.preventDefault();
    promptNativo = evento;
    apagar(CHAVE_INSTALADO); // se o navegador oferece instalar, não está instalado
    if (badge) {
      var botao = badge.querySelector('.instalar-app-botao');
      if (botao) botao.textContent = 'Instalar';
    } else {
      mostrar();
    }
  });

  window.addEventListener('appinstalled', marcarInstalado);

  // O service worker é o que torna o app instalável (e utilizável offline).
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('service-worker.js').catch(function () {
        /* sem service worker o badge continua com as instruções manuais */
      });
    });
  }

  function iniciar() {
    // Um respiro para a splash sair e a pessoa ver a tela antes do convite.
    window.setTimeout(mostrar, 2500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
