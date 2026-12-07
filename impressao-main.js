// ===== impressao-main.js  (processo principal do Electron) =====
// No seu main.js:   require('./impressao-main').registrar();
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');

const arqCfg = () => path.join(app.getPath('userData'), 'impressao.json');
const lerCfg = () => { try { return JSON.parse(fs.readFileSync(arqCfg(), 'utf8')); } catch (e) { return {}; } };
const gravarCfg = c => fs.writeFileSync(arqCfg(), JSON.stringify(c));
// só aceita pedidos vindos da página do Apps Script
const confiavel = e => !!(e.senderFrame && /^https:\/\/script\.google\.com\//.test(e.senderFrame.url));

function registrar() {
  ipcMain.handle('ec:atual', e => confiavel(e) ? { nome: lerCfg().impressora || '' } : { nome: '' });

  ipcMain.handle('ec:impressoras', async e => {
    if (!confiavel(e)) return { lista: [], escolhida: '' };
    const lista = await e.sender.getPrintersAsync();
    return { lista: lista.map(p => ({ nome: p.name, padraoSistema: !!p.isDefault })), escolhida: lerCfg().impressora || '' };
  });

  ipcMain.handle('ec:definir', (e, nome) => {
    if (!confiavel(e)) return false;
    const c = lerCfg(); c.impressora = String(nome || '').slice(0, 300); gravarCfg(c);
    return true;
  });

  ipcMain.handle('ec:imprimir', async (e, html) => {
    if (!confiavel(e) || typeof html !== 'string' || html.length > 15e6) return { ok: false, motivo: 'pedido recusado' };
    const arq = path.join(os.tmpdir(), 'edercar-imp-' + Date.now() + '.html');
    fs.writeFileSync(arq, html);
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    try {
      await win.loadFile(arq);
      await new Promise(r => setTimeout(r, 600)); // dá tempo da logo carregar
      const nome = lerCfg().impressora || '';          // vazio = impressora padrão do Windows
      return await new Promise(res => win.webContents.print(
        { silent: true, deviceName: nome, printBackground: true, landscape: true, pageSize: 'A4' },
        (ok, motivo) => res({ ok, motivo: motivo || '' })));
    } catch (err) {
      return { ok: false, motivo: String(err.message || err) };
    } finally {
      win.destroy(); fs.unlink(arq, () => {});
    }
  });
}
module.exports = { registrar };
