; Puts Brewhouse in Windows' "Open with" list for .md and .txt. It does not make itself the default.
!macro customInstall
  WriteRegStr SHCTX "Software\Classes\Brewhouse.TextFile" "" "Text file"
  WriteRegStr SHCTX "Software\Classes\Brewhouse.TextFile\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHCTX "Software\Classes\Brewhouse.TextFile\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHCTX "Software\Classes\.md\OpenWithProgids" "Brewhouse.TextFile" ""
  WriteRegStr SHCTX "Software\Classes\.txt\OpenWithProgids" "Brewhouse.TextFile" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue SHCTX "Software\Classes\.md\OpenWithProgids" "Brewhouse.TextFile"
    DeleteRegValue SHCTX "Software\Classes\.txt\OpenWithProgids" "Brewhouse.TextFile"
    DeleteRegKey SHCTX "Software\Classes\Brewhouse.TextFile"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${endIf}
!macroend
