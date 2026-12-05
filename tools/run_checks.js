const fs = require('fs');
const dir = '/workspace/src/oc';
const code = ['01_core.js', '04_world.js', '10_check.js'].map(f => fs.readFileSync(dir + '/' + f, 'utf8')).join('\n');
const fn = new Function(code + '\n;return runLevelChecks();');
const res = fn();
console.log('--- fails:', res.fails, 'marks', JSON.stringify(res.marks));
