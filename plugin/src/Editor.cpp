#include "Editor.h"
#include "Files.h"
#include <WebFiles.h>

namespace
{
juce::var portNames (const juce::Array<juce::MidiDeviceInfo>& devices)
{
    juce::Array<juce::var> names;
    for (const auto& d : devices) names.add (d.name);
    return names;
}

juce::var toBytes (const juce::uint8* data, size_t size)
{
    juce::Array<juce::var> bytes;
    for (size_t i = 0; i < size; ++i) bytes.add (data[i]);
    return bytes;
}

juce::var toBytes (const juce::MidiMessage& m) { return toBytes (m.getRawData(), (size_t) m.getRawDataSize()); }
juce::var toBytes (const juce::MemoryBlock& b) { return toBytes (static_cast<const juce::uint8*> (b.getData()), b.getSize()); }

juce::MemoryBlock fromBytes (const juce::var& bytes)
{
    juce::MemoryBlock block;
    if (const auto* a = bytes.getArray())
        for (const auto& b : *a)
        {
            const auto byte = (juce::uint8) (int) b;
            block.append (&byte, 1);
        }
    return block;
}

const char* mimeType (const juce::String& path)
{
    if (path.endsWith (".html")) return "text/html";
    if (path.endsWith (".js")) return "text/javascript";
    if (path.endsWith (".css")) return "text/css";
    if (path.endsWith (".svg")) return "image/svg+xml";
    if (path.endsWith (".webp")) return "image/webp";
    if (path.endsWith (".png")) return "image/png";
    if (path.endsWith (".woff2")) return "font/woff2";
    return "application/octet-stream";
}
} // namespace

std::optional<juce::WebBrowserComponent::Resource> Editor::page (const juce::String& path)
{
    static juce::MemoryInputStream data (WebFiles::web_zip, WebFiles::web_zipSize, false);
    static juce::ZipFile zip (data);
    const auto name = path == "/" ? juce::String ("index.html") : path.fromFirstOccurrenceOf ("/", false, false).upToFirstOccurrenceOf ("?", false, false);
    const int index = zip.getIndexOfFileName (name);
    if (index < 0) return std::nullopt;
    std::unique_ptr<juce::InputStream> in (zip.createStreamForEntry (index));
    juce::MemoryBlock block;
    in->readIntoMemoryBlock (block);
    const auto* bytes = static_cast<const std::byte*> (block.getData());
    return juce::WebBrowserComponent::Resource { { bytes, bytes + block.getSize() }, mimeType (name) };
}

juce::WebBrowserComponent::Options Editor::options (Editor& e)
{
    using Web = juce::WebBrowserComponent;
    return Web::Options {}
        .withBackend (Web::Options::Backend::webview2)
        .withWinWebView2Options (Web::Options::WinWebView2 {}.withUserDataFolder (juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("Kiwi-106 plugin")))
        .withNativeIntegrationEnabled()
        .withResourceProvider ([] (const auto& path) { return page (path); })
        .withNativeFunction ("kiwiPorts", [&e] (const auto&, auto done) { done (e.ports()); })
        .withNativeFunction ("kiwiOpen", [&e] (const auto& args, auto done)
        {
            done (args.size() == 2 && e.processor.tryPorts (args[0].toString(), args[1].toString()));
        })
        .withNativeFunction ("kiwiHeldSound", [&e] (const auto&, auto done)
        {
            const auto sound = e.processor.engine.sound();
            done (sound.isEmpty() ? juce::var() : toBytes (sound));
        })
        .withNativeFunction ("kiwiSave", [&e] (const auto& args, auto done)
        {
            if (args.size() == 2) e.save (args[0].toString(), fromBytes (args[1]), done);
        })
        .withEventListener ("kiwiListening", [&e] (const auto&) { e.pageListens = true; })
        .withEventListener ("kiwiStopTrying", [&e] (const auto&) { e.processor.stopTrying(); })
        .withEventListener ("kiwiSend", [&e] (const juce::var& bytes)
        {
            const auto raw = fromBytes (bytes);
            if (! raw.isEmpty()) e.processor.engine.sendFromWindow (juce::MidiMessage (raw.getData(), (int) raw.getSize()));
        })
        .withEventListener ("kiwiMoved", [&e] (const juce::var& moved)
        {
            e.processor.movedInWindow (moved["id"].toString(), (int) moved["value"]);
        })
        .withEventListener ("kiwiSound", [&e] (const juce::var& sound)
        {
            e.processor.soundInWindow (fromBytes (sound["bytes"]), (bool) sound["read"]);
        });
}

