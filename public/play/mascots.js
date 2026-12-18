/* Game mascots: hero heads in Santa hats (pictures in img/heroes), with the original drawn blob
   characters kept as a fallback.
   window.mascot(name) -> SVG string. */
(function () {
  const O = '#14214F'; // navy outline
  const S = `stroke="${O}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`;
  const S3 = `stroke="${O}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;
  const eye = (x, y, r = 9, dx = 1.5, dy = 1.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" ${S3}/><circle cx="${x + dx}" cy="${y + dy}" r="${r * 0.48}" fill="${O}"><animate attributeName="ry" values="${r * 0.48};${r * 0.48};0.6;${r * 0.48}" keyTimes="0;.92;.96;1" dur="4s" repeatCount="indefinite"/></circle><circle cx="${x + dx - 1.6}" cy="${y + dy - 1.8}" r="${r * 0.16}" fill="#fff"/>`;
  const cheeks = (x1, x2, y) => `<circle cx="${x1}" cy="${y}" r="5" fill="#FF8FA3" opacity=".7"/><circle cx="${x2}" cy="${y}" r="5" fill="#FF8FA3" opacity=".7"/>`;
  const wrap = (inner, extra = '') => `<svg class="m-svg" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${extra}${inner}</svg>`;
  const shadow = '<ellipse cx="60" cy="113" rx="32" ry="5" fill="#14214F" opacity=".22"/>';
  // Santa hat sitting at (x,y) = the middle of the head top
  const hat = (x, y, rot = -12, k = 1) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${k})"><path d="M-22 4 C-20 -22 -4 -34 14 -30 C20 -28 26 -20 28 -10 C24 -12 20 -10 18 -4 C26 -2 28 4 30 6 Z" fill="#EF4B3A" ${S}/><path d="M-26 2 H26 a7 7 0 0 1 0 12 H-26 a7 7 0 0 1 0 -12Z" fill="#fff" ${S}/><circle cx="30" cy="4" r="8" fill="#fff" ${S}/></g>`;

  const M = {
    // Agent Logo: red bean in glasses and a fake moustache
    spy: () => wrap(`${shadow}
      <path d="M60 16 C90 16 104 44 102 74 C100 98 84 108 60 108 C36 108 20 98 18 74 C16 44 30 16 60 16Z" fill="#EF4B3A" ${S}/>
      <path d="M34 40 q10 -14 26 -14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".5"/>
      <circle cx="44" cy="58" r="14" fill="#fff" ${S}/><circle cx="76" cy="58" r="14" fill="#fff" ${S}/><path d="M58 56 h4" ${S}/>
      <circle cx="46" cy="60" r="5.5" fill="${O}"><animate attributeName="cx" values="46;42;46;48;46" dur="3.4s" repeatCount="indefinite"/></circle>
      <circle cx="78" cy="60" r="5.5" fill="${O}"><animate attributeName="cx" values="78;74;78;80;78" dur="3.4s" repeatCount="indefinite"/></circle>
      <path d="M36 82 C46 72 56 82 60 80 C64 82 74 72 84 82 C76 94 66 86 60 88 C54 86 44 94 36 82Z" fill="${O}" ${S3}/>
      ${hat(56, 22)}`),

    // Crisis Room: purple jelly holding a flashing siren
    siren: () => wrap(`${shadow}
      <path d="M22 108 C14 60 34 24 62 24 C90 24 108 60 100 108 Z" fill="#6A5CD6" ${S}/>
      <path d="M36 48 q8 -12 22 -14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/>
      ${eye(46, 64, 9, 1, 2)}${eye(74, 64, 9, 1, 2)}
      <path d="M36 50 L52 56 M84 50 L68 56" ${S}/>
      <ellipse cx="60" cy="86" rx="9" ry="10" fill="${O}"/><ellipse cx="60" cy="90" rx="5" ry="4" fill="#FF8FA3"/>
      <path d="M96 54 q8 10 0 16 q-8 -6 0 -16" fill="#8FE3FF" ${S3}><animateTransform attributeName="transform" type="translate" values="0 0;0 6;0 0" dur="1.4s" repeatCount="indefinite"/></path>
      <g stroke="#FDB827" stroke-width="4" stroke-linecap="round"><path d="M10 40 l-8 -6"><animate attributeName="opacity" values="1;.1;1" dur=".7s" repeatCount="indefinite"/></path><path d="M12 24 h-10"><animate attributeName="opacity" values=".1;1;.1" dur=".7s" repeatCount="indefinite"/></path><path d="M26 12 l-4 -8"><animate attributeName="opacity" values="1;.1;1" dur=".7s" repeatCount="indefinite"/></path></g>
      <path d="M8 62 h22 v-8 a11 11 0 0 0 -22 0z" fill="#EF4B3A" ${S3}/><rect x="5" y="62" width="28" height="8" rx="3" fill="#FDB827" ${S3}/>
      ${hat(66, 28, 8)}`),

    // Price Tags: blue globe with a price tag
    globe: () => wrap(`${shadow}
      <circle cx="60" cy="62" r="46" fill="#18B4E8" ${S}/>
      <path d="M30 46 q10 -14 24 -8 q6 12 -6 18 q-16 2 -18 -10Z M70 70 q16 -6 24 6 q-4 16 -20 12 q-10 -8 -4 -18Z M66 28 q10 -2 14 4 q-6 6 -14 -4Z" fill="#12A663" ${S3}/>
      <path d="M26 38 q-2 6 0 12" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".6"/>
      ${eye(46, 64, 9, 1, 2)}${eye(72, 64, 9, 1, 2)}
      <path d="M46 82 Q59 96 72 82 Q59 86 46 82Z" fill="#fff" ${S3}/>
      ${cheeks(34, 84, 78)}
      <g class="swing" style="transform-origin:96px 18px"><path d="M96 18 L90 40" ${S3}/><path d="M80 40 h24 l8 13 l-8 13 h-24 z" fill="#FDB827" ${S3}/><circle cx="86" cy="53" r="3" fill="${O}"/><text x="101" y="59" font-size="17" font-weight="800" text-anchor="middle" fill="${O}" font-family="Arial">₹</text></g>
      ${hat(50, 20, -14, .9)}`),

    // Too Good: orange fibber with a growing nose
    nose: () => wrap(`${shadow}
      <path d="M26 108 C14 80 16 36 50 28 C84 22 98 56 90 86 C88 100 80 108 70 108 Z" fill="#F7771F" ${S}/>
      <path d="M30 48 q8 -14 24 -14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/>
      <circle cx="44" cy="62" r="10" fill="#fff" ${S3}/><circle cx="72" cy="60" r="10" fill="#fff" ${S3}/>
      <circle cx="47" cy="65" r="4.6" fill="${O}"/><circle cx="75" cy="63" r="4.6" fill="${O}"/>
      <path d="M33 56 H55 M61 54 H83" ${S}/>
      <path d="M33 56 H55 M61 54 H83" stroke="#F7771F" stroke-width="3" stroke-linecap="round" transform="translate(0 -2)"/>
      <g class="grow"><path d="M62 70 L116 76 L116 86 L62 84 Z" fill="#FFD9B0" ${S}/><path d="M92 76 q4 -14 16 -12 q-2 12 -16 12Z" fill="#12A663" ${S3}/></g>
      <path d="M34 90 q8 6 14 0" fill="none" ${S}/>
      ${cheeks(30, 58, 82)}
      ${hat(46, 26, -14)}`),

    // Emojis: green box-blob with a question mark
    emoji: () => wrap(`${shadow}
      <rect x="16" y="26" width="88" height="82" rx="30" fill="#12A663" ${S}/>
      <path d="M30 44 q8 -10 20 -10" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/>
      ${eye(45, 64, 10, 1, 1)}${eye(75, 64, 10, 1, 1)}
      <path d="M40 84 Q60 104 80 84 Q60 90 40 84Z" fill="#fff" ${S3}/>
      ${cheeks(30, 90, 80)}
      <text x="94" y="30" font-size="34" font-weight="800" fill="#FDB827" stroke="${O}" stroke-width="3" paint-order="stroke" font-family="Arial" class="orb">?</text>
      <text x="2" y="46" font-size="20" class="orb">🏦</text><text x="96" y="108" font-size="20" class="orb">⚡</text>
      ${hat(60, 28, -10)}`),

    // Rocket or Crash: yellow bull with a rocket
    bull: () => wrap(`${shadow}
      <path d="M26 54 C6 54 4 28 20 16 C20 34 28 42 42 46 Z" fill="#fff" ${S}/>
      <path d="M94 54 C114 54 116 28 100 16 C100 34 92 42 78 46 Z" fill="#fff" ${S}/>
      <path d="M30 52 C30 24 90 24 90 52 L88 84 C84 104 36 104 32 84 Z" fill="#FDB827" ${S}/>
      <path d="M38 40 q22 -12 44 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".6"/>
      ${eye(47, 56, 9, 1.5, 1.5)}${eye(73, 56, 9, -1.5, 1.5)}
      <path d="M36 44 L54 52 M84 44 L66 52" ${S}/>
      <ellipse cx="60" cy="82" rx="23" ry="16" fill="#FF8FA3" ${S}/>
      <ellipse cx="51" cy="80" rx="3.6" ry="5.2" fill="${O}"/><ellipse cx="69" cy="80" rx="3.6" ry="5.2" fill="${O}"/>
      <path d="M52 92 Q60 97 68 92" fill="none" ${S3}/>
      <g class="rocketg"><path d="M96 62 c10 -4 16 -14 14 -26 c-12 0 -22 8 -26 20 z" fill="#EF4B3A" ${S3}/><circle cx="101" cy="46" r="4" fill="#fff" ${S3}/><path d="M84 68 l-8 10 l12 -2z" fill="#F7771F" ${S3}/></g>
      ${hat(60, 24, -8, .85)}`),
  };
  // Hero heads in Santa hats, one per game colour: [picture, hat x, hat y, tilt, size].
  // The drawn blobs above stay as a fallback for any other name.
  const H = {
    spy: ['brands', 60, 32, -12, 0.95], // red: Iron Man
    siren: ['crisis', 60, 30, -10, 1.05], // purple: Spider-Man
    globe: ['prices', 60, 45, -8, 0.7], // blue: Thor
    nose: ['wild', 63, 30, -10, 0.85], // orange: Doctor Strange
    emoji: ['emoji', 60, 29, -10, 0.85], // green: Doom
    bull: ['rocket', 62, 42, -8, 0.7] // yellow: Wolverine
  };
  const hero = (pic, x, y, rot, k) => wrap(`${shadow}<image href="/play/img/heroes/${pic}.png" x="10" y="24" width="100" height="90" preserveAspectRatio="xMidYMax meet"/>${hat(x, y, rot, k)}`);
  window.mascot = (name) => (H[name] ? hero(...H[name]) : (M[name] || M.emoji)());
})();
