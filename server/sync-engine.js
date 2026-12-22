// Copia as regras do jogo (index.html) para o servidor, para os dois lados usarem exatamente o mesmo motor.
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = html.match(/<script id="engine">([\s\S]*?)<\/script>/);
if (!m) throw new Error('motor não encontrado no index.html');
fs.writeFileSync(path.join(__dirname, 'engine.js'), '/* Regras do Ludo Faísca. Gerado a partir do jogo: não edite aqui, rode `node sync-engine.js`. */' + m[1]);
console.log('engine.js atualizado');
