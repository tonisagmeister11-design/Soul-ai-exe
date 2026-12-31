# Soul: offline speech recognition via Windows System.Speech. Runs only while the user has the
# microphone switched on in SOUL; writes JSON lines (ready / level / partial / final / error).
param([string]$Culture = 'de-DE')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Speech
  $all = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  if ($all.Count -eq 0) { Out-Json @{ type = 'error'; message = 'Keine Windows-Spracherkennung installiert. Einstellungen > Zeit und Sprache > Sprache > Sprachpaket mit Spracherkennung installieren – oder in Soul unter Einstellungen > Stimme die lokale Stimme laden.' }; exit 2 }
  $info = $all | Where-Object { $_.Culture.Name -eq $Culture } | Select-Object -First 1
  if (-not $info) { $info = $all | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $Culture.Substring(0,2) } | Select-Object -First 1 }
  if (-not $info) { $info = $all[0] }
  $eng = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
  $eng.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  try { $eng.SetInputToDefaultAudioDevice() }
  catch { Out-Json @{ type = 'error'; message = 'Kein Mikrofon gefunden. Bitte ein Mikrofon anschließen und in den Windows-Soundeinstellungen als Standard-Aufnahmegerät festlegen.' }; exit 3 }
  $eng.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(700)
  Register-ObjectEvent -InputObject $eng -EventName SpeechRecognized -SourceIdentifier rec | Out-Null
  Register-ObjectEvent -InputObject $eng -EventName SpeechHypothesized -SourceIdentifier hyp | Out-Null
  Register-ObjectEvent -InputObject $eng -EventName AudioLevelUpdated -SourceIdentifier lvl | Out-Null
  $eng.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
  Out-Json @{ type = 'ready'; culture = $info.Culture.Name; recognizer = $info.Name; available = @($all | ForEach-Object { $_.Culture.Name }) }
  $lastLevel = [DateTime]::MinValue
  while ($true) {
    $e = Wait-Event -Timeout 1
    if ($null -eq $e) { continue }
    switch ($e.SourceIdentifier) {
      'rec' { $r = $e.SourceEventArgs.Result; if ($r -and $r.Confidence -gt 0.2) { Out-Json @{ type = 'final'; text = $r.Text; confidence = $r.Confidence } } }
      'hyp' { Out-Json @{ type = 'partial'; text = $e.SourceEventArgs.Result.Text } }
      'lvl' { if (([DateTime]::Now - $lastLevel).TotalMilliseconds -gt 50) { $lastLevel = [DateTime]::Now; Out-Json @{ type = 'level'; level = $e.SourceEventArgs.AudioLevel } } }
    }
    Remove-Event -EventIdentifier $e.EventIdentifier
  }
} catch {
  Out-Json @{ type = 'error'; message = $_.Exception.Message }
  exit 1
}
