// ===== impressao-main.js  (processo principal do Electron) =====
// No seu main.js:   require('./impressao-main').registrar();
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');

const arqCfg = () => path.join(app.getPath('userData'), 'impressao.json');
const lerCfg = () => { try { return JSON.parse(fs.readFileSync(arqCfg(), 'utf8')); } catch (e) { return {}; } };
const gravarCfg = c => fs.writeFileSync(arqCfg(), JSON.stringify(c));
// só aceita pedidos vindos da página do Apps Script
const confiavel = e => !!(e.senderFrame && /^https:\/\/script\.google\.com\//.test(e.senderFrame.url));

// ---------- Ícone de imprimir do visualizador de PDF -> impressora escolhida, sem perguntar ----------
// (mesmo comportamento do Edercar Oficina). Clicar na impressora do visualizador, ou Ctrl+P,
// imprime direto na impressora escolhida na tela de configuração (ou na padrão do Windows).
const MARCA = '__EDERCAR_IMPRIMIR__';
const SCRIPT_ICONE = `(function () {
  if (window.__ederImprimir) return 'ja';
  window.__ederImprimir = true;
  function disparar(e) { e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation(); console.log('${MARCA}'); }
  function ehImprimir(e) {
    var caminho = (e.composedPath && e.composedPath()) || [];
    for (var i = 0; i < caminho.length; i++) {
      var el = caminho[i];
      if (!el || !el.getAttribute) continue;
      var id = el.id || '';
      var rotulo = (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || '');
      if (id === 'print' || /^\\s*(imprimir|print)\\s*$/i.test(rotulo.trim())) return true;
    }
    return false;
  }
  ['click', 'pointerup', 'mouseup'].forEach(function (tipo) {
    document.addEventListener(tipo, function (e) {
      if (!ehImprimir(e)) return;
      if (tipo === 'click') disparar(e); else { e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation(); }
    }, true);
  });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 'p') disparar(e);
  }, true);
  return 'ok';
})()`;

function imprimirDaPrevia(janela, silenciosa, fechar) {
  if (!janela || janela.isDestroyed()) return;
  const opts = { silent: silenciosa, printBackground: true };
  const nome = lerCfg().impressora || '';
  if (nome) opts.deviceName = nome;
  janela.webContents.print(opts, (ok) => { if (ok && silenciosa && fechar && !janela.isDestroyed()) janela.close(); });
}

function ligarIconeImprimir(janela) {
  const wc = janela.webContents;
  let ultimo = 0;
  const imprimir = () => {
    if (Date.now() - ultimo < 2500) return; // evita impressão dupla
    ultimo = Date.now();
    imprimirDaPrevia(janela, true, lerCfg().fecharApos !== false);
  };
  wc.on('console-message', (e, nivel, mensagem) => {
    const msg = (e && e.message) || mensagem || '';
    if (msg === MARCA) imprimir();
  });
  wc.on('before-input-event', (e, input) => { // reserva: Ctrl+P com o foco fora do visualizador
    if (input.type === 'keyDown' && input.control && !input.shift && !input.alt && String(input.key).toLowerCase() === 'p') {
      e.preventDefault(); imprimir();
    }
  });
  // o visualizador de PDF é uma moldura interna (chrome-extension://...) que demora a montar: tenta por alguns segundos
  let tentativas = 0;
  const iv = setInterval(() => {
    if (janela.isDestroyed() || ++tentativas > 40) { clearInterval(iv); return; }
    let frames = [];
    try { frames = wc.mainFrame.framesInSubtree; } catch (err) {}
    frames.forEach((f) => {
      if (!/^chrome-extension:/i.test(f.url || '')) return;
      f.executeJavaScript(SCRIPT_ICONE).catch(() => {});
    });
  }, 500);
  janela.on('closed', () => clearInterval(iv));
}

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

  // modo: 'previa' (padrão)  = abre o PDF numa janela; o ícone de imprimir manda direto pra impressora escolhida
  //       'dialogo'          = abre o PDF já com a janela de imprimir do Windows
  //       'silenciosa'       = imprime direto, sem mostrar nada (jeito antigo)
  // A página pode mandar { modo } no pedido; senão vale o "modo" do impressao.json; senão 'previa'.
  ipcMain.handle('ec:imprimir', async (e, html, modoPedido) => {
    if (!confiavel(e) || typeof html !== 'string' || html.length > 15e6) return { ok: false, motivo: 'pedido recusado' };
    const validos = ['previa', 'dialogo', 'silenciosa'];
    const modo = validos.includes(modoPedido) ? modoPedido : (validos.includes(lerCfg().modo) ? lerCfg().modo : 'silenciosa');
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
        const opcoes = { silent: true, printBackground: true, landscape: true, pageSize: 'A4' };
        if (nome) opcoes.deviceName = nome;               // sem nome = impressora padrão (não manda deviceName vazio)
        return await new Promise(res => win.webContents.print(opcoes,
          (ok, motivo) => res({ ok, motivo: motivo || (ok ? '' : 'a impressora recusou o trabalho') })));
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
      if (modo === 'previa') ligarIconeImprimir(previa);
      await previa.loadFile(arqPdf);
      if (modo === 'dialogo') setTimeout(() => imprimirDaPrevia(previa, false, false), 1500); // dá tempo do PDF desenhar
      return { ok: true, motivo: '' };
    } catch (err) {
      return { ok: false, motivo: String(err.message || err) };
    } finally {
      win.destroy();
      if (!manterPasta) fs.rm(pasta, { recursive: true, force: true }, () => {});
    }
  });
}
module.exports = { registrar, lerCfg, gravarCfg };
