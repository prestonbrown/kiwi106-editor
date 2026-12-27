#include "Processor.h"

namespace
{
constexpr int timerMs = 30;
/** A move is over, for the host's automation, after this long without another. */
constexpr juce::uint32 restMs = 250;
constexpr juce::uint32 retryMs = 1000;
/** A search asks each pair of ports for 0.8 s. A window that closes in between leaves the pair open. */
constexpr juce::uint32 longestTryMs = 3000;
constexpr int stateVersion = 1;

juce::AudioParameterIntAttributes describe (const ParamDef& d)
{
    if (d.options.empty()) return {};
    return juce::AudioParameterIntAttributes()
        .withStringFromValueFunction ([&d] (int v, int) { return juce::String::fromUTF8 (d.options[(size_t) juce::jlimit (0, (int) d.options.size() - 1, v)]); })
        .withValueFromStringFunction ([&d] (const juce::String& s)
        {
            for (size_t i = 0; i < d.options.size(); ++i)
                if (s.equalsIgnoreCase (juce::String::fromUTF8 (d.options[i]))) return (int) i;
            return s.getIntValue();
        });
}
} // namespace

Setting::Setting (Processor& p, int i)
    : juce::AudioParameterInt ({ patchParams()[(size_t) i].id, 1 }, patchParams()[(size_t) i].name, 0, patchParams()[(size_t) i].max, patchParams()[(size_t) i].initial, describe (patchParams()[(size_t) i])),
      owner (p), index (i)
{
    for (auto& r : reported) r = none;
}

void Setting::valueChanged (int v)
{
    if (v != ours && ! isEcho (v)) owner.hostChanged (index, v);
}

bool Setting::isEcho (int v) const
{
    return handOpen && std::any_of (reported.begin(), reported.end(), [v] (auto& r) { return r == v; });
}

void Setting::follow (int v)
{
    if (get() == v) return;
    ours = v;
    static_cast<juce::AudioProcessorParameter&> (*this).setValue (convertTo0to1 ((float) v));
    ours = none;
}

void Setting::report (int v)
{
    reported[nextReported++ % reported.size()] = v;
    ours = v;
    setValueNotifyingHost (convertTo0to1 ((float) v));
    ours = none;
}

void Setting::begin()
{
    for (auto& r : reported) r = none;
    handOpen = true;
    beginChangeGesture();
}

void Setting::rest()
{
    handOpen = false;
    endChangeGesture();
}

Processor::Processor()
    : juce::AudioProcessor (BusesProperties().withOutput ("Output", juce::AudioChannelSet::stereo(), true)),
      fromHost (patchParams().size()), movedByHand (patchParams().size()), lastMove (patchParams().size(), 0)
{
    for (int i = 0; i < (int) patchParams().size(); ++i)
    {
        fromHost[(size_t) i] = movedByHand[(size_t) i] = false;
        settings.push_back (new Setting (*this, i));
        addParameter (settings.back());
    }
    engine.onSound = [this] { newSound = true; };

    juce::PropertiesFile::Options o;
    o.applicationName = "Kiwi-106 plugin";
    o.folderName = "Kiwi-106 Editor";
    o.filenameSuffix = ".settings";
    o.osxLibrarySubFolder = "Application Support";
    preferences.setStorageParameters (o);
    startTimer (timerMs);
}

Processor::~Processor()
{
    stopTimer();
    engine.stop();
}

bool Processor::tryPorts (const juce::String& in, const juce::String& out)
{
    if (engine.isSettled() && engine.inputName() == in && engine.outputName() == out) return true;
    tryingSince = juce::Time::getMillisecondCounter();
    return engine.open (in, out, Engine::Pair::tried);
}

void Processor::stopTrying()
{
    engine.closeTried();
    // The next pair of a search follows at once; the plugin's own come back when none does.
    nextTry = juce::Time::getMillisecondCounter() + retryMs;
}

void Processor::connectToUsual()
{
    auto* file = preferences.getUserSettings();
    const auto in = file->getValue ("input"), out = file->getValue ("output");
    if (in.isNotEmpty() && out.isNotEmpty()) engine.open (in, out, Engine::Pair::usual);
}

void Processor::watchPorts (juce::uint32 time)
{
    if (engine.takeFound())
    {
        auto* file = preferences.getUserSettings();
        file->setValue ("input", engine.inputName());
        file->setValue ("output", engine.outputName());
        file->saveIfNeeded();
    }
    if (time < nextTry) return;
    nextTry = time + retryMs;
    if (engine.isOpen() && ! engine.portsPresent()) engine.close();
    if (time - tryingSince > longestTryMs) engine.closeTried();
    if (! engine.isOpen()) connectToUsual();
}

