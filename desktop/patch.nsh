; The Electron window must exit before NSIS replaces its files. Keep the
; same 416 x 234 artwork visible during silent updates, after Windows UAC.
; The installer does not report a reliable byte total, so use a marquee.
!ifndef BUILD_UNINSTALLER
Var patchImage
Var patchLogo
Var patchMeter
!endif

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
    System::Call 'user32::GetSystemMetrics(i 0) i.r2'
    System::Call 'user32::GetSystemMetrics(i 1) i.r3'
    IntOp $2 $2 - 416
    IntOp $2 $2 / 2
    IntOp $3 $3 - 234
    IntOp $3 $3 / 2
    System::Call 'user32::SetWindowLongW(p r0, i -16, i 0x90000000)'
    System::Call 'user32::SetWindowPos(p r0, p 0, i r2, i r3, i 416, i 234, i 0x30)'
    System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5000000E, i 0, i 0, i 416, i 234, p r0, p 0, p 0, p 0) p.r2'
    SendMessage $2 0x0172 0 $1
    System::Call 'user32::SetWindowPos(p r2, p 0, i 0, i 0, i 416, i 234, i 0)'
    System::Call 'user32::CreateWindowExW(i 0, w "msctls_progress32", w "", i 0x50000008, i 109, i 150, i 198, i 3, p r0, p 0, p 0, p 0) p.r3'
    System::Call 'user32::SetWindowPos(p r3, p 0, i 109, i 150, i 198, i 3, i 0)'
    SendMessage $3 0x040A 1 40
    StrCpy $patchImage $1
    StrCpy $patchLogo $2
    StrCpy $patchMeter $3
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
  ${If} ${Silent}
  ${AndIf} ${isUpdated}
    !insertmacro showPatch
  ${EndIf}
!macroend

!macro customInstall
  ${If} ${Silent}
  ${AndIf} ${isUpdated}
    !insertmacro hidePatch
  ${EndIf}
!macroend
