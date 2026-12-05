// Concatenates the modules into one self-contained HTML file.
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'src', 'oc');
const order = ['01_core.js', '02_audio.js', '03_input.js', '04_world.js', '05_art.js', '05b_bg.js', '05c_world_draw.js', '06_fx.js', '07_player.js', '08_entities.js', '09_ui.js', '10_check.js', '11_main.js'];
const js = order.map(f => '// ---- ' + f + ' ----\n' + fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const shell = fs.readFileSync(path.join(dir, '00_shell.html'), 'utf8');
const out = path.join(__dirname, '..', 'output', 'the-overgrown-city.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, shell.replace('/*__JS__*/', () => js));
console.log('built', out, (fs.statSync(out).size / 1024).toFixed(1) + ' KB', order.length + ' modules');