void Processor::hostChanged (int i, int v) noexcept
{
    if (engine.value (i) == v) return;
    engine.setValue (i, v);
    fromHost[(size_t) i] = true;
}

std::vector<std::pair<int, int>> Processor::takeHostChanges()
{
    std::vector<std::pair<int, int>> out;
    for (size_t i = 0; i < fromHost.size(); ++i)
        if (fromHost[i].exchange (false)) out.emplace_back ((int) i, engine.value ((int) i));
    return out;
}

juce::MemoryBlock Processor::takeSoundForWindow()
{
    return soundForWindow.exchange (false) ? engine.sound() : juce::MemoryBlock();
}

void Processor::movedInWindow (const juce::String& id, int value)
{
    const auto& defs = patchParams();
    const auto def = std::find_if (defs.begin(), defs.end(), [&] (auto& d) { return id == d.id; });
    if (def == defs.end()) return;
    const auto i = std::distance (defs.begin(), def);
    engine.moveByHand ((int) i, value);
    movedByHand[(size_t) i] = true;
}

void Processor::soundInWindow (const juce::MemoryBlock& sound, bool readFromSynth)
{
    if (engine.takeFromWindow (sound.getData(), sound.getSize(), readFromSynth)) followSound();
    else soundForWindow = true;
}

void Processor::followEngine()
{
    for (size_t i = 0; i < settings.size(); ++i)
    {
        movedByHand[i] = false;
        settings[i]->follow (engine.value ((int) i));
    }
}

/** The settings of another sound were not moved by hand, and hosts switch a setting's automation off for a move. So
    they change quietly, and the host only learns that the song has something new to save. */
void Processor::followSound()
{
    followEngine();
    updateHostDisplay (ChangeDetails().withNonParameterStateChanged (true));
}

void Processor::timerCallback()
{
    const auto time = juce::Time::getMillisecondCounter();
    watchPorts (time);
    if (newSound.exchange (false)) followSound();
    for (size_t i = 0; i < settings.size(); ++i)
    {
        auto& s = *settings[i];
        const int value = engine.value ((int) i);
        if (movedByHand[i].exchange (false))
        {
            if (! s.inHand()) s.begin();
            lastMove[i] = time;
            s.report (value);
        }
        else if (s.inHand() && time - lastMove[i] > restMs)
        {
            s.rest();
            // A late echo may have set the parameter back.
            s.follow (value);
        }
    }
}

bool Processor::isBusesLayoutSupported (const BusesLayout& l) const
{
    return l.getMainOutputChannelSet() == juce::AudioChannelSet::stereo() || l.getMainOutputChannelSet() == juce::AudioChannelSet::mono();
}

void Processor::processBlock (juce::AudioBuffer<float>& audio, juce::MidiBuffer& midi)
{
    if (isNonRealtime()) return fallSilent (audio, midi);
    silent = false;
    audio.clear();
    const double start = juce::Time::getMillisecondCounterHiRes();
    for (const auto m : midi) engine.play (m.data, m.numBytes, start + m.samplePosition * 1000.0 / getSampleRate());
    midi.clear();
}

void Processor::processBlockBypassed (juce::AudioBuffer<float>& audio, juce::MidiBuffer& midi) { fallSilent (audio, midi); }

void Processor::fallSilent (juce::AudioBuffer<float>& audio, juce::MidiBuffer& midi)
{
    if (! std::exchange (silent, true)) engine.releaseNotes();
    audio.clear();
    midi.clear();
}

void Processor::getStateInformation (juce::MemoryBlock& out)
{
    juce::ValueTree t ("kiwi106");
    t.setProperty ("version", stateVersion, nullptr);
    if (const auto sound = engine.sound(); ! sound.isEmpty()) t.setProperty ("sound", sound.toBase64Encoding(), nullptr);
    juce::MemoryOutputStream s (out, false);
    t.writeToStream (s);
}

void Processor::setStateInformation (const void* data, int size)
{
    const auto t = juce::ValueTree::readFromData (data, (size_t) size);
    juce::MemoryBlock sound;
    if (! t.hasType ("kiwi106") || ! sound.fromBase64Encoding (t["sound"].toString())) return;
    if (! engine.setSound (sound.getData(), sound.getSize())) return;
    followEngine();
    soundForWindow = true;
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new Processor(); }