Editor::Editor (Processor& p) : juce::AudioProcessorEditor (p), processor (p), feed (p), web (options (*this))
{
    addAndMakeVisible (web);
    setResizable (true, true);
    setResizeLimits (720, 480, 3200, 2000);
    setSize (1280, 860);
    web.goToURL (juce::WebBrowserComponent::getResourceProviderRoot());
    startTimerHz (60);
}

Editor::~Editor()
{
    stopTimer();
    processor.stopTrying();
    processor.engine.windowClosed();
}

juce::AudioProcessorEditor* Processor::createEditor() { return new Editor (*this); }

void Editor::resized() { web.setBounds (getLocalBounds()); }

void Editor::Page::newWindowAttemptingToLoad (const juce::String& url)
{
    if (url.startsWithIgnoreCase ("https://")) juce::URL (url).launchInDefaultBrowser();
}

juce::var Editor::ports() const
{
    const auto& engine = processor.engine;
    auto* o = new juce::DynamicObject();
    o->setProperty ("inputs", portNames (juce::MidiInput::getAvailableDevices()));
    o->setProperty ("outputs", portNames (juce::MidiOutput::getAvailableDevices()));
    o->setProperty ("input", engine.isSettled() ? engine.inputName() : juce::String());
    o->setProperty ("output", engine.isSettled() ? engine.outputName() : juce::String());
    o->setProperty ("shared", engine.sharesSynth());
    return o;
}

/** Answers the page with the path once the file is on disk, with what went wrong, or with nothing when canceled. */
void Editor::save (const juce::String& name, const juce::MemoryBlock& bytes, juce::WebBrowserComponent::NativeFunctionCompletion done)
{
    const auto answer = [done] (const char* what, const juce::String& text)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty (what, text);
        done (juce::var (o));
    };
    if (chooser) return answer ("error", "Another file is being saved");
    const auto legalName = juce::File::createLegalFileName (name);
    chooser = std::make_unique<juce::FileChooser> ("Save", juce::File::getSpecialLocation (juce::File::userDocumentsDirectory).getChildFile (legalName), "*" + legalName.fromLastOccurrenceOf (".", true, false));
    const auto saving = juce::FileBrowserComponent::saveMode | juce::FileBrowserComponent::canSelectFiles | juce::FileBrowserComponent::warnAboutOverwriting;
    chooser->launchAsync (saving, [this, answer, bytes, legalName] (const juce::FileChooser& c)
    {
        const auto chosen = c.getResult();
        if (chosen == juce::File()) answer ("canceled", {});
        else
        {
            const auto file = withKindOf (chosen, legalName);
            const auto error = writeWhole (file, bytes);
            if (error.isEmpty()) answer ("path", file.getFullPathName());
            else answer ("error", error);
        }
        // Not here: this is still the chooser's own call.
        juce::MessageManager::callAsync ([safe = juce::Component::SafePointer<Editor> (this)] { if (safe) safe->chooser.reset(); });
    });
}

void Editor::timerCallback()
{
    // JUCE drops events for a hidden view, and a page that is loading has nobody to hear them.
    if (! pageListens || ! web.isVisible()) return;
    // Automation is drawn at half the rate: every change repaints the page.
    skipSettings = ! skipSettings;
    const auto news = feed.take (! skipSettings);
    for (const auto& m : news.replies) web.emitEventIfBrowserIsVisible ("kiwiReceive", toBytes (m));
    if (! news.sound.isEmpty()) web.emitEventIfBrowserIsVisible ("kiwiState", toBytes (news.sound));
    if (! news.notes.empty())
    {
        juce::Array<juce::var> all;
        for (const auto& m : news.notes) all.add (toBytes (m));
        web.emitEventIfBrowserIsVisible ("kiwiPlayed", all);
    }
    if (news.settings.empty()) return;
    auto* o = new juce::DynamicObject();
    for (const auto& [i, v] : news.settings) o->setProperty (patchParams()[(size_t) i].id, v);
    web.emitEventIfBrowserIsVisible ("kiwiSettings", juce::var (o));
}
