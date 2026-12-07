const { app, BrowserWindow, shell, Menu, Tray, clipboard, session, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Log do atualizador: %APPDATA%\eder-compras\atualizador.log
const log = t => {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'atualizador.log'), new Date().toISOString() + ' ' + t + '\n'); } catch (e) {}
};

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

// ---------------------------------------------------------------------------
// BANDEJA DO SISTEMA (ícone perto do relógio) + iniciar com o Windows
// Fechar a janela (X) só esconde o app; para sair de vez: botão direito no ícone > Sair.
// Impressora e modo de impressão ficam em impressao.json (o mesmo arquivo da tela de configuração do app).
// ---------------------------------------------------------------------------
const iniciouOculto = process.argv.includes('--oculto');
let sair = false;          // true = o usuário pediu para sair de verdade (senão, fechar só esconde)
let tray = null;
app.on('before-quit', () => { sair = true; });

const arqPrefs = () => path.join(app.getPath('userData'), 'preferencias.json');
const lerPrefs = () => { try { return JSON.parse(fs.readFileSync(arqPrefs(), 'utf8')); } catch (e) { return {}; } };
const salvarPrefs = n => { try { fs.writeFileSync(arqPrefs(), JSON.stringify(Object.assign(lerPrefs(), n), null, 2)); } catch (e) { log('ERRO prefs: ' + e.message); } };
const impCfg = () => { try { return require('./impressao-main').lerCfg(); } catch (e) { return {}; } };
const impSalvar = n => { try { const m = require('./impressao-main'); m.gravarCfg(Object.assign(m.lerCfg(), n)); } catch (e) { log('ERRO config impressão: ' + e.message); } };
const iniciarComWindowsAtivo = () => lerPrefs().iniciarComWindows === true;

