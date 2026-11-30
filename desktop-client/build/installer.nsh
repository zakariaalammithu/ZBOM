; ZBOM installer additions: a real "Create Desktop Shortcut" choice.
; electron-builder's NSIS template has no shortcut checkbox — when
; createDesktopShortcut is true it always creates the Desktop shortcut.
; This file adds the choice as a page shown after the installation-
; directory page and before the install starts (the template's
; customPageAfterChangeDir hook), checked by default. The choice is
; enforced in customInstall, which runs after the template creates the
; shortcut, and saved in the registry so a later update or reinstall
; offers the same choice again. The uninstaller already removes the
; Desktop shortcut (template behaviour, unchanged).

!include "nsDialogs.nsh"
!include "WinMessages.nsh"

; The installer and the uninstaller share this include file, but only
; the installer shows the shortcut page or enforces the choice — so the
; variables must only exist in the installer build. Declaring them for
; the uninstaller too makes makensis fail with warning 6001 (variable
; never used), which electron-builder treats as an error.
!ifndef BUILD_UNINSTALLER
Var /GLOBAL zbomCreateDesktopShortcut
Var /GLOBAL zbomDesktopShortcutCheckbox
!endif

!macro customInit
  ; Silent installs skip every page, so the checkbox never runs: the
  ; shortcut stays on by default, exactly as before.
  StrCpy $zbomCreateDesktopShortcut "1"
!macroend

!macro customPageAfterChangeDir
  Page custom zbomDesktopShortcutPageCreate zbomDesktopShortcutPageLeave
  Function zbomDesktopShortcutPageCreate
    !insertmacro MUI_HEADER_TEXT "Desktop Shortcut" "Choose whether ZBOM adds a shortcut to your Desktop."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 0 100% 14u "Create a Desktop shortcut for ZBOM"
    Pop $zbomDesktopShortcutCheckbox
    ; Offer the previous choice again on update / reinstall.
    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" CreateDesktopShortcut
    ${If} $0 == "0"
      ${NSD_SetState} $zbomDesktopShortcutCheckbox ${BST_UNCHECKED}
    ${Else}
      ${NSD_SetState} $zbomDesktopShortcutCheckbox ${BST_CHECKED}
    ${EndIf}
    ${NSD_CreateLabel} 0 20u 100% 28u "Double-click the Desktop icon to open ZBOM. You can change this later by reinstalling."
    Pop $0
    nsDialogs::Show
  FunctionEnd
  Function zbomDesktopShortcutPageLeave
    ${NSD_GetState} $zbomDesktopShortcutCheckbox $zbomCreateDesktopShortcut
  FunctionEnd
!macroend

!macro customInstall
  ; The template already created the shortcut above (addDesktopLink).
  ; Enforce the user's choice here, so it also holds on update, where
  ; the template only renames an existing shortcut instead of creating
  ; one.
  ${If} $zbomCreateDesktopShortcut == "1"
    ${IfNot} ${FileExists} "$newDesktopLink"
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${EndIf}
  ${Else}
    Delete "$newDesktopLink"
    WinShell::UninstShortcut "$newDesktopLink"
    ClearErrors
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  ${EndIf}
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" CreateDesktopShortcut $zbomCreateDesktopShortcut
!macroend
