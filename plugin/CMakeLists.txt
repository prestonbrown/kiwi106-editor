# The Kiwi-106 editor as a plugin. See plugin/README.md.
cmake_minimum_required(VERSION 3.22)
file(READ ${CMAKE_CURRENT_SOURCE_DIR}/../package.json PACKAGE)
string(JSON FULL_VERSION GET ${PACKAGE} version)
string(REGEX MATCH "^[0-9]+\\.[0-9]+\\.[0-9]+" VERSION ${FULL_VERSION})
# These two count only when set before project().
set(CMAKE_OSX_DEPLOYMENT_TARGET 11.0 CACHE STRING "")
# Hosts such as Live 10 are Intel programs, also on an Apple silicon Mac.
set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "")
project(Kiwi106Plugin VERSION ${VERSION} LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# So that the plugin needs no Visual C++ runtime on the PC it is copied to.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

include(FetchContent)
FetchContent_Declare(JUCE GIT_REPOSITORY https://github.com/juce-framework/JUCE GIT_TAG 91ad83ae34a81e0833b1a2b0866f54846370ae53 # 8.0.15
  PATCH_COMMAND ${CMAKE_COMMAND} -P ${CMAKE_CURRENT_SOURCE_DIR}/juce-linux.cmake)
FetchContent_MakeAvailable(JUCE)

set(FORMATS VST3)
if(APPLE)
  list(APPEND FORMATS AU)
endif()

set(WEB ${CMAKE_CURRENT_SOURCE_DIR}/../dist)
if(NOT EXISTS ${WEB}/index.html)
  message(FATAL_ERROR "Run npm run build first: the plugin holds the built editor.")
endif()
file(GLOB_RECURSE WEB_FILES CONFIGURE_DEPENDS ${WEB}/*)
set(ZIP ${CMAKE_CURRENT_BINARY_DIR}/web.zip)
add_custom_command(OUTPUT ${ZIP} COMMAND ${CMAKE_COMMAND} -E tar cf ${ZIP} --format=zip . WORKING_DIRECTORY ${WEB} DEPENDS ${WEB_FILES})
juce_add_binary_data(WebFiles HEADER_NAME WebFiles.h NAMESPACE WebFiles SOURCES ${ZIP})

juce_add_plugin(Kiwi106
  PRODUCT_NAME "Kiwi-106 Editor"
  COMPANY_NAME "Kuiperbelt"
  BUNDLE_ID dev.kuiperbelt.kiwi106editor.plugin
  PLUGIN_MANUFACTURER_CODE Kuip
  PLUGIN_CODE Kw06
  FORMATS ${FORMATS}
  IS_SYNTH TRUE
  NEEDS_MIDI_INPUT TRUE
  VST3_CATEGORIES Instrument External
  NEEDS_WEB_BROWSER TRUE
  NEEDS_WEBVIEW2 TRUE
  COPY_PLUGIN_AFTER_BUILD FALSE)
target_sources(Kiwi106 PRIVATE src/Track.cpp src/Engine.cpp src/Processor.cpp src/WindowFeed.cpp src/Files.cpp src/Editor.cpp)
target_compile_definitions(Kiwi106 PUBLIC JUCE_WEB_BROWSER=1 JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1 JUCE_USE_CURL=0 JUCE_VST3_CAN_REPLACE_VST2=0 JUCE_DISPLAY_SPLASH_SCREEN=0)
target_link_libraries(Kiwi106
  PRIVATE WebFiles juce::juce_audio_utils juce::juce_gui_extra
  PUBLIC juce::juce_recommended_config_flags juce::juce_recommended_warning_flags)

if(KIWI106_TRIAL_HOST)
  juce_add_console_app(TrialHost)
  target_sources(TrialHost PRIVATE test/TrialHost.cpp)
  target_compile_definitions(TrialHost PRIVATE JUCE_PLUGINHOST_VST3=1 JUCE_MODAL_LOOPS_PERMITTED=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0)
  target_link_libraries(TrialHost PRIVATE juce::juce_audio_processors juce::juce_audio_devices juce::juce_recommended_config_flags)
endif()

# The plugin without its window, against a made-up synth. Only Linux lets a test make its own ports and settings folder.
if(KIWI106_TRIAL_HOST AND CMAKE_SYSTEM_NAME STREQUAL "Linux")
  juce_add_console_app(PluginTest)
  target_sources(PluginTest PRIVATE test/PluginTest.cpp src/Track.cpp src/Engine.cpp src/Processor.cpp src/WindowFeed.cpp src/Files.cpp)
  target_include_directories(PluginTest PRIVATE src)
  target_compile_definitions(PluginTest PRIVATE JucePlugin_Name="PluginTest" JUCE_MODAL_LOOPS_PERMITTED=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0)
  target_link_options(PluginTest PRIVATE -Wl,--wrap=malloc)
  target_link_libraries(PluginTest PRIVATE juce::juce_audio_processors juce::juce_audio_devices juce::juce_data_structures juce::juce_recommended_config_flags)
  # address or thread
  if(KIWI106_SANITIZE)
    target_compile_options(PluginTest PRIVATE -fsanitize=${KIWI106_SANITIZE} -g)
    target_link_options(PluginTest PRIVATE -fsanitize=${KIWI106_SANITIZE})
  endif()
endif()
