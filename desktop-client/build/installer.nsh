; ZBOM installer additions:
; 1. Force-close any running ZBOM before install/uninstall file work.
; 2. A real "Create Desktop Shortcut" choice (below).
;
; 1. Force-close: the template's default checkAppRunning asks the app
; to close, then taskkills only processes owned by the current user,
; and if one still survives (hung window, a second copy left running
; after its shortcut was deleted, Electron helper processes) it shows
; "ZBOM cannot be closed. Please close it manually and click Retry"
; and the old-version uninstall then hard-fails the whole install
; ("Failed to uninstall old application files...: 2"). Defining
; customCheckAppRunning replaces that check in BOTH the installer
; (install section, before uninstallOldVersion) and the uninstaller
; (un.checkAppRunning): force-terminate every ZBOM.exe process tree,
; wait, repeat once for helpers that respawn, then always proceed —
; never block the user with a Retry dialog. The installer itself is
; ZBOM-Setup-<version>.exe and the uninstaller is
; "Uninstall ZBOM.exe", so taskkill /IM ZBOM.exe can never kill the
; running installer/uninstaller. Failure is ignored on purpose: if
; nothing is running, taskkill simply exits non-zero.
;
; Round 2 (1.0.83): 1.0.82 still showed the dialog on a real upgrade.
; Two template facts explain it (verified in app-builder-lib 26.0.12
; templates): (a) installSection.nsh runs CHECK_APP_RUNNING only
; ${ifNot} ${UAC_IsInnerInstance} — in the assisted installer the
; elevated inner instance is the one that runs the install section,
; so the check (and our kill) is skipped exactly when installing
; for all users / elevated; (b) uninstallOldVersion itself shows
; the same "cannot be closed" Retry dialog after the OLD version's
; uninstaller returns non-zero 5 times — the old uninstaller still
; has the old check logic and fails while ZBOM.exe is alive (e.g.
; running elevated or under another Windows user, where a
; non-elevated taskkill is denied). Fix: also force-close in
; customInit, which .onInit inserts unconditionally in EVERY
; installer instance (outer and elevated inner) before any page,
; section or old-uninstaller invocation — by the time the old
; uninstaller runs, no ZBOM process exists and its check passes
; silently. customCheckAppRunning stays as the second line.
!macro zbomForceCloseApp
  DetailPrint "Closing running ZBOM..."
  nsExec::ExecToLog '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}" /T'
  Pop $0
  ${If} $0 == 0
    ; Something was actually killed: give Electron helpers a moment
    ; to die / respawn, then kill again so no file stays locked.
    ; (taskkill exits 128 when nothing matched — then skip the
    ; waits so a fresh install does not stall in .onInit.)
    Sleep 800
    nsExec::ExecToLog '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}" /T'
    Pop $0
    Sleep 800
  ${EndIf}
  ClearErrors
!macroend

!macro customCheckAppRunning
  !insertmacro zbomForceCloseApp
!macroend

; Uninstaller earliest hook (un.onInit, after initMultiUser, before
; the uninstall section): same force-close, so a manual uninstall
; never trips over a running ZBOM either. Never inserted in the
; installer build.
!macro customUnInit
  !insertmacro zbomForceCloseApp
!macroend

; The old-version uninstall must never hard-fail the install. If the
; old uninstaller returns an error (locked files from a process that
; has just been force-closed, a half-deleted previous install), kill
; ZBOM once more and carry on: the install section writes the new
; files over the old ones and rewrites the registry entries, so the
; result is a working install either way. Defining these macros
; replaces the template's "Failed to uninstall old application
; files" message + Quit in handleUninstallResult.
!macro zbomIgnoreOldUninstallFailure
  ${If} $R0 != 0
    DetailPrint "Old ZBOM could not be removed cleanly (code $R0); continuing and overwriting its files."
    !insertmacro zbomForceCloseApp
  ${EndIf}
  ClearErrors
!macroend

!macro customUnInstallCheck
  !insertmacro zbomIgnoreOldUninstallFailure
!macroend

!macro customUnInstallCheckCurrentUser
  !insertmacro zbomIgnoreOldUninstallFailure
!macroend

; 2. Desktop Shortcut choice: electron-builder's NSIS template has no shortcut checkbox — when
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
  ; Earliest runtime hook: .onInit inserts customInit in every
  ; installer instance (outer + elevated inner), before pages, the
  ; install section and uninstallOldVersion. Force-close ZBOM here
  ; so the OLD uninstaller's own running-check finds nothing alive
  ; (see round-2 note at the top of this file). customInit is never
  ; inserted in the BUILD_UNINSTALLER build, so referencing the
  ; installer-only shortcut variable below is safe.
  !insertmacro zbomForceCloseApp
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
