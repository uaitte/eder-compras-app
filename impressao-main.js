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

  // modo: 'previa' (padrão) = abre o PDF numa janela com visualização/imprimir/baixar
  //        'silenciosa'     = imprime direto na impressora escolhida (jeito antigo)
  // A página pode mandar { modo } no pedido; se não mandar, vale o "modo" do impressao.json; se não houver, 'previa'.
  ipcMain.handle('ec:imprimir', async (e, html, modoPedido) => {
    if (!confiavel(e) || typeof html !== 'string' || html.length > 15e6) return { ok: false, motivo: 'pedido recusado' };
    const modo = ['previa', 'silenciosa'].includes(modoPedido) ? modoPedido : (lerCfg().modo === 'silenciosa' ? 'silenciosa' : 'previa');
    const m = html.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
    const titulo = (m ? m[1].trim() : '') || 'Impressão';
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'edercar-imp-'));
    const arq = path.join(pasta, 'imp.html');
    fs.writeFileSync(arq, html);
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    let manterPasta = false;
    try {
      await win.loadFile(arq);
      await new Promise(r => setTimeout(r, 600)); // dá tempo da logo carregar

      if (modo === 'silenciosa') {
        const nome = lerCfg().impressora || '';          // vazio = impressora padrão do Windows
        return await new Promise(res => win.webContents.print(
          { silent: true, deviceName: nome, printBackground: true, landscape: true, pageSize: 'A4' },
          (ok, motivo) => res({ ok, motivo: motivo || '' })));
      }

      // ---- pré-visualização: gera PDF e abre no visualizador (zoom, imprimir, baixar) ----
      const pdf = await win.webContents.printToPDF({ printBackground: true, landscape: true, pageSize: 'A4', preferCSSPageSize: true });
      const nomeArq = titulo.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Impressão';
      const arqPdf = path.join(pasta, nomeArq + '.pdf');
      fs.writeFileSync(arqPdf, pdf);
      const previa = new BrowserWindow({
        width: 1100, height: 860, title: titulo, autoHideMenuBar: true,
        icon: path.join(__dirname, 'icone.ico'), backgroundColor: '#282828',
        webPreferences: { sandbox: true, contextIsolation: true }
      });
      previa.setMenuBarVisibility(false);
      previa.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      previa.on('closed', () => fs.rm(pasta, { recursive: true, force: true }, () => {}));
      manterPasta = true;
      await previa.loadFile(arqPdf);
      return { ok: true, motivo: '' };
    } catch (err) {
      return { ok: false, motivo: String(err.message || err) };
    } finally {
      win.destroy();
      if (!manterPasta) fs.rm(pasta, { recursive: true, force: true }, () => {});
    }
  });
}
module.exports = { registrar };
