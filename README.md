# Eder Compras (Windows)

Janela Electron que abre o app "Eder Car · Compras" (Google Apps Script).
Atualiza sozinho em todos os PCs via GitHub Releases.

## Primeira vez (uma só vez)
1. Crie um repositório **público** no GitHub chamado `eder-compras-app`.
2. No `package.json`, troque `SEU_USUARIO_GITHUB` pelo seu usuário do GitHub.
3. Envie esta pasta para o repositório:
   ```
   git init
   git add -A
   git commit -m "Primeira versao"
   git branch -M main
   git remote add origin https://github.com/SEU_USUARIO_GITHUB/eder-compras-app.git
   git push -u origin main
   ```
4. No GitHub: **Settings → Actions → General → Workflow permissions → Read and write permissions** → Save.
5. Publique a primeira versão:
   ```
   git tag v1.0.0
   git push --tags
   ```
6. Em ~5 min, em **Releases** aparece o instalador `Eder Compras Setup 1.0.0.exe`. Instale em cada PC.

## Toda atualização depois
Altere o que quiser (ex.: `main.js`) e dê dois cliques em `publicar.bat`
(ou: `git add -A && git commit -m "x" && npm version patch && git push --follow-tags`).
Os PCs com o programa instalado baixam a nova versão sozinhos e pedem para reiniciar.

## Observação
O conteúdo do app (telas, planilha) fica no Google Apps Script e já atualiza sozinho
ao reimplantar lá. Este GitHub atualiza o **programa do Windows** (a janela/atalho).
