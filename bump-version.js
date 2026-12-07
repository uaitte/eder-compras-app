// Sobe a versão do package.json: patch vai até 10; depois zera e sobe o 2º número.
// 1.0.9 -> 1.0.10 -> 1.1.0 -> ... -> 1.1.10 -> 1.2.0 ... -> 1.10.10 -> 2.0.0
const fs = require('fs');
const f = require('path').join(__dirname, 'package.json');
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
let [a, b, c] = j.version.split('.').map(Number);
c++;
if (c > 10) { c = 0; b++; }
if (b > 10) { b = 0; a++; }
const nova = a + '.' + b + '.' + c;
console.log('Versão: ' + j.version + ' -> ' + nova);
j.version = nova;
fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n');
