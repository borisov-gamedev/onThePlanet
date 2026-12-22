@echo off
chcp 65001 >nul
set "BDIR=%~dp0files"
set "PDIR=%~dp0..\.."
echo Restoring backup...
xcopy /E /Y /I "%BDIR%\*" "%PDIR%\" >nul
echo Restored!
pause