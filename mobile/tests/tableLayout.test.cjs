const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tableLayout, seatRails } = require('../tableLayout.ts');

for (const n of [2,3,4,5,6]) {
  test('seat rails: ' + n + ' seats, hero bottom, no duplicates', () => {
    const { top, bottom } = seatRails(n);
    assert.deepEqual([...top, ...bottom].filter(x => x !== null).sort((a,b) => a-b), Array.from({length:n}, (_,i) => i));
    assert.equal(bottom[Math.floor(bottom.length/2)], 0);
    assert.ok(top.length <= 3 && bottom.length <= 3);
    const clockwise = [...bottom.slice(0, Math.floor(bottom.length/2)).reverse(), ...top, ...bottom.slice(Math.floor(bottom.length/2)+1)].filter(x => x !== null);
    assert.deepEqual(clockwise, Array.from({length:n-1}, (_,i) => i+1));
  });
}
test('realistic safe-area widths: 5 cards and four hole cards fit, both orientations', () => {
  for (const width of [240,280,320,360,400,480,559,560,600,700,780,844,1024,1366]) {
    for (const landscape of [false,true]) {
      const l = tableLayout(width, landscape);
      assert.equal(l.wide, landscape && width >= 560);
      assert.ok(l.boardCardWidth*5 + 16 + 26 <= l.tableWidth);
      assert.ok(l.holeCardWidth*4 + 12 <= l.sideWidth);
      assert.ok(l.holeCardWidth <= (l.wide ? 42 : 48));
      assert.ok(l.boardCardWidth <= 48);
      if (l.wide) assert.equal(l.tableWidth+l.gap+l.sideWidth,width);
      else assert.equal(l.tableWidth,width);
    }
  }
});
test('all 52 baked card face images resolve; pip source assets remain', () => {
  const root = path.join(__dirname, '..');
  const source = fs.readFileSync(path.join(root, 'PlayingCard.tsx'),'utf8');
  const refs = [...source.matchAll(/require\('\.\/assets\/cards\/([^']+)'\)/g)].map(m=>m[1]);
  assert.equal(new Set(refs).size,52);
  for (const suit of 'shcd') for (const rank of 'AJQK') {
    const name=rank+suit+'.jpg';
    assert.ok(refs.includes(name), name);
    const bytes=fs.readFileSync(path.join(root,'assets','cards',name));
    assert.equal(bytes.readUInt16BE(0),0xffd8);
  }
  for (const suit of 'shcd') {
    for(const rank of '23456789T') {
      const file=rank+suit+'.png';
      assert.ok(refs.includes(file),file);
      const data=fs.readFileSync(path.join(root,'assets','cards',file));
      assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.equal(data.readUInt32BE(16),240);
      assert.equal(data.readUInt32BE(20),367);
    }
    const name='pip-'+suit+'.png';
    assert.ok(!refs.includes(name), 'pip is no longer drawn as a separate layer');
    assert.equal(fs.readFileSync(path.join(root,'assets','cards',name)).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  }
  assert.equal(fs.readdirSync(path.join(root,'assets','cards')).filter(n=>n.endsWith('.jpg')).length,16);
});

test('the 16 premium faces are rendered as one image with no white corner overlay', () => {
  const root=path.join(__dirname,'..');
  const source=fs.readFileSync(path.join(root,'PlayingCard.tsx'),'utf8');
  const face=source.slice(source.indexOf('export function PlayingCard'),source.indexOf('export function CardBack'));
  assert.equal((face.match(/<Image\s/g)||[]).length,1);
  assert.ok(!face.includes('<Text'));
  assert.ok(!source.includes('illustratedCorner'));
  assert.ok(!source.includes('cornerPip'));
  assert.ok(face.includes('resizeMode="stretch"'));
  for(const suit of 'shcd') for(const rank of 'JQKA') {
    // Parse JPEG SOF to verify the raster has the same 240x367 aspect as number cards.
    const data=fs.readFileSync(path.join(root,'assets','cards',rank+suit+'.jpg'));
    let offset=2, size=null;
    while(offset<data.length) {
      if(data[offset++]!==0xff) break;
      while(data[offset]===0xff) offset++;
      const marker=data[offset++]; if(marker===0xda||marker===0xd9)break;
      const len=data.readUInt16BE(offset);
      if([0xc0,0xc1,0xc2,0xc3].includes(marker)) {size=[data.readUInt16BE(offset+5),data.readUInt16BE(offset+3)];break;}
      offset+=len;
    }
    assert.deepEqual(size,[240,367],rank+suit);
  }
});
