// usage: node tools/synt.js <files...>  -- concatenates src/oc/<file> and evaluates it with an optional tail snippet
const fs = require('fs');
const dir = '/workspace/src/oc';
const files = process.argv.slice(2).filter(a => !a.startsWith('--'));
const tail = (process.argv.find(a => a.startsWith('--tail=')) || '--tail=').slice(7);
const code = files.map(f => fs.readFileSync(dir + '/' + f, 'utf8')).join('\n');
try {
  const fn = new Function(code + '\n' + tail);
  const r = fn();
  if (r !== undefined) console.log(typeof r === 'string' ? r : JSON.stringify(r));
} catch (e) { console.error('ERR', e.stack); process.exit(1); }
