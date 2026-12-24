@echo off
chcp 65001 >nul
set "PATCH_BAT=%~f0"
set "PROJECT_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=$env:PATCH_BAT; $s=[System.IO.File]::ReadAllText($p,[System.Text.Encoding]::UTF8); $m='###PS'+'START###'; $i=$s.IndexOf($m); if($i -lt 0){throw 'Marker not found'}; try { [ScriptBlock]::Create($s.Substring($i+$m.Length)).Invoke() } catch { Write-Host $_ -ForegroundColor Red; exit 1 }"
echo.
pause
exit /b
###PSSTART###
$ErrorActionPreference = 'Stop'
$root = $env:PROJECT_DIR.TrimEnd('\', '/')
if (-not (Test-Path (Join-Path $root 'index.html')) -or -not (Test-Path (Join-Path $root 'js\main.js'))) {
  throw "Запустите скрипт из корня проекта (рядом с index.html и js\main.js)."
}

function Set-Utf8Clipboard([string]$text) {
  try {
    Set-Clipboard -Value $text -ErrorAction Stop
    return
  } catch { }
  $script:clipErr = $null
  $th = New-Object System.Threading.Thread([System.Threading.ThreadStart]{
    try {
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.Clipboard]::SetText($text)
    } catch { $script:clipErr = $_ }
  })
  $th.SetApartmentState([System.Threading.ApartmentState]::STA)
  $th.Start()
  $th.Join()
  if ($script:clipErr) { throw "Не удалось записать в буфер обмена: $($script:clipErr)" }
}

function Get-ProjectTree([string]$base) {
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.AppendLine('=== СХЕМА ФАЙЛОВ ПРОЕКТА ===')
  $skipDirs = @('backups', '.git', 'node_modules', '.vscode')
  function Walk([string]$dir, [string]$prefix) {
    $items = Get-ChildItem -LiteralPath $dir -Force | Where-Object {
      if ($_.PSIsContainer) { return ($skipDirs -notcontains $_.Name) }
      return ($_.Extension -in @('.html', '.js', '.css', '.md', '.json'))
    } | Sort-Object @{Expression={-not $_.PSIsContainer}}, Name
    foreach ($it in $items) {
      if ($it.PSIsContainer) {
        [void]$sb.AppendLine("$prefix$($it.Name)/")
        Walk $it.FullName "$prefix  "
      } else {
        [void]$sb.AppendLine("$prefix$($it.Name)")
      }
    }
  }
  Walk $base ''
  return $sb.ToString()
}

