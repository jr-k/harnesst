; The Next.js server writes caches inside the install folder at run time
; (.next-desktop\cache for optimized images, .next-desktop\server\route-cache).
; Their paths can pass 260 characters, which NSIS cannot rename or delete: the
; uninstaller then fails to move the folder aside and every update aborts,
; showing "Harnesst cannot be closed". cmd's `rd` with a \\?\ path has no
; such limit.

!macro harnesstRemoveWebCaches DIR
  ${if} "${DIR}" != ""
    nsExec::Exec `"$SYSDIR\cmd.exe" /C rd /s /q "\\?\${DIR}\resources\runtime\web\.next-desktop\cache"`
    Pop $0
    nsExec::Exec `"$SYSDIR\cmd.exe" /C rd /s /q "\\?\${DIR}\resources\runtime\web\.next-desktop\server\route-cache"`
    Pop $0
  ${endIf}
!macroend

; Runs before the installed version's uninstaller, which may be an older one
; without the cleanup below.
!macro customInit
  Push $0
  Push $1
  ReadRegStr $1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  !insertmacro harnesstRemoveWebCaches $1
  ${if} $1 != $INSTDIR
    !insertmacro harnesstRemoveWebCaches $INSTDIR
  ${endIf}
  Pop $1
  Pop $0
!macroend

; Runs before the uninstaller moves or deletes the install folder.
!macro customUnInstall
  Push $0
  !insertmacro harnesstRemoveWebCaches $INSTDIR
  Pop $0
!macroend
