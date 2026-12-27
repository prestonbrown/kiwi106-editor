# Run in JUCE's source folder. JUCE loads GTK and WebKitGTK by names that only their development packages install;
# this gives it the names every system with the libraries has.
set(FILE modules/juce_gui_extra/native/juce_WebBrowserComponent_linux.cpp)
file(READ ${FILE} CODE)
foreach(LIBRARY gtk-3.so.0 glib-2.0.so.0 webkit2gtk-4.1.so.0 javascriptcoregtk-4.1.so.0 soup-3.0.so.0
                webkit2gtk-4.0.so.37 javascriptcoregtk-4.0.so.18 soup-2.4.so.1)
  string(REGEX REPLACE "\\.[0-9]+$" "" PLAIN ${LIBRARY})
  string(REPLACE "\"lib${PLAIN}\"" "\"lib${LIBRARY}\"" CODE "${CODE}")
  string(FIND "${CODE}" "\"lib${LIBRARY}\"" FOUND)
  if(FOUND EQUAL -1)
    message(FATAL_ERROR "JUCE no longer loads lib${PLAIN} in ${FILE}")
  endif()
endforeach()
file(WRITE ${FILE} "${CODE}")
