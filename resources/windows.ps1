# Windows PowerShell 5.1. Return a WAV on standard output, never open a speaker.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$memory = New-Object System.IO.MemoryStream
try {
    $stock = @('Microsoft David Desktop', 'Microsoft Zira Desktop')
    $voice = $synth.GetInstalledVoices() |
        Where-Object { $_.Enabled -and $_.VoiceInfo.Name -in $stock } |
        Select-Object -First 1
    if (-not $voice) { throw 'No English voice installed.' }
    $synth.SelectVoice($voice.VoiceInfo.Name)
    if ($synth.Voice.Name -ne $voice.VoiceInfo.Name) { throw 'Stock voice unavailable.' }
    $synth.SetOutputToWaveStream($memory)
    $synth.Speak([Console]::In.ReadToEnd())
    $synth.SetOutputToNull()
    $memory.WriteTo([Console]::OpenStandardOutput())
} finally {
    $synth.Dispose()
    $memory.Dispose()
}
