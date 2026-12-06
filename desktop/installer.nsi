!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"

Name "ReelBeacon"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\ReelBeacon"
ShowInstDetails show
ShowUninstDetails show

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\ReelBeacon.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro addLangs

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "ReelBeacon requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  SetShellVarContext current
FunctionEnd

Section "ReelBeacon"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  SetCompress off
  File /oname=ReelBeacon.7z "${APP_64}"
  SetOutPath "$INSTDIR"
  ClearErrors
  Nsis7z::Extract "$PLUGINSDIR\ReelBeacon.7z"
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "ReelBeacon could not be installed. Close any running copy and try again." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon" "DisplayName" "ReelBeacon"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon" "DisplayIcon" '"$INSTDIR\ReelBeacon.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon" "NoRepair" 1
  CreateShortcut "$SMPROGRAMS\ReelBeacon.lnk" "$INSTDIR\ReelBeacon.exe"
  CreateShortcut "$DESKTOP\ReelBeacon.lnk" "$INSTDIR\ReelBeacon.exe"
SectionEnd

Function un.onInit
  SetRegView 64
  SetShellVarContext current
FunctionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\ReelBeacon.lnk"
  Delete "$DESKTOP\ReelBeacon.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelBeacon"
  RMDir /r "$INSTDIR"
SectionEnd
