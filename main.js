const { app, BrowserWindow, shell, Menu, session, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

function lerUrl() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
    return String(cfg.url || '').trim();
  } catch (e) { return ''; }
}

// Somente o /exec do app "Eder Car · Compras" é aceito (ID de implantação fixo).
const ID_IMPLANTACAO = 'AKfycbwh2canIMhmC2UphZ-sPQy3E3hpszOGxylWaUJOr005g-XdgT7AgUyOuuWuzJSbFx4GFg';
function urlDoApp(texto) {
  try {
    const u = new URL(String(texto || ''));
    return u.protocol === 'https:' &&
      u.hostname === 'script.google.com' &&
      u.port === '' && u.username === '' && u.password === '' &&
      u.search === '' && u.hash === '' &&
      u.pathname === '/macros/s/' + ID_IMPLANTACAO + '/exec';
  } catch (e) { return false; }
}

// Navegação da janela principal (will-navigate). Reaproveita urlDoApp para validar o /exec.
// O app recarrega a si mesmo com "/exec?r=<números>" (recarregarApp no Index.html); só esse
// parâmetro é tolerado e é removido antes de chamar urlDoApp. Qualquer outro query/hash é recusado.
function navegacaoPermitida(texto) {
  try {
    const u = new URL(String(texto || ''));
    if (u.protocol !== 'https:') return false;
    if (u.hostname === 'script.google.com') {
      if (u.search !== '' && !/^\?r=\d+$/.test(u.search)) return false;
      u.search = '';
      return urlDoApp(u.href);
    }
    return u.hostname === 'accounts.google.com' ||
      u.hostname === 'googleusercontent.com' ||
      u.hostname.endsWith('.googleusercontent.com');
  } catch (e) { return false; }
}

const aviso = (titulo, texto) => 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<body style="font-family:Segoe UI,Arial;background:#060d4f;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center">' +
  '<div><h2>' + titulo + '</h2><p style="opacity:.85">' + texto + '</p></div></body>');

let janela;
let timerReconexao = null;
function criar() {
  Menu.setApplicationMenu(null);
  janela = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 500,
    title: 'Eder Car · Compras',
    icon: path.join(__dirname, 'icone.ico'),
    backgroundColor: '#060d4f',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });
  const url = lerUrl();
  if (!urlDoApp(url)) {
    janela.loadURL(aviso('Link não configurado', 'Abra o arquivo config.json (na pasta do programa) e cole o link do app.'));
    return;
  }
  janela.loadURL(url);
  // Ctrl+F5 / F5 / Ctrl+R / Ctrl+Shift+R: recarrega o app baixando tudo de novo (sem cache)
  janela.webContents.on('before-input-event', (ev, input) => {
    if (input.type !== 'keyDown') return;
    const k = String(input.key || '').toLowerCase();
    if (k === 'f5' || ((input.control || input.meta) && k === 'r')) {
      ev.preventDefault();
      const atual = janela.webContents.getURL();
      if (/^https:\/\/script\.google\.com\//.test(atual) || /^https:\/\/[^/]*googleusercontent\.com\//.test(atual)) {
        janela.webContents.session.clearCache().finally(() => janela.webContents.reloadIgnoringCache());
      } else {
        janela.loadURL(url);   // estava na tela de aviso (sem conexão): tenta abrir o app de novo
      }
    }
  });
  janela.webContents.on('did-fail-load', (e, code, desc, u, principal) => {
    if (principal && code !== -3) {
      janela.loadURL(aviso('Sem conexão', 'Não foi possível abrir o app. Verifique a internet. Tentando de novo em 10 segundos…'));
      clearTimeout(timerReconexao);
      timerReconexao = setTimeout(() => janela && !janela.isDestroyed() && janela.loadURL(url), 10000);
    }
  });
  // links externos abrem no navegador padrão
  // (somente https:// abre no navegador; qualquer outro protocolo é bloqueado)
  janela.webContents.setWindowOpenHandler(({ url: u }) => {
    try { if (new URL(u).protocol === 'https:') shell.openExternal(u); } catch (e) {}
    return { action: 'deny' };
  });
  // bloqueia navegação da janela principal para fora do app/login do Google
  // (aceita a assinatura nova (event) e a antiga (event, url) do Electron)
  janela.webContents.on('will-navigate', (ev, alvo) => {
    const destino = alvo || (ev && ev.url);
    if (navegacaoPermitida(destino)) return;
    ev.preventDefault();
    try { if (new URL(String(destino)).protocol === 'https:') shell.openExternal(String(destino)); } catch (e) {}
  });
}

// ---------------------------------------------------------------------------
// ATUALIZAÇÃO AUTOMÁTICA via GitHub Releases (electron-updater)
// Ao abrir (e a cada 30 min) o programa procura uma versão nova no GitHub,
// baixa em segundo plano e oferece reiniciar para instalar.
// Só funciona no programa instalado (não em "npm start").
// ---------------------------------------------------------------------------
function iniciarAtualizador() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;   // se o usuário escolher "Depois", instala ao fechar
  autoUpdater.on('error', () => {});          // sem internet / sem release: ignora em silêncio
  autoUpdater.on('update-downloaded', (info) => {
    if (!janela || janela.isDestroyed()) return;
    dialog.showMessageBox(janela, {
      type: 'info',
      buttons: ['Reiniciar agora', 'Depois'],
      defaultId: 0, cancelId: 1,
      title: 'Atualização disponível',
      message: 'Nova versão ' + info.version + ' pronta.',
      detail: 'Reinicie o programa para concluir a atualização.'
    }).then((r) => { if (r.response === 0) autoUpdater.quitAndInstall(); });
  });
  const verificar = () => autoUpdater.checkForUpdates().catch(() => {});
  verificar();
  setInterval(verificar, 30 * 60 * 1000);
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => { if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); } });
  app.whenReady().then(async () => {
    // sempre abre a versão mais nova do app (sem cache antigo)
    try {
      await session.defaultSession.clearCache();
      await session.defaultSession.clearStorageData({ storages: ['cachestorage', 'serviceworkers'] });
    } catch (e) {}
    criar();
    iniciarAtualizador();
  });
  app.on('window-all-closed', () => app.quit());
}
