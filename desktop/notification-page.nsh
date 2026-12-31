; Interactive clean installs only. Do not write user preferences as the
; elevated installer account. The desktop app imports this once at login.
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
Var notifyNew
Var notifyOptions
Var notifyMaster
Var notifySound
Var notifyBanner
Var notifyPreview
Var notifyStartup
Var notifyTray

!macro detectNotificationInstall
  StrCpy $notifyNew 0
  ${IfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
    Push $0
    Push $1
    ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ReadRegStr $1 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ${If} $0 == ""
    ${AndIf} $1 == ""
      StrCpy $notifyNew 1
      StrCpy $notifyOptions "111111"
    ${EndIf}
    Pop $1
    Pop $0
  ${EndIf}
  ClearErrors
!macroend

!macro saveNotificationInstall
  ${If} $notifyNew == 1
  ${AndIfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
    Push $0
    ClearErrors
    FileOpen $0 "$INSTDIR\resources\notification-defaults.txt" w
    ${IfNot} ${Errors}
      FileWrite $0 "WL1:$notifyOptions"
      FileClose $0
    ${EndIf}
    ${If} ${Errors}
      MessageBox MB_ICONEXCLAMATION|MB_OK "알림 설정을 저장하지 못했습니다. 실행 후 더보기 → 메신저 알림 설정에서 확인해 주세요."
    ${EndIf}
    Pop $0
    ClearErrors
  ${EndIf}
!macroend

!macro notifyCheck control index left top width label
  ${NSD_CreateCheckbox} ${left} ${top} ${width} 14u "${label}"
  Pop ${control}
  StrCpy $0 $notifyOptions 1 ${index}
  ${NSD_SetState} ${control} $0
  ${NSD_OnClick} ${control} NotifyChanged
!macroend

!macro customPageAfterChangeDir
  Page custom NotifyPage
  Function NotifyChanged
    Pop $0
    ${NSD_GetState} $notifyMaster $0
    ${NSD_GetState} $notifySound $1
    ${NSD_GetState} $notifyBanner $2
    ${NSD_GetState} $notifyPreview $3
    ${NSD_GetState} $notifyStartup $4
    ${NSD_GetState} $notifyTray $5
    StrCpy $notifyOptions "$0$1$2$3$4$5"
    EnableWindow $notifySound $0
    EnableWindow $notifyBanner $0
    IntOp $0 $0 & $2
    EnableWindow $notifyPreview $0
  FunctionEnd

  Function NotifySettings
    Pop $0
    ExecShell "open" "ms-settings:notifications"
  FunctionEnd

  Function NotifySample
    Pop $0
    ${NSD_GetState} $notifyMaster $0
    ${NSD_GetState} $notifySound $1
    ${NSD_GetState} $notifyBanner $2
    ${NSD_GetState} $notifyPreview $3
    ${If} $0 == 0
      MessageBox MB_OK "새 메시지 알림이 꺼져 있습니다."
      Return
    ${EndIf}
    ${If} $1 == 1
      System::Call 'user32::MessageBeep(i 0x40)'
    ${EndIf}
    ${If} $2 == 0
      MessageBox MB_OK "Windows 알림 배너가 꺼져 있습니다."
    ${ElseIf} $3 == 0
      MessageBox MB_OK "욱림건설 메신저$\r$\n새 메시지가 도착했습니다."
    ${Else}
      MessageBox MB_OK "욱림건설 메신저 · 알림 예시$\r$\n현장 회의 자료를 공유했습니다."
    ${EndIf}
  FunctionEnd

  Function NotifyPage
    ${If} $notifyNew != 1
      Abort
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      StrCpy $notifyNew 0
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "메신저 알림 설정" "설치 후에도 상단 더보기에서 변경할 수 있습니다."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      StrCpy $notifyNew 0
      Abort
    ${EndIf}
    ${NSD_CreateGroupBox} 0 0 100% 48u "메신저"
    Pop $0
    !insertmacro notifyCheck $notifyMaster 0 9u 12u 132u "새 메시지 알림 받기"
    !insertmacro notifyCheck $notifySound 1 148u 12u 140u "메시지 수신 알림음"
    !insertmacro notifyCheck $notifyBanner 2 9u 29u 132u "Windows 알림 배너 표시"
    !insertmacro notifyCheck $notifyPreview 3 148u 29u 140u "메시지 내용 미리보기"
    ${NSD_CreateGroupBox} 0 51u 100% 32u "프로그램 실행"
    Pop $0
    !insertmacro notifyCheck $notifyStartup 4 9u 63u 132u "Windows 시작 시 자동 실행"
    !insertmacro notifyCheck $notifyTray 5 148u 63u 140u "창을 닫아도 백그라운드 실행"
    ${NSD_CreateLabel} 3u 90u 97% 24u "처음 실행할 때 선택한 방식으로 알림을 한 번 테스트합니다.$\r$\nWindows 알림 및 방해 금지 설정에 따라 표시가 제한될 수 있습니다."
    Pop $0
    ${NSD_CreateButton} 3u 117u 77u 18u "알림 미리보기"
    Pop $0
    ${NSD_OnClick} $0 NotifySample
    ${NSD_CreateButton} 85u 117u 111u 18u "Windows 알림 설정 열기"
    Pop $0
    ${NSD_OnClick} $0 NotifySettings
    Push 0
    Call NotifyChanged
    nsDialogs::Show
  FunctionEnd
!macroend
