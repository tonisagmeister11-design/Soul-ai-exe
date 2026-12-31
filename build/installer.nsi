; Soul – Windows installer (NSIS 3)
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
RequestExecutionLevel user

!define APPNAME "Soul"
!define EXENAME "Soul.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ai.soul.desktop"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
InstallDirRegKey HKCU "Software\Soul" "InstallLocation"
BrandingText "Soul ${SHORT}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1031 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1031 "FileDescription" "Soul Setup"
VIAddVersionKey /LANG=1031 "CompanyName" "${APPNAME}"
VIAddVersionKey /LANG=1031 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1031 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1031 "LegalCopyright" "© Soul"

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "${FILES}"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "installer-sidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "installer-sidebar.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "installer-header.bmp"
!define MUI_WELCOMEPAGE_TITLE "Soul ${SHORT}"
!define MUI_WELCOMEPAGE_TEXT "Soul läuft vollständig auf diesem PC. Kein Konto, kein API-Key, keine Kosten.$\r$\n$\r$\nBeim ersten Start lädt Soul einmal sein Gehirn herunter (2 bis 38 GB, passend zu deinem PC). Danach arbeitet es auch ohne Internet.$\r$\n$\r$\nEine ältere SOUL-AI-Version wird ersetzt. Gespräche, Projekte und Erinnerungen bleiben."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXENAME}"
!define MUI_FINISHPAGE_RUN_TEXT "Soul jetzt starten"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_COMPONENTS
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "English"

!macro CLOSE_RUNNING
  FindWindow $0 "Chrome_WidgetWin_1" "Soul"
  FindWindow $1 "Chrome_WidgetWin_1" "SOUL AI"
  ${If} $0 <> 0
  ${OrIf} $1 <> 0
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Soul läuft noch. Mit OK wird es jetzt beendet." /SD IDOK IDOK +2
    Abort
    nsExec::Exec 'taskkill /IM "Soul.exe" /T /F'
    nsExec::Exec 'taskkill /IM "SOUL AI.exe" /T /F'
    Sleep 1200
  ${EndIf}
!macroend
Function .onInit
  !insertmacro CLOSE_RUNNING
FunctionEnd
Function un.onInit
  !insertmacro CLOSE_RUNNING
FunctionEnd

; Versions up to 1.2.1 were called "SOUL AI" and had their own folder. Only their own files are removed.
Function RemoveOldVersion
  ReadRegStr $R0 HKCU "${UNINSTKEY}" "InstallLocation"
  StrCmp $R0 "" shortcuts
  IfFileExists "$R0\SOUL AI.exe" 0 shortcuts
  Delete "$R0\SOUL AI.exe"
  Delete "$R0\Uninstall SOUL AI.exe"
  RMDir /r "$R0\resources"
  RMDir /r "$R0\locales"
  Delete "$R0\chrome_100_percent.pak"
  Delete "$R0\chrome_200_percent.pak"
  Delete "$R0\resources.pak"
  Delete "$R0\d3dcompiler_47.dll"
  Delete "$R0\dxcompiler.dll"
  Delete "$R0\dxil.dll"
  Delete "$R0\ffmpeg.dll"
  Delete "$R0\libEGL.dll"
  Delete "$R0\libGLESv2.dll"
  Delete "$R0\vk_swiftshader.dll"
  Delete "$R0\vk_swiftshader_icd.json"
  Delete "$R0\vulkan-1.dll"
  Delete "$R0\icudtl.dat"
  Delete "$R0\snapshot_blob.bin"
  Delete "$R0\v8_context_snapshot.bin"
  Delete "$R0\LICENSE.electron.txt"
  Delete "$R0\LICENSES.chromium.html"
  Delete "$R0\version"
  RMDir "$R0"
shortcuts:
  Delete "$DESKTOP\SOUL AI.lnk"
  Delete "$SMPROGRAMS\SOUL AI\SOUL AI.lnk"
  Delete "$SMPROGRAMS\SOUL AI\SOUL AI deinstallieren.lnk"
  RMDir "$SMPROGRAMS\SOUL AI"
FunctionEnd

Section "Soul (erforderlich)" SecMain
  SectionIn RO
  Call RemoveOldVersion
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${SRCDIR}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall Soul.exe"
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  WriteRegStr HKCU "Software\Soul" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXENAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall Soul.exe"'
  WriteRegStr HKCU "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Soul.exe" /S'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINSTKEY}" "EstimatedSize" "$0"
SectionEnd

Section "Desktop-Verknüpfung" SecDesktop
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "Das Programm Soul."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "Verknüpfung auf dem Desktop anlegen."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "un.Soul entfernen" UnSecMain
  SectionIn RO
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  !insertmacro REMOVE_FILES
  Delete "$INSTDIR\Uninstall Soul.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\Soul"
SectionEnd

Section /o "un.Heruntergeladene Gehirne und Stimme löschen" UnSecModels
  RMDir /r "$LOCALAPPDATA\Soul\models"
SectionEnd

Section /o "un.Persönliche Daten löschen (Einstellungen, Erinnerungen, Gespräche)" UnSecData
  RMDir /r "$APPDATA\SOUL AI"
SectionEnd
