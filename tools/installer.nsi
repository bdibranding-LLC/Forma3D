Unicode true
RequestExecutionLevel user
Name "Forma3D @VERSION@"
OutFile "Forma3D-Setup-@VERSION@-@BUILD@-x64.exe"
InstallDir "$LOCALAPPDATA\Forma3D"
SetCompressor /SOLID lzma
SetCompressorDictSize 32
CRCCheck force
BrandingText "bdibranding LLC"
VIProductVersion "@VERSION@.0"
VIAddVersionKey "ProductName" "Forma3D"
VIAddVersionKey "FileDescription" "Forma3D per-user installer for Windows x64"
VIAddVersionKey "CompanyName" "bdibranding LLC"
VIAddVersionKey "LegalCopyright" "Copyright 2026 bdibranding LLC"
VIAddVersionKey "FileVersion" "@VERSION@.0"
VIAddVersionKey "ProductVersion" "@VERSION@.0"
VIAddVersionKey "Comments" "Build @BUILD@"
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!define MUI_ICON "Forma3D.ico"
!define MUI_UNICON "Forma3D.ico"
!define MUI_WELCOMEPAGE_TITLE "Install Forma3D @VERSION@"
!define MUI_WELCOMEPAGE_TEXT "Set up Forma3D for this Windows account. The app includes its own Node.js runtime and the Scout example.$\r$\n$\r$\nBefore updating, close Forma3D and back up your work. Projects and exports stay on this PC.$\r$\n$\r$\nBlender 5.2 is optional for exports and rendering."
!define MUI_FINISHPAGE_TEXT "Open Forma3D from your desktop or Start menu. The editor opens in its own window. Close that window to stop Forma3D.$\r$\n$\r$\nFind the Scout sample in the Forma3D Start menu folder."
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\START-HERE.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Open the quick start guide"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
; Forma3D starts setup with /UPDATE for an update the user asked for in the
; editor. Only the progress page is shown, and the editor reopens afterwards.
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipWhenUpdating
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipWhenUpdating
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Forma3D-bdibranding"
Var LegacyDefaults
Var Updating
Var Tab
Function SkipWhenUpdating
  StrCmp $Updating "1" 0 +2
  Abort
FunctionEnd
Function .onInit
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  IfErrors +2
  StrCpy $Updating "1"
  ClearErrors
  ${GetOptions} $R0 "/TAB" $R1
  IfErrors +2
  StrCpy $Tab "1"
  ClearErrors
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Forma3D requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  StrCmp $Updating "1" 0 +4
  IfFileExists "$INSTDIR\.forma3d-managed" +3
  MessageBox MB_ICONSTOP "Forma3D is not installed in the usual folder. Run this installer without /UPDATE." /SD IDOK
  Abort
  IfFileExists "$INSTDIR\*.*" 0 ready
  IfFileExists "$INSTDIR\.forma3d-managed" check_existing
  MessageBox MB_ICONSTOP "The Forma3D target folder contains other files. Setup has left that folder unchanged." /SD IDOK
  Abort
  check_existing:
  ; Detect an upgrade before this run creates its management marker.
  IfSilent ready
  ; An update from the editor never asks to move storage either.
  StrCmp $Updating "1" ready
  IfFileExists "$INSTDIR\data\*.*" found
  IfFileExists "$INSTDIR\exports\*.*" found ready
  found:
  StrCpy $LegacyDefaults "1"
  ready:
FunctionEnd

