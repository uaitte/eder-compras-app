@echo off
REM Publica uma nova versão: sobe o código e cria a tag; o GitHub gera o instalador sozinho.
REM Uso: dê dois cliques. (precisa ter feito o passo de git/login uma vez)
cd /d "%~dp0"
git add -A
git commit -m "Atualizacao" 2>nul
call npm version patch -m "Versao %%s"
git push --follow-tags
echo.
echo Pronto! Acompanhe em GitHub ^> aba Actions. Em ~5 min os outros PCs recebem a atualizacao.
pause