function mostrarJanela() {
  const w = janela;
  if (!w || w.isDestroyed()) return;
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
}
function aplicarInicioComWindows() {
  if (process.platform !== 'win32' || !app.isPackaged) return;   // só no programa instalado
  try { app.setLoginItemSettings({ openAtLogin: iniciarComWindowsAtivo(), path: process.execPath, args: ['--oculto'] }); }
  catch (e) { log('iniciar com o Windows: ' + e.message); }
}
function textoVersao() {
  return [
    'Eder Car · Compras v' + app.getVersion() + (app.isPackaged ? '' : ' (modo desenvolvimento)'),
    'Electron ' + process.versions.electron + ' · Chromium ' + process.versions.chrome,
    'Windows ' + os.release() + ' (' + os.arch() + ')',
    'Atualização automática: ' + (app.isPackaged ? 'ligada' : 'desligada')
  ].join('\n');
}
function ultimosBytes(f, max) {
  try {
    const st = fs.statSync(f), fd = fs.openSync(f, 'r'), len = Math.min(st.size, max), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
    return buf.toString('utf8');
  } catch (e) { return '(sem arquivo)'; }
}
function gerarDiagnostico() {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  const nome = 'edercompras-diagnostico-' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + '.txt';
  let destino;
  try { destino = path.join(app.getPath('desktop'), nome); fs.mkdirSync(path.dirname(destino), { recursive: true }); }
  catch (e) { destino = path.join(app.getPath('userData'), nome); }
  const c = impCfg();
  fs.writeFileSync(destino, [
    '=== Eder Car · Compras — diagnóstico ===',
    'Gerado em: ' + d.toLocaleString('pt-BR'), '',
    textoVersao(),
    'Computador: ' + os.hostname() + ' · memória livre ' + Math.round(os.freemem() / 1048576) + ' MB de ' + Math.round(os.totalmem() / 1048576) + ' MB',
    'Iniciar com o Windows: ' + (iniciarComWindowsAtivo() ? 'sim' : 'não'),
    'Impressão: modo ' + (c.modo || 'previa') + ' · impressora ' + (c.impressora || '(padrão do Windows)'), '',
    '=== Log do atualizador (últimos ~100 KB) ===',
    ultimosBytes(path.join(app.getPath('userData'), 'atualizador.log'), 100000)
  ].join('\n'), 'utf8');
  return destino;
}
function mostrarVersao() {
  const alvo = janela && !janela.isDestroyed() && janela.isVisible() ? janela : undefined;
  dialog.showMessageBox(alvo, {
    type: 'info', title: 'Versão', message: 'Eder Car · Compras', detail: textoVersao(),
    buttons: ['Fechar', 'Copiar versão', 'Gerar diagnóstico'], defaultId: 0, cancelId: 0, noLink: true
  }).then(r => {
    if (r.response === 1) clipboard.writeText(textoVersao());
    if (r.response === 2) { try { shell.showItemInFolder(gerarDiagnostico()); } catch (e) { log('ERRO diagnóstico: ' + e.message); } }
  }).catch(() => {});
}
function montarMenuBandeja(impressoras) {
  const c = impCfg();
  const modoAtual = ['previa', 'dialogo', 'silenciosa'].includes(c.modo) ? c.modo : 'previa';
  const modo = (m, rotulo) => ({ label: rotulo, type: 'radio', checked: modoAtual === m, click: () => impSalvar({ modo: m }) });
  return Menu.buildFromTemplate([
    { label: 'Abrir Eder Car · Compras', click: mostrarJanela },
    { type: 'separator' },
    {
      label: 'Impressão',
      submenu: [
        modo('previa', 'Só abrir a visualização (padrão)'),
        modo('dialogo', 'Abrir já a janela de imprimir'),
        modo('silenciosa', 'Imprimir direto (sem perguntar)'),
        { type: 'separator' },
        { label: 'Impressora', enabled: false },
        { label: 'Padrão do Windows', type: 'radio', checked: !c.impressora, click: () => impSalvar({ impressora: '' }) },
        ...impressoras.map(i => ({ label: i.displayName || i.name, type: 'radio', checked: c.impressora === i.name, click: () => impSalvar({ impressora: i.name }) }))
      ]
    },
    {
      label: 'Iniciar com o Windows', type: 'checkbox', checked: iniciarComWindowsAtivo(), enabled: app.isPackaged,
      click: item => { salvarPrefs({ iniciarComWindows: item.checked }); aplicarInicioComWindows(); }
    },
    { type: 'separator' },
    { label: 'Versão e diagnóstico…', click: mostrarVersao },
    { label: 'Abrir pasta do log', click: () => { try { shell.showItemInFolder(path.join(app.getPath('userData'), 'atualizador.log')); } catch (e) {} } },
    { type: 'separator' },
    { label: 'Sair', click: () => { sair = true; app.quit(); } }
  ]);
}
function criarBandeja() {
  if (tray) return;
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icone.ico')));
    tray.setToolTip('Eder Car · Compras v' + app.getVersion());
    tray.on('click', mostrarJanela);
    tray.on('double-click', mostrarJanela);
    tray.on('right-click', async () => {
      let impressoras = [];
      try { impressoras = await janela.webContents.getPrintersAsync(); } catch (e) {}
      tray.popUpContextMenu(montarMenuBandeja(impressoras));
    });
  } catch (e) { log('ícone da bandeja indisponível: ' + e.message); tray = null; }
}
function criar() {
  Menu.setApplicationMenu(null);
  janela = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 500,
    show: !iniciouOculto,
    title: 'Eder Car · Compras',
    icon: path.join(__dirname, 'icone.ico'),
    backgroundColor: '#060d4f',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'impressao-preload.js')   // ponte da impressão direta
    }
  });
  janela.on('session-end', () => { sair = true; });   // desligar/sair do Windows não pode ser barrado
  janela.on('close', ev => {
    if (sair || !tray) return;
    ev.preventDefault();
    janela.hide();
    if (!lerPrefs().avisouBandeja) {
      salvarPrefs({ avisouBandeja: true });
      try { tray.displayBalloon({ iconType: 'info', title: 'Eder Car · Compras', content: 'O programa continua aberto aqui perto do relógio. Para sair de vez, clique com o botão direito no ícone e escolha "Sair".' }); } catch (e) {}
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
// Ao abrir (e a cada 5 min) o programa procura uma versão nova no GitHub,
// baixa em segundo plano e oferece reiniciar para instalar.
// Só funciona no programa instalado (não em "npm start").
// ---------------------------------------------------------------------------
// Janela de aviso de atualização (visual do app, no lugar da caixa cinza do Windows).
// Os botões são links "eder:reiniciar" / "eder:depois", interceptados em will-navigate
// (assim não precisa de preload nem de arquivo extra no instalador).
let popupAberto = false, popAtual = null;
let baixado = false, querReiniciar = false;
function htmlAtualizacao(atual, nova, logo) {
  const e = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><style>' +
    '*{box-sizing:border-box}html,body{height:100%;margin:0}' +
    'body{font-family:Segoe UI,Roboto,Arial,sans-serif;color:#fff;background:radial-gradient(120% 90% at 50% 0%,#1a2a9c 0%,#060d4f 62%);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:26px 30px;user-select:none;-webkit-app-region:drag;border:1px solid #2f5bea66;overflow:hidden}' +
    '.logo{width:76px;height:76px;border-radius:18px;box-shadow:0 8px 24px rgba(0,0,0,.45);margin-bottom:14px}' +
    '.ok{width:76px;height:76px;border-radius:18px;background:#2f5bea;display:flex;align-items:center;justify-content:center;font-size:38px;margin-bottom:14px;box-shadow:0 8px 24px rgba(0,0,0,.45)}' +
    '.sel{font-size:11px;font-weight:700;letter-spacing:.22em;color:#8fb0ff;margin-bottom:6px}' +
    'h1{font-size:22px;margin:0 0 12px;font-weight:800}' +
    '.v{display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:14px;font-size:14px}' +
    '.v span{background:#ffffff14;border:1px solid #ffffff26;border-radius:20px;padding:4px 14px;font-weight:600}' +
    '.v span.n{background:#1e8e4e;border-color:#1e8e4e}' +
    'p{margin:0 0 20px;font-size:13.5px;line-height:1.5;color:#ffffffcc;max-width:340px}' +
    '.bt{display:flex;gap:10px;width:100%;-webkit-app-region:no-drag}' +
    'a{flex:1;text-decoration:none;font-weight:700;font-size:14.5px;padding:13px 10px;border-radius:10px;cursor:pointer;transition:filter .15s,transform .1s}' +
    'a:active{transform:scale(.97)}a:hover{filter:brightness(1.12)}' +
    'a.p{background:#2f5bea;color:#fff;box-shadow:0 4px 14px #2f5bea66}' +
    'a.s{background:#ffffff1a;color:#fff;border:1px solid #ffffff30}' +
    '#pg{display:none;width:100%}' +
    '#bar{height:10px;border-radius:6px;background:#ffffff1f;overflow:hidden;margin-bottom:10px}' +
    '#fill{height:100%;width:0;background:#2f5bea;border-radius:6px;transition:width .3s}' +
    '#pt{font-size:13px;color:#ffffffcc}' +
    '</style><body>' +
    (logo ? '<img class="logo" src="' + logo + '">' : '<div class="ok">⬆</div>') +
    '<div class="sel">EDER CAR · COMPRAS</div><h1>Nova atualização encontrada!</h1>' +
    '<div class="v"><span>v' + e(atual) + '</span>→<span class="n">v' + e(nova) + '</span></div>' +
    '<p id="tx">O aplicativo precisa ser reiniciado para a atualização ser aplicada.</p>' +
    '<div class="bt" id="bt"><a class="s" href="eder:depois" onclick="console.log(\'eder:depois\');return false">Reiniciar depois</a>' +
    '<a class="p" href="eder:reiniciar" onclick="console.log(\'eder:reiniciar\');return false">Reiniciar agora</a></div>' +
    '<div id="pg"><div id="bar"><div id="fill"></div></div><div id="pt">Baixando atualização… 0%</div></div>' +
    '<script>function __modo(){document.getElementById("bt").style.display="none";document.getElementById("pg").style.display="block";document.getElementById("tx").textContent="Baixando a atualização. O aplicativo reinicia sozinho ao terminar."}' +
    'function __p(n){document.getElementById("fill").style.width=n+"%";document.getElementById("pt").textContent=n>=100?"Reiniciando…":"Baixando atualização… "+n+"%"}</script>' +
    '</body></html>';
}
function atualizarProgressoPopup(pct) {
  if (popAtual && !popAtual.isDestroyed() && querReiniciar)
    popAtual.webContents.executeJavaScript('__p(' + Math.round(pct) + ')').catch(() => {});
}
function mostrarPopupAtualizacao(versaoNova, aoReiniciar) {
  if (popupAberto || !janela || janela.isDestroyed()) return;
  popupAberto = true;
  log('abrindo pop-up');
  // logo reduzida (evita data: URL gigante, que o Chromium pode recusar em silêncio)
  let logo = '';
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'icone.png'));
    if (!img.isEmpty()) logo = img.resize({ width: 152, height: 152 }).toDataURL();
  } catch (e) { log('logo falhou: ' + e.message); }
  let decidido = false, exibido = false, vigia = null;
  const pop = new BrowserWindow({
    parent: janela, show: false, frame: false, resizable: false, minimizable: false, maximizable: false,
    width: 440, height: 420, backgroundColor: '#060d4f',
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  popAtual = pop;
  // "Reiniciar agora": se já baixou, reinicia; senão espera o download (barra de progresso no pop-up)
  const pedirReinicio = () => {
    if (baixado) return true;
    querReiniciar = true;
    log('reinício pedido, aguardando download');
    return false;
  };
  const fechar = reiniciar => {
    if (decidido) return;
    decidido = true;
    clearTimeout(vigia);
    popupAberto = false; popAtual = null;
    log(reiniciar ? 'usuário escolheu reiniciar agora' : 'usuário escolheu reiniciar depois');
    if (!pop.isDestroyed()) pop.destroy();
    if (reiniciar) aoReiniciar();
  };
  const agora = () => {
    if (decidido) return;
    if (pedirReinicio()) fechar(true);
    else if (!pop.isDestroyed()) pop.webContents.executeJavaScript('__modo()').catch(() => {});
  };
  // plano B: se o pop-up não aparecer, usa a caixa nativa do Windows
  const alternativa = motivo => {
    if (decidido) return;
    decidido = true;
    clearTimeout(vigia);
    log('pop-up falhou (' + motivo + '), usando caixa do Windows');
    popAtual = null;
    if (!pop.isDestroyed()) pop.destroy();
    dialog.showMessageBox(janela && !janela.isDestroyed() ? janela : undefined, {
      type: 'info', title: 'Eder Car · Compras', buttons: ['Reiniciar depois', 'Reiniciar agora'], defaultId: 1, cancelId: 0,
      message: 'Nova atualização encontrada! (v' + app.getVersion() + ' → v' + versaoNova + ')',
      detail: 'O aplicativo precisa ser reiniciado para a atualização ser aplicada.'
    }).then(r => { popupAberto = false; if (r.response === 1 && pedirReinicio()) aoReiniciar(); })
      .catch(() => { popupAberto = false; });
  };
  const decidir = alvo => {
    const a = String(alvo || '');
    if (a.indexOf('eder:reiniciar') === 0) agora();
    else if (a.indexOf('eder:depois') === 0) fechar(false);
  };
  const bloquear = (ev, alvo) => {
    const d = String(alvo || (ev && ev.url) || '');
    if (d.indexOf('eder:') === 0) { ev.preventDefault(); decidir(d); }
    else if (d.indexOf('data:') !== 0) ev.preventDefault();
  };
  pop.webContents.on('will-navigate', bloquear);
  pop.webContents.on('will-frame-navigate', bloquear);
  // os botões avisam via console.log('eder:...') (funciona em qualquer versão do Electron)
  pop.webContents.on('console-message', (ev, level, message) => {
    decidir(typeof message === 'string' ? message : (ev && ev.message));
  });
  pop.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  pop.webContents.on('before-input-event', (ev, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') { ev.preventDefault(); fechar(false); }
    if (input.type === 'keyDown' && input.key === 'Enter') { ev.preventDefault(); agora(); }
  });
  pop.webContents.on('did-fail-load', (e, code, desc) => { if (code !== -3) alternativa('load ' + code + ' ' + desc); });
  pop.once('ready-to-show', () => {
    if (decidido || pop.isDestroyed()) return;
    exibido = true;
    if (janela && !janela.isDestroyed()) { if (janela.isMinimized()) janela.restore(); if (!janela.isVisible()) janela.show(); }
    pop.center(); pop.show(); pop.focus();
    log('pop-up exibido');
  });
  pop.on('closed', () => { clearTimeout(vigia); if (!decidido) { decidido = true; popupAberto = false; popAtual = null; } });
  vigia = setTimeout(() => { if (!exibido) alternativa('timeout 4s'); }, 4000);
  pop.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(htmlAtualizacao(app.getVersion(), versaoNova, logo)))
    .catch(e => alternativa('loadURL ' + (e && e.message)));
}

function iniciarAtualizador() {
  if (!app.isPackaged) return;
  let autoUpdater;
  let CancellationToken;
  try { ({ autoUpdater, CancellationToken } = require('electron-updater')); } catch (e) { return; }
  autoUpdater.autoDownload = false;            // o download é iniciado manualmente (com log e vigia)
  autoUpdater.disableDifferentialDownload = true;   // o download diferencial travava sem erro
  autoUpdater.autoInstallOnAppQuit = true;   // se o usuário escolher "Depois", instala ao fechar
  log('versão instalada ' + app.getVersion());
  autoUpdater.on('error', (e) => log('ERRO: ' + (e && e.message ? String(e.message).split('\n')[0] : e)));
  let baixando = false, token = null, ultimoSinal = 0;
  const iniciarDownload = () => {
    if (baixando) return;
    baixando = true; ultimoSinal = Date.now();
    token = new CancellationToken();
    log('iniciando download');
    autoUpdater.downloadUpdate(token)
      .catch(e => log('ERRO download: ' + (e && e.message ? String(e.message).split('\n')[0] : e)))
      .finally(() => { baixando = false; });
  };
  const avisadas = new Set();   // não repete o pop-up da mesma versão a cada 5 min
  autoUpdater.on('update-available', (i) => {
    const v = i && i.version;
    log('achou versão ' + v);
    iniciarDownload();
    if (v && !avisadas.has(v)) {
      avisadas.add(v);
      baixado = false; querReiniciar = false;
      mostrarPopupAtualizacao(v, () => { sair = true; autoUpdater.quitAndInstall(); });
    }
  });
  autoUpdater.on('update-not-available', () => log('nenhuma versão mais nova'));
  let ultimoPct = -10;
  autoUpdater.on('download-progress', (p) => {
    ultimoSinal = Date.now();
    atualizarProgressoPopup(p.percent);
    if (p.percent - ultimoPct >= 10) { ultimoPct = p.percent; log('baixando ' + Math.round(p.percent) + '%'); }
  });
  autoUpdater.on('checking-for-update', () => log('verificando...'));
  autoUpdater.on('update-downloaded', (info) => {
    log('download concluído ' + (info && info.version));
    baixado = true;
    atualizarProgressoPopup(100);
    if (querReiniciar) { log('reiniciando para instalar'); setTimeout(() => { sair = true; autoUpdater.quitAndInstall(); }, 600); }
  });
  const verificar = () => {
    // download parado há mais de 3 min: cancela e tenta de novo
    if (baixando && Date.now() - ultimoSinal > 3 * 60 * 1000) {
      log('download parado, cancelando para tentar de novo');
      try { token.cancel(); } catch (e) {}
      baixando = false;
    }
    autoUpdater.checkForUpdates().catch(e => log('ERRO verificação: ' + (e && e.message ? String(e.message).split('\n')[0] : e)));
  };
  verificar();
  setInterval(verificar, 5 * 60 * 1000);
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => mostrarJanela());
  app.whenReady().then(async () => {
    // sempre abre a versão mais nova do app (sem cache antigo)
    try {
      await session.defaultSession.clearCache();
      await session.defaultSession.clearStorageData({ storages: ['cachestorage', 'serviceworkers'] });
    } catch (e) {}
    try { require('./impressao-main').registrar(); }   // impressão direta / escolha da impressora
    catch (e) { log('ERRO impressão: ' + (e && e.message ? e.message : e)); }   // nunca deixa o app sem abrir
    criar();
    criarBandeja();
    aplicarInicioComWindows();
    iniciarAtualizador();
  });
  app.on('window-all-closed', () => { if (!tray || sair) app.quit(); });
}