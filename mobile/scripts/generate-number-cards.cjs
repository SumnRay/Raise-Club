/*
 * Optional offline asset rebuild: Node 22.18+ and Inkscape CLI.
 * Runtime does not depend on either Inkscape or this script.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { cardInfo, cardHeight, pipScale } = require('../cardLayout.ts');
const out = path.resolve(__dirname, '../assets/cards');
const inks = { s:'#171A20', h:'#C72439', c:'#137A47', d:'#8039C0' };
const W = 240, H = cardHeight(W);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'raise-card-art-'));
try {
  for (const suit of 'shcd') {
    const glyph = 'data:image/png;base64,' + fs.readFileSync(path.join(out, 'pip-'+suit+'.png')).toString('base64');
    for (const rank of '23456789T') {
      const code = rank+suit, info = cardInfo(code), ink = inks[suit];
      const size = W*pipScale(info.pips.length);
      const symbol = (x,y,n,flipped) => `<image href="${glyph}" x="${x-n/2}" y="${y-n/2}" width="${n}" height="${n}"${flipped?` transform="rotate(180 ${x} ${y})"`:''}/>`;
      const pips = info.pips.map(p=>symbol(W*p.x,H*p.y,size,p.inverted)).join('');
      const indexFont = rank==='T'?40:49;
      const corner = `<text x="8" y="46" font-family="DejaVu Sans" font-weight="bold" font-size="${indexFont}" fill="${ink}">${info.label}</text>${symbol(18,62,24,false)}`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${pips}<g>${corner}</g><g transform="translate(${W} ${H}) rotate(180)">${corner}</g></svg>`;
      const input=path.join(tmp, code+'.svg');
      fs.writeFileSync(input, svg.replaceAll('<image href=', '<image xlink:href='));
      execFileSync('inkscape', [input,'--export-type=png','--export-filename='+path.join(out,code+'.png')], {stdio:'ignore'});
    }
  }
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
console.log('36 numerical faces generated.');
