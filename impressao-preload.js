// ===== impressao-preload.js =====
// Se você já tem um preload, cole o conteúdo dentro dele. Senão, aponte webPreferences.preload para este arquivo.
const { ipcRenderer } = require('electron');

window.addEventListener('message', async ev => {
  const d = ev.data;
  if (!d || d.ederEC !== 1 || !d.id) return;
  // só responde à tela do Apps Script
  if (!/^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/i.test(ev.origin)) return;
  let r;
  try {
    if (d.op === 'ping') r = { ok: true };
    else if (d.op === 'atual') r = await ipcRenderer.invoke('ec:atual');
    else if (d.op === 'impressoras') r = await ipcRenderer.invoke('ec:impressoras');
    else if (d.op === 'definir') r = await ipcRenderer.invoke('ec:definir', d.nome);
    else if (d.op === 'imprimir') r = await ipcRenderer.invoke('ec:imprimir', d.html, d.modo);
  } catch (err) { r = { ok: false, motivo: String(err.message || err) }; }
  ev.source.postMessage({ ederEC: 1, id: d.id, r: r }, ev.origin);
});