function Resolve-EntryList([string[]]$patterns) {
  $found = New-Object System.Collections.Generic.List[string]
  foreach ($pat in $patterns) {
    $full = Join-Path $root ($pat -replace '/', '\')
    if ($pat.EndsWith('/*')) {
      $dir = $full.Substring(0, $full.Length - 2)
      if (Test-Path $dir) {
        Get-ChildItem -LiteralPath $dir -File -Filter '*.js' | Sort-Object Name | ForEach-Object {
          $rel = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
          if (-not $found.Contains($rel)) { $found.Add($rel) }
        }
      }
    } elseif (Test-Path $full -PathType Leaf) {
      $rel = $pat.Replace('\', '/')
      if (-not $found.Contains($rel)) { $found.Add($rel) }
    }
  }
  return $found
}

$presets = [ordered]@{
  '1' = @{ Label = 'Баланс, цены, параметры, новые предметы/рецепты'; Files = @('js/config.js','js/data/balance.js','js/data/balanceOverrides.js','js/data/items.js','js/data/recipes.js','js/data/structures.js','js/data/research.js') }
  '2' = @{ Label = 'Еда, готовка, купола, буры, ПК, постройка/разборка'; Files = @('js/systems/structures.js','js/systems/structures/*','js/ui/structureUI.js','js/ui/structures/*','js/systems/powerGrid.js','js/data/structures.js') }
  '3' = @{ Label = 'Бой, ИИ животных/монстров, ульи, эволюция, лужи'; Files = @('js/systems/entities.js','js/systems/player.js','js/data/floraFauna.js','js/data/balance.js','js/app/combatController.js') }
  '4' = @{ Label = 'Выживание, температура, кислород, дебаффы, бег/вес'; Files = @('js/systems/player.js','js/systems/inventory.js','js/ui/hud.js','js/data/balance.js','js/app/debuffAlerts.js') }
  '5' = @{ Label = 'Биомы, озёра, моря, лёд, погода, туман войны'; Files = @('js/systems/world.js','js/systems/time.js','js/data/biomes.js','js/data/climate.js','js/data/balance.js') }
  '6' = @{ Label = 'Инвентарь, перетаскивание, крафт, модалки предметов'; Files = @('js/ui/inventoryUI.js','js/systems/inventory.js','js/systems/craftPlanner.js','js/data/items.js','js/data/recipes.js') }
  '7' = @{ Label = 'Карта, метки, переход, транспорт, логистика, выделение'; Files = @('js/ui/mapUI.js','js/systems/travel.js','js/systems/vehicles.js','js/systems/logistics.js','js/systems/areaActions.js','js/ui/windowManager.js','js/app/areaController.js') }
  '8' = @{ Label = 'Отрисовка, свет, камера, атмосфера, CSS'; Files = @('js/renderer.js','js/systems/atmosphere.js','css/base.css','css/world.css','css/hud.css','css/modals.css') }
  '9' = @{ Label = 'Исследования, дерево наук, меню, сейвы, креатив'; Files = @('js/systems/research.js','js/ui/researchTreeUI.js','js/data/research.js','js/systems/saveManager.js','js/ui/menuUI.js','js/ui/creativeUI.js','js/app/creativeController.js','js/app/sessionController.js') }
  'M' = @{ Label = 'Главный оркестратор (js/main.js + js/app/*)'; Files = @('js/main.js','js/app/*','ARCHITECTURE.md') }
  'A' = @{ Label = 'Только схема файлов + ARCHITECTURE.md'; Files = @('ARCHITECTURE.md') }
}

$includeMain = $false
while ($true) {
  Write-Host ''
  Write-Host '======================================================' -ForegroundColor Cyan
  Write-Host '   СБОРЩИК КОНТЕКСТА В БУФЕР ОБМЕНА (Planet Survival)' -ForegroundColor Cyan
  Write-Host '======================================================' -ForegroundColor Cyan
  foreach ($k in $presets.Keys) {
    Write-Host ("  [{0}] {1}" -f $k, $presets[$k].Label)
  }
  $mainFlag = if ($includeMain) { 'ВКЛ' } else { 'ВЫКЛ' }
  Write-Host ("  [J] Автодобавлять js/main.js: {0}" -f $mainFlag) -ForegroundColor Yellow
  Write-Host '  [0] Выход'
  Write-Host '  (Можно объединять: например 12 или 2,4)' -ForegroundColor DarkGray
  $choice = (Read-Host 'Выберите номер').Trim().ToUpper()
  if (-not $choice -or $choice -eq '0') { break }
  if ($choice -eq 'J') { $includeMain = -not $includeMain; continue }

  $keys = @()
  foreach ($ch in ($choice -replace '[,;\s]+', '').ToCharArray()) {
    $ks = [string]$ch
    if ($presets.Contains($ks) -and ($keys -notcontains $ks)) { $keys += $ks }
  }
  if ($keys.Count -eq 0) {
    Write-Host 'Неверный выбор.' -ForegroundColor Red
    continue
  }

  $fileList = New-Object System.Collections.Generic.List[string]
  foreach ($k in $keys) {
    foreach ($f in (Resolve-EntryList $presets[$k].Files)) {
      if (-not $fileList.Contains($f)) { $fileList.Add($f) }
    }
  }
  if ($includeMain -and -not $fileList.Contains('js/main.js')) {
    $fileList.Add('js/main.js')
  }

  $out = New-Object System.Text.StringBuilder
  [void]$out.AppendLine((Get-ProjectTree $root))
  [void]$out.AppendLine("=== ВЫБРАННЫЕ КАТЕГОРИИ: $($keys -join ', ') | ФАЙЛОВ: $($fileList.Count) ===")
  foreach ($rel in $fileList) {
    [void]$out.AppendLine("  - $rel")
  }
  [void]$out.AppendLine('')

  foreach ($rel in $fileList) {
    $fp = Join-Path $root ($rel -replace '/', '\')
    $content = [System.IO.File]::ReadAllText($fp, [System.Text.Encoding]::UTF8)
    [void]$out.AppendLine("--- START OF FILE $rel ---")
    [void]$out.AppendLine('')
    [void]$out.AppendLine($content)
    [void]$out.AppendLine('')
  }

  $finalText = $out.ToString()
  Set-Utf8Clipboard $finalText
  $kb = [Math]::Round(([System.Text.Encoding]::UTF8.GetByteCount($finalText) / 1024), 1)
  $approxTok = [Math]::Round($finalText.Length / 3.5)
  Write-Host ("`nСкопировано в буфер! Файлов: {0} | {1} КБ | ~{2} токенов" -f $fileList.Count, $kb, $approxTok) -ForegroundColor Green
  foreach ($rel in $fileList) { Write-Host "  + $rel" -ForegroundColor Gray }
}