@echo off
REM Publica uma nova versao. O titulo no GitHub fica "v1.1.0", "v1.1.1"...
cd /d "%~dp0"

REM 1) sobe a versao (patch ate 10; depois 1.0.10 -> 1.1.0, ver bump-version.js)
call node bump-version.js >nul
if errorlevel 1 goto erro

REM 2) le o numero novo
for /f "usebackq" %%v in (`node -p "require('./package.json').version"`) do set VER=%%v

REM 3) salva tudo em um unico commit chamado v%VER%
git add -A
git commit -m "v%VER%"
if errorlevel 1 goto erro

REM 4) traz mudancas feitas direto no site (se houver), cria a tag e envia
git pull --rebase
if errorlevel 1 goto erro
git tag v%VER%
git push
if errorlevel 1 goto erro
git push origin v%VER%
if errorlevel 1 goto erro

echo.
echo Versao v%VER% enviada! Acompanhe em GitHub ^> aba Actions.
echo Em cerca de 5 minutos os outros PCs recebem a atualizacao.
pause
exit /b 0

:erro
echo.
echo Algo deu errado. Copie a mensagem acima e envie para o suporte.
pause
exit /b 1
