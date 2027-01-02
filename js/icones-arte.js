/**
 * Ícones desenhados da calixteca: 10 artes próprias (SVG) para a pessoa
 * escolher como imagem do app, além dos emojis e da foto.
 *
 * Cada arte é um SVG completo 192x192, com fundo próprio e formas grandes,
 * para continuar legível em tamanho pequeno (rodapé do Card do dia, 44px).
 * No perfil fica gravado só o id: icone = 'arte:baleia' (ver js/perfil.js).
 */
const IconesArte = (() => {
  const LISTA = [
    {
      id: 'livro-aberto', nome: 'Livro aberto',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#1e4634"/>
        <circle cx="96" cy="88" r="62" fill="#26573f"/>
        <path d="M96 58 C80 46 58 42 38 48 L38 132 C58 126 80 130 96 142 C112 130 134 126 154 132 L154 48 C134 42 112 46 96 58 Z" fill="#f3e9d2"/>
        <path d="M96 58 L96 142" stroke="#c9b48a" stroke-width="4"/>
        <path d="M50 66 C64 62 78 64 88 70 M50 84 C64 80 78 82 88 88 M50 102 C64 98 78 100 88 106" stroke="#8a7a55" stroke-width="5" stroke-linecap="round" fill="none"/>
        <path d="M142 66 C128 62 114 64 104 70 M142 84 C128 80 114 82 104 88" stroke="#8a7a55" stroke-width="5" stroke-linecap="round" fill="none"/>
        <path d="M122 48 L122 92 L132 82 L142 92 L142 46 C135 45 128 46 122 48 Z" fill="#b03a2e"/>
      </svg>`
    },
    {
      id: 'baleia', nome: 'Baleia',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#123a52"/>
        <circle cx="150" cy="42" r="17" fill="#f0d9a0"/>
        <path d="M88 34 C84 24 76 18 68 18 M96 32 C96 20 90 12 82 8 M104 34 C108 24 116 18 124 18" stroke="#bfe0ea" stroke-width="6" stroke-linecap="round" fill="none"/>
        <path d="M28 108 C34 76 66 56 100 58 C126 60 142 72 152 64 L166 46 C170 58 168 72 160 82 C166 96 162 112 148 120 C118 138 58 134 38 122 C30 117 26 114 28 108 Z" fill="#e8eef0"/>
        <path d="M40 118 C70 132 122 130 148 118 C130 138 66 140 40 118 Z" fill="#b9cdd6"/>
        <circle cx="58" cy="96" r="6" fill="#123a52"/>
        <path d="M44 108 C52 114 62 115 70 111" stroke="#7d99a8" stroke-width="5" stroke-linecap="round" fill="none"/>
        <path d="M14 152 C30 140 46 140 62 152 C78 164 94 164 110 152 C126 140 142 140 158 152 C168 160 178 161 186 156 L186 192 L14 192 Z" fill="#1d5a78"/>
        <path d="M14 168 C30 157 46 157 62 168 C78 179 94 179 110 168 C126 157 142 157 158 168" stroke="#7fb8cc" stroke-width="6" stroke-linecap="round" fill="none"/>
      </svg>`
    },
    {
      id: 'farol', nome: 'Farol',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#16324a"/>
        <circle cx="36" cy="36" r="4" fill="#f0d9a0"/><circle cx="66" cy="22" r="3" fill="#f0d9a0"/>
        <circle cx="158" cy="30" r="4" fill="#f0d9a0"/><circle cx="176" cy="64" r="3" fill="#f0d9a0"/>
        <path d="M96 52 L176 30 L176 74 Z" fill="#f6d47c" opacity="0.75"/>
        <path d="M96 52 L16 30 L16 74 Z" fill="#f6d47c" opacity="0.45"/>
        <path d="M78 168 L86 66 L106 66 L114 168 Z" fill="#f3ead8"/>
        <path d="M82 118 L110 118 L112 142 L80 142 Z" fill="#b03a2e"/>
        <path d="M85 84 L107 84 L108 100 L84 100 Z" fill="#b03a2e"/>
        <rect x="82" y="46" width="28" height="22" rx="3" fill="#2b2b2b"/>
        <circle cx="96" cy="57" r="8" fill="#ffd968"/>
        <path d="M76 46 L96 28 L116 46 Z" fill="#b03a2e"/>
        <rect x="90" y="148" width="12" height="20" rx="6" fill="#16324a"/>
        <path d="M10 172 C28 160 44 160 62 172 C80 184 96 184 114 172 C132 160 148 160 166 172 C174 177 182 178 190 174 L190 192 L10 192 Z" fill="#1d5a78"/>
      </svg>`
    },
    {
      id: 'cafe-e-livro', nome: 'Café e livro',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#8a4b2a"/>
        <circle cx="96" cy="92" r="64" fill="#9c5833"/>
        <path d="M76 34 C70 44 82 50 76 60 M100 30 C94 40 106 46 100 56" stroke="#f3e2c7" stroke-width="6" stroke-linecap="round" fill="none"/>
        <path d="M52 74 L124 74 L118 118 C117 130 108 138 96 138 L80 138 C68 138 59 130 58 118 Z" fill="#f6efe0"/>
        <path d="M124 84 C142 82 150 94 146 106 C142 118 130 122 120 120" stroke="#f6efe0" stroke-width="10" fill="none"/>
        <ellipse cx="88" cy="76" rx="36" ry="7" fill="#4a2a16"/>
        <path d="M34 152 C52 144 72 146 88 154 C104 146 124 144 142 152 L142 170 C124 162 104 164 88 172 C72 164 52 162 34 170 Z" fill="#274d3d"/>
        <path d="M88 154 L88 172" stroke="#f3e9d2" stroke-width="4"/>
      </svg>`
    },
    {
      id: 'oculos', nome: 'Óculos de leitura',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#c99a2e"/>
        <circle cx="96" cy="94" r="64" fill="#d6ab45"/>
        <path d="M40 128 L152 128 L146 162 C112 154 80 154 46 162 Z" fill="#7a2e22"/>
        <path d="M48 136 L144 136 L141 154 C110 147 82 147 51 154 Z" fill="#f3e9d2"/>
        <circle cx="66" cy="92" r="27" fill="#fdf6e0" opacity="0.35"/>
        <circle cx="126" cy="92" r="27" fill="#fdf6e0" opacity="0.35"/>
        <circle cx="66" cy="92" r="27" fill="none" stroke="#33241a" stroke-width="8"/>
        <circle cx="126" cy="92" r="27" fill="none" stroke="#33241a" stroke-width="8"/>
        <path d="M93 86 C96 82 96 82 99 86" stroke="#33241a" stroke-width="8" stroke-linecap="round" fill="none"/>
        <path d="M39 86 L22 74 M153 86 L170 74" stroke="#33241a" stroke-width="8" stroke-linecap="round"/>
        <path d="M54 104 L74 78 M114 104 L134 78" stroke="#ffffff" stroke-width="6" stroke-linecap="round" opacity="0.7"/>
      </svg>`
    },
    {
      id: 'lamparina', nome: 'Lamparina',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#2e2138"/>
        <circle cx="96" cy="96" r="60" fill="#f2c14e" opacity="0.22"/>
        <circle cx="96" cy="96" r="42" fill="#f2c14e" opacity="0.25"/>
        <path d="M96 22 C84 34 84 44 96 50 C108 44 108 34 96 22 Z" fill="none" stroke="#c9a24d" stroke-width="6"/>
        <path d="M66 58 L126 58 L118 46 L74 46 Z" fill="#c9a24d"/>
        <path d="M72 58 L120 58 L128 134 L64 134 Z" fill="#f7e3ae"/>
        <path d="M72 58 L120 58 L128 134 L64 134 Z" fill="none" stroke="#8a6a25" stroke-width="5"/>
        <path d="M96 76 C86 90 84 104 96 114 C108 104 106 90 96 76 Z" fill="#e07b24"/>
        <path d="M96 94 C91 101 90 107 96 111 C102 107 101 101 96 94 Z" fill="#ffd968"/>
        <rect x="60" y="134" width="72" height="12" rx="4" fill="#c9a24d"/>
        <path d="M52 162 C70 154 84 156 96 162 C108 156 122 154 140 162 L140 176 C122 168 108 170 96 176 C84 170 70 168 52 176 Z" fill="#f3e9d2"/>
      </svg>`
    },
    {
      id: 'coruja', nome: 'Coruja leitora',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#4a3220"/>
        <circle cx="96" cy="90" r="64" fill="#5a3e27"/>
        <path d="M54 44 L74 62 L60 70 Z M138 44 L118 62 L132 70 Z" fill="#8a5a33"/>
        <ellipse cx="96" cy="96" rx="46" ry="52" fill="#a06a3b"/>
        <ellipse cx="96" cy="118" rx="30" ry="32" fill="#e8d3ac"/>
        <circle cx="76" cy="82" r="17" fill="#f6efe0"/>
        <circle cx="116" cy="82" r="17" fill="#f6efe0"/>
        <circle cx="76" cy="84" r="8" fill="#2b1c10"/>
        <circle cx="116" cy="84" r="8" fill="#2b1c10"/>
        <circle cx="79" cy="81" r="3" fill="#ffffff"/>
        <circle cx="119" cy="81" r="3" fill="#ffffff"/>
        <path d="M88 100 L104 100 L96 112 Z" fill="#e0a32e"/>
        <path d="M44 146 C62 138 80 140 96 148 C112 140 130 138 148 146 L148 166 C130 158 112 160 96 168 C80 160 62 158 44 166 Z" fill="#274d3d"/>
        <path d="M96 148 L96 168" stroke="#f3e9d2" stroke-width="4"/>
      </svg>`
    },
    {
      id: 'arvore-livro', nome: 'Árvore-livro',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#e9dfc4"/>
        <circle cx="96" cy="76" r="46" fill="#3e7a4e"/>
        <circle cx="58" cy="96" r="30" fill="#4c8a5c"/>
        <circle cx="134" cy="96" r="30" fill="#356b43"/>
        <circle cx="74" cy="58" r="6" fill="#d9a441"/><circle cx="116" cy="46" r="6" fill="#c4553b"/>
        <circle cx="128" cy="82" r="6" fill="#d9a441"/><circle cx="62" cy="88" r="6" fill="#c4553b"/>
        <circle cx="96" cy="84" r="6" fill="#e8c96a"/>
        <path d="M90 104 L102 104 L100 138 L92 138 Z" fill="#6b4423"/>
        <path d="M36 140 C56 132 78 134 96 144 C114 134 136 132 156 140 L156 168 C136 160 114 162 96 172 C78 162 56 160 36 168 Z" fill="#7a2e22"/>
        <path d="M44 146 C62 139 80 141 96 149 C112 141 130 139 148 146 L148 160 C130 153 112 155 96 163 C80 155 62 153 44 160 Z" fill="#f6efe0"/>
        <path d="M96 149 L96 163" stroke="#c9b48a" stroke-width="4"/>
      </svg>`
    },
    {
      id: 'pena-e-tinteiro', nome: 'Pena e tinteiro',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#e5d5b0"/>
        <path d="M20 44 L172 44 M20 76 L172 76 M20 108 L120 108" stroke="#cbb887" stroke-width="4"/>
        <path d="M146 22 C118 34 96 66 86 108 L78 140 L104 122 C134 104 150 66 146 22 Z" fill="#fbf7ea"/>
        <path d="M146 22 C118 34 96 66 86 108 L78 140" fill="none" stroke="#b39b63" stroke-width="5"/>
        <path d="M138 40 C120 58 106 80 98 104 M128 34 C112 50 100 70 94 90" stroke="#d8c69a" stroke-width="4" fill="none"/>
        <path d="M52 132 L116 132 L110 168 C109 176 103 180 95 180 L73 180 C65 180 59 176 58 168 Z" fill="#26324a"/>
        <rect x="62" y="118" width="44" height="14" rx="4" fill="#8a6a25"/>
        <ellipse cx="84" cy="125" rx="14" ry="4" fill="#10182a"/>
        <circle cx="84" cy="156" r="10" fill="#f0d9a0"/>
      </svg>`
    },
    {
      id: 'lua-e-livro', nome: 'Lua e livro',
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">
        <rect width="192" height="192" fill="#232a52"/>
        <circle cx="42" cy="40" r="4" fill="#f0d9a0"/><circle cx="150" cy="34" r="3" fill="#f0d9a0"/>
        <circle cx="168" cy="78" r="4" fill="#f0d9a0"/><circle cx="26" cy="92" r="3" fill="#f0d9a0"/>
        <path d="M58 30 L62 44 L76 48 L62 52 L58 66 L54 52 L40 48 L54 44 Z" fill="#f6d47c"/>
        <path d="M126 26 C102 38 90 62 96 88 C101 110 118 124 140 128 C118 140 88 132 72 108 C54 82 62 44 92 28 C103 22 115 21 126 26 Z" fill="#f2d98c"/>
        <path d="M38 140 C56 132 76 134 92 142 C108 134 128 132 146 140 L146 168 C128 160 108 162 92 170 C76 162 56 160 38 168 Z" fill="#f3e9d2"/>
        <path d="M92 142 L92 170" stroke="#c9b48a" stroke-width="4"/>
        <path d="M50 148 C62 144 74 145 84 149 M50 158 C62 154 74 155 84 159 M134 148 C122 144 110 145 100 149" stroke="#8a7a55" stroke-width="4" stroke-linecap="round" fill="none"/>
      </svg>`
    }
  ];

  const porId = {};
  LISTA.forEach((a) => { porId[a.id] = a; });

  function existe(id) { return !!porId[id]; }
  function svg(id) { return porId[id] ? porId[id].svg : null; }
  function dataURL(id) {
    const s = svg(id);
    return s ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s) : null;
  }

  return { lista: LISTA, existe, svg, dataURL };
})();
