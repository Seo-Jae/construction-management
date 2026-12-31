; The Electron window must exit before NSIS replaces its files. Keep the
; same 416 x 234 artwork visible during silent updates, after Windows UAC.
; NSIS blocks timer messages while unpacking. Advance the bar only on real
; milestones: installer initialized, files extracted, installation completed.
!ifndef BUILD_UNINSTALLER
!include "${PROJECT_DIR}\notification-page.nsh"
Var patchImage
Var patchLogo
Var patchMeter
!endif

!macro patchStep step
  ${If} $patchMeter != ""
  ${AndIf} $patchMeter != 0
    SendMessage $patchMeter 0x0402 ${step} 0
    System::Call 'user32::UpdateWindow(p $patchMeter)'
  ${EndIf}
!macroend

!macro showPatch
  InitPluginsDir
  File "/oname=$PLUGINSDIR\patch.bmp" "${PROJECT_DIR}\assets\patch.bmp"
  Push $0
  Push $1
  Push $2
  Push $3
  Banner::show /NOUNLOAD "욱림건설 ERP 업데이트 설치 중"
  Banner::getWindow /NOUNLOAD
  Pop $0
  System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\patch.bmp", i 0, i 416, i 234, i 16) p.r1'
  ${If} $0 != 0
  ${AndIf} $1 != 0
    ; The bundled MUI may repaint its own "Please wait" label and setup
    ; icon over the bitmap. Hide every stock child before adding ours.
    System::Call 'user32::GetWindow(p r0, i 5) p.r2'
    ${DoWhile} $2 != 0
      System::Call 'user32::ShowWindow(p r2, i 0)'
      System::Call 'user32::GetWindow(p r2, i 2) p.r2'
    ${Loop}
    System::Call 'user32::GetSystemMetrics(i 0) i.r2'
    System::Call 'user32::GetSystemMetrics(i 1) i.r3'
    IntOp $2 $2 - 416
    IntOp $2 $2 / 2
    IntOp $3 $3 - 234
    IntOp $3 $3 / 2
    System::Call 'user32::SetWindowLongW(p r0, i -16, i 0x92000000)'
    System::Call 'user32::SetWindowLongW(p r0, i -20, i 0x80)'
    System::Call 'user32::SetWindowPos(p r0, p 0, i r2, i r3, i 416, i 234, i 0x30)'
    ; Use a bottom-up 24-bit BMP. LoadImageW can invert a top-down 32-bit
    ; DIB when converting it to a device-dependent bitmap for SS_BITMAP.
    System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5400000E, i 0, i 0, i 416, i 234, p r0, p 0, p 0, p 0) p.r2'
    SendMessage $2 0x0172 0 $1
    System::Call 'user32::SetWindowPos(p r2, p 0, i 0, i 0, i 416, i 234, i 0)'
    System::Call 'user32::CreateWindowExW(i 0, w "msctls_progress32", w "", i 0x50000001, i 109, i 150, i 198, i 3, p r0, p 0, p 0, p 0) p.r3'
    System::Call 'user32::SetWindowPos(p r3, p 0, i 109, i 150, i 198, i 3, i 0)'
    System::Call 'uxtheme::SetWindowTheme(p r3, w "", w "")'
    SendMessage $3 0x2001 0 0xEEE4DA
    SendMessage $3 0x0409 0 0x9A621B
    SendMessage $3 0x0406 0 3
    System::Call 'user32::UpdateWindow(p r2)'
    StrCpy $patchImage $1
    StrCpy $patchLogo $2
    StrCpy $patchMeter $3
    !insertmacro patchStep 1
  ${EndIf}
  Pop $3
  Pop $2
  Pop $1
  Pop $0
  ClearErrors
!macroend

!macro hidePatch
  ; Release child controls on their creating thread before closing Banner.
  ${If} $patchImage != ""
    System::Call 'user32::DestroyWindow(p $patchMeter)'
    System::Call 'user32::DestroyWindow(p $patchLogo)'
    System::Call 'gdi32::DeleteObject(p $patchImage)'
  ${EndIf}
  Banner::destroy
  ClearErrors
!macroend

!macro customInit
  !insertmacro detectNotificationInstall
  ${If} ${Silent}
  ${AndIf} ${isUpdated}
    !insertmacro showPatch
  ${EndIf}
!macroend

; Preserve electron-builder's own hook if it packages loose x64 resources.
!ifmacrondef customFiles_x64
!macro customFiles_x64
  !insertmacro patchStep 2
!macroend
!endif

!macro customInstall
  !insertmacro saveNotificationInstall
  ${If} ${Silent}
  ${AndIf} ${isUpdated}
    !insertmacro patchStep 3
    !insertmacro hidePatch
  ${EndIf}
!macroend