Section "Forma3D"
  SetShellVarContext current
  SetOverwrite on
  StrCmp $Updating "1" 0 closed
  SetAutoClose true
  ; The editor closes itself after starting this update. Its runtime stays
  ; locked until then, so wait for up to a minute before touching anything.
  DetailPrint "Waiting for Forma3D to close"
  StrCpy $2 0
  waiting:
  ClearErrors
  FileOpen $0 "$INSTDIR\runtime\node.exe" a
  IfErrors 0 unlocked
  IntOp $2 $2 + 1
  IntCmp $2 120 still_open
  Sleep 500
  Goto waiting
  still_open:
  MessageBox MB_ICONSTOP "Forma3D is still open, so nothing was changed.$\r$\n$\r$\nClose Forma3D, then run this update again:$\r$\n$EXEPATH" /SD IDOK
  Abort
  unlocked:
  FileClose $0
  closed:
  ; Use only the new installer's temporary helpers. Never run the old Node
  ; executable or scripts to inspect their own replacement.
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "payload\runtime\node.exe"
  File "windows_upgrade.mjs"
  File "windows_legacy_assets.mjs"
  File "payload.sha256.json"
  nsExec::ExecToStack '"$PLUGINSDIR\node.exe" "$PLUGINSDIR\windows_upgrade.mjs" --check @BUILD@ "$INSTDIR"'
  Pop $0
  Pop $1
  StrCmp $0 "0" checked
  MessageBox MB_ICONSTOP "Setup could not verify the installation folder.$\r$\n$1" /SD IDOK
  Abort
  checked:
  SetOutPath "$INSTDIR"
  ; Permit a retry after an interrupted first install. On upgrades retain
  ; the old inventory until the complete replacement has been verified.
  IfFileExists "$INSTDIR\.forma3d-managed" extracting
  FileOpen $0 "$INSTDIR\.forma3d-managed" w
  FileWrite $0 "bdibranding LLC Forma3D Windows x64 @BUILD@"
  FileClose $0
  extracting:
  !include "install.nsh"
  SetOutPath "$INSTDIR"
  nsExec::ExecToStack '"$PLUGINSDIR\node.exe" "$PLUGINSDIR\windows_upgrade.mjs" --finish @BUILD@ "$INSTDIR"'
  Pop $0
  Pop $1
  DetailPrint "$1"
  StrCmp $0 "0" verified
  MessageBox MB_ICONSTOP "Setup could not verify the installed files.$\r$\n$1" /SD IDOK
  Abort
  verified:
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfSilent done
  CreateDirectory "$SMPROGRAMS\Forma3D"
  ; The launcher hands over to a hidden copy and exits, so start it minimised.
  CreateShortCut "$SMPROGRAMS\Forma3D\Forma3D.lnk" "$INSTDIR\runtime\node.exe" '$\"$INSTDIR\launch.mjs$\"' "$INSTDIR\Forma3D.ico" 0 SW_SHOWMINIMIZED
  ; An update leaves the desktop alone if the user removed the shortcut.
  StrCmp $Updating "1" 0 +2
  IfFileExists "$DESKTOP\Forma3D.lnk" 0 +2
  CreateShortCut "$DESKTOP\Forma3D.lnk" "$INSTDIR\runtime\node.exe" '$\"$INSTDIR\launch.mjs$\"' "$INSTDIR\Forma3D.ico" 0 SW_SHOWMINIMIZED
  CreateShortCut "$SMPROGRAMS\Forma3D\Forma3D in a browser tab.lnk" "$INSTDIR\runtime\node.exe" '$\"$INSTDIR\launch.mjs$\" --tab' "$INSTDIR\Forma3D.ico"
  CreateShortCut "$SMPROGRAMS\Forma3D\Scout sample.lnk" "$INSTDIR\examples"
  CreateShortCut "$SMPROGRAMS\Forma3D\Quick start.lnk" "$INSTDIR\START-HERE.txt"
  ; Double-clicking a portable project opens it for review in Forma3D.
  WriteRegStr HKCU "Software\Classes\.forma3d" "" "Forma3D.Project"
  WriteRegStr HKCU "Software\Classes\Forma3D.Project" "" "Forma3D project"
  WriteRegStr HKCU "Software\Classes\Forma3D.Project\DefaultIcon" "" "$INSTDIR\Forma3D.ico"
  WriteRegStr HKCU "Software\Classes\Forma3D.Project\shell\open\command" "" '$\"$INSTDIR\runtime\node.exe$\" $\"$INSTDIR\launch.mjs$\" $\"%1$\"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "Forma3D"
  WriteRegStr HKCU "${APPKEY}" "Publisher" "bdibranding LLC"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "@VERSION@ (@BUILD@)"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\Forma3D.ico"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1

  StrCmp $Updating "1" 0 installed
  StrCmp $Tab "1" 0 +3
  ExecShell "open" "$INSTDIR\runtime\node.exe" '$\"$INSTDIR\launch.mjs$\" --tab --updated'
  Goto done
  ExecShell "open" "$INSTDIR\runtime\node.exe" '$\"$INSTDIR\launch.mjs$\" --updated' SW_SHOWMINIMIZED
  Goto done
  installed:
  ; Never assume consent to move projects. The bundled runtime owns all
  ; preflight checks, the same-volume move and any rollback.
  StrCmp $LegacyDefaults "1" 0 done
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Move existing Forma3D storage outside the install folder?$\r$\n$\r$\nSetup can move the existing data and exports folders from$\r$\n$INSTDIR$\r$\nto$\r$\n$INSTDIR User Data$\r$\n$\r$\nThis includes projects, settings and saved keys in those folders. Custom locations stay unchanged.$\r$\n$\r$\nChoose Yes only after closing Forma3D and backing up your work. Choose No to keep the current folders." /SD IDNO IDYES move_storage IDNO done
  Goto done
  move_storage:
  nsExec::ExecToStack '"$INSTDIR\runtime\node.exe" "$INSTDIR\server\runtime.mjs" --migrate-data'
  Pop $0
  Pop $1
  DetailPrint "$1"
  StrCmp $0 "0" moved
  StrCmp $1 "" 0 report_error
  StrCpy $1 "The storage helper could not finish. Check both folders before restarting Forma3D."
  report_error:
  MessageBox MB_OK|MB_ICONEXCLAMATION "Forma3D was installed, but the storage move did not complete.$\r$\n$\r$\n$1" /SD IDOK
  Goto done
  moved:
  MessageBox MB_OK|MB_ICONINFORMATION "Forma3D now uses separate storage in$\r$\n$INSTDIR User Data" /SD IDOK
  done:
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  IfFileExists "$INSTDIR\.forma3d-managed" +2
  Abort
  !include "uninstall.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  IfSilent done
  Delete "$DESKTOP\Forma3D.lnk"
  Delete "$SMPROGRAMS\Forma3D\Forma3D.lnk"
  Delete "$SMPROGRAMS\Forma3D\Forma3D in a browser tab.lnk"
  Delete "$SMPROGRAMS\Forma3D\Quick start.lnk"
  Delete "$SMPROGRAMS\Forma3D\Scout sample.lnk"
  RMDir "$SMPROGRAMS\Forma3D"
  DeleteRegKey HKCU "${APPKEY}"
  ; Leave the file type alone if another program has taken it since.
  ReadRegStr $0 HKCU "Software\Classes\.forma3d" ""
  StrCmp $0 "Forma3D.Project" 0 +2
  DeleteRegKey HKCU "Software\Classes\.forma3d"
  DeleteRegKey HKCU "Software\Classes\Forma3D.Project"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  done:
  ; Retain the marker for a future reinstall if project data remains.
SectionEnd
