// A small music program for testing the plugin against a real Kiwi-106: it plays notes, moves a setting as automation
// does, and saves and opens the "song". See plugin/README.md.
// "wire" is the sweep with this program listening in the synth's place (choose the port "Kiwi wire" as the plugin's
// output). "busy" plays chords while whole sounds are sent, and saves what the synth should then hold; "read"
// saves what it does hold, so the two files must match. "notes" is the sweep's notes with nothing moving.
//   TrialHost <plugin.vst3> wire|sweep|notes|busy|read|recall-save|recall-load|window <file or seconds>
//   "wire" needs a song after the seconds, and "busy" can have one after its file: with no synth to ask, the plugin sends no settings until it has a sound.
//   A third word, "notes", has "window" play chords in place of moving the cutoff.
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <atomic>
#include <iostream>
#include <thread>

using namespace juce;

static double now() { return Time::getMillisecondCounterHiRes(); }

/** Counts the moves the plugin reports. A host switches a setting's automation off when it moves by hand. */
struct Moves : AudioProcessorListener
{
    std::atomic<int> count { 0 };
    void audioProcessorParameterChanged (AudioProcessor*, int, float) override {}
    void audioProcessorChanged (AudioProcessor*, const ChangeDetails&) override {}
    void audioProcessorParameterChangeGestureBegin (AudioProcessor*, int) override { ++count; }
};

struct Song
{
    AudioPluginInstance& plugin;
    static constexpr double rate = 48000;
    static constexpr int block = 256;
    int64 position = 0;

    /** Runs the plugin in real time for `ms`, on a thread of its own as a host does. `each` gets the time since the start. */
    void play (double ms, std::function<void (double, MidiBuffer&)> each)
    {
        std::atomic<bool> done { false };
        std::thread audioThread ([&]
        {
            const double started = now();
            position = 0;
            std::cout << "start " << String (started, 2) << std::endl;
            AudioBuffer<float> audio (jmax (2, plugin.getTotalNumOutputChannels()), block);
            while (position * 1000.0 / rate < ms)
            {
                const double t = position * 1000.0 / rate;
                while (now() - started < t) std::this_thread::sleep_for (std::chrono::microseconds (200));
                MidiBuffer midi;
                if (each) each (t, midi);
                plugin.processBlock (audio, midi);
                position += block;
            }
            done = true;
        });
        while (! done) MessageManager::getInstance()->runDispatchLoopUntil (5);
        audioThread.join();
    }
};

/** Stands in for the synth and notes when each message came. */
struct Wire : MidiInputCallback
{
    void handleIncomingMidiMessage (MidiInput*, const MidiMessage& m) override
    {
        const ScopedLock sl (lock);
        seen.push_back ({ now(), m });
    }
    CriticalSection lock;
    std::vector<std::pair<double, MidiMessage>> seen;
};

static AudioProcessorParameter* find (AudioPluginInstance& p, const String& name)
{
    for (auto* q : p.getParameters())
        if (q->getName (64) == name) return q;
    std::cout << "no setting called " << name << std::endl;
    std::exit (2);
}

int main (int argc, char** argv)
{
    ScopedJuceInitialiser_GUI gui;
    if (argc < 3) return 2;
    Wire wire;
    std::unique_ptr<MidiInput> port;
    if (String (argv[2]) == "wire")
    {
        port = MidiInput::createNewDevice ("Kiwi wire", &wire);
        port->start();
    }
    AudioPluginFormatManager formats;
    formats.addFormat (new VST3PluginFormat());
    OwnedArray<PluginDescription> found;
    VST3PluginFormat().findAllTypesForFile (found, argv[1]);
    if (found.isEmpty()) { std::cout << "not a plugin\n"; return 2; }
    String error;
    auto p = formats.createPluginInstance (*found[0], Song::rate, Song::block, error);
    if (! p) { std::cout << error << "\n"; return 2; }
    p->enableAllBuses();
    p->prepareToPlay (Song::rate, Song::block);
    Song song { *p };
    const String what (argv[2]), arg (argc > 3 ? argv[3] : "");
    auto* cutoff = find (*p, "VCF Cutoff");
    const auto show = [&] (const char* when) { std::cout << when << ": cutoff " << cutoff->getCurrentValueAsText() << ", resonance " << find (*p, "VCF Resonance")->getCurrentValueAsText() << std::endl; };

    Moves moves;
    if ((what == "wire" || what == "busy") && argc > 4)
    {
        MemoryBlock song;
        File (argv[4]).loadFileAsData (song);
        p->setStateInformation (song.getData(), (int) song.getSize());
    }
    if (what == "recall-load")
    {
        p->addListener (&moves);
        MemoryBlock state;
        File (arg).loadFileAsData (state);
        p->setStateInformation (state.getData(), (int) state.getSize());
    }
    song.play (4000, nullptr); // time to find the synth
    show ("connected");
    if (what == "recall-load")
    {
        p->removeListener (&moves);
        std::cout << "settings reported as moved by hand: " << moves.count << " (should be 0)" << std::endl;
    }
    if (what == "recall-save")
    {
        find (*p, "VCF Resonance")->setValueNotifyingHost (3000.0f / 4095);
        cutoff->setValueNotifyingHost (777.0f / 4095);
        song.play (500, nullptr);
        MemoryBlock state;
        p->getStateInformation (state);
        File (arg).replaceWithData (state.getData(), state.getSize());
        show ("saved");
    }
    if (what == "sweep" || what == "wire" || what == "notes")
    {
        // Eighth notes at 120, and the cutoff up and down every two seconds, moved in every block.
        int64 next = 0;
        bool down = false;
        song.play (arg.getDoubleValue() * 1000, [&] (double t, MidiBuffer& midi)
        {
            if (what != "notes") cutoff->setValue ((float) (0.4 + 0.5 * (0.5 - 0.5 * std::cos (t / 2000 * MathConstants<double>::twoPi))));
            while (song.position + Song::block > next)
            {
                const int at = (int) jmax ((int64) 0, next - song.position);
                midi.addEvent (down ? MidiMessage::noteOff (1, 69) : MidiMessage::noteOn (1, 69, (uint8) 100), at);
                if (! down) std::cout << "note " << next * 1000.0 / Song::rate << "\n";
                down = ! down;
                next += (int64) (Song::rate * 0.125);
            }
        });
        MidiBuffer off;
        off.addEvent (MidiMessage::noteOff (1, 69), 0);
        AudioBuffer<float> audio (2, Song::block);
        p->processBlock (audio, off);
        song.play (300, nullptr);
        for (auto& [t, m] : wire.seen) std::cout << "wire " << String (t, 2) << " " << String::toHexString (m.getRawData(), m.getRawDataSize()) << "\n";
    }
    if (what == "busy")
    {
        auto* arp = find (*p, "Arp / Seq Arpeggiator");
        int64 blocks = 0;
        song.play (5000, [&] (double t, MidiBuffer& midi)
        {
            // Six-note chords, eight a second, and the arpeggiator switched on or off every half second.
            const auto n = blocks++ % 96;
            if (t > 4000) return;
            for (int i = 0; i < 6; ++i)
            {
                if (n % 24 == 0) midi.addEvent (MidiMessage::noteOn (1, 48 + 4 * i, (uint8) 90), i);
                if (n % 24 == 16) midi.addEvent (MidiMessage::noteOff (1, 48 + 4 * i), i);
            }
            if (n == 5) arp->setValue (arp->getValue() < 0.5f ? 1.0f : 0.0f);
            cutoff->setValue ((float) (0.4 + 0.1 * std::sin (t / 100)));
        });
        arp->setValue (0.0f);
        song.play (1500, nullptr);
    }
    if (what == "busy" || what == "read")
    {
        MemoryBlock state;
        p->getStateInformation (state);
        File (arg).replaceWithData (state.getData(), state.getSize());
        if (state.getSize() < 400) { std::cout << "the synth never answered: no sound to compare\n"; return 3; }
    }
    if (what == "window")
    {
        std::unique_ptr<AudioProcessorEditor> e (p->createEditorIfNeeded());
        e->addToDesktop (ComponentPeer::windowHasTitleBar);
        e->setVisible (true);
        const double ms = arg.getDoubleValue() * 1000;
        // "notes" after the seconds plays a chord for two seconds of every four, in place of the automation.
        const bool notes = argc > 4 && String (argv[4]) == "notes";
        bool down = false;
        song.play (ms, [&] (double t, MidiBuffer& midi)
        {
            if (! notes) { if (t > ms / 2) cutoff->setValue ((float) (t / ms)); return; }
            const bool wanted = std::fmod (t, 4000) >= 2000;
            if (wanted == down) return;
            down = wanted;
            for (int n : { 48, 60, 64, 67 }) midi.addEvent (down ? MidiMessage::noteOn (1, n, (uint8) 100) : MidiMessage::noteOff (1, n), 0);
        });
        show ("closing");
    }
    if (what == "recall-load") show ("opened");
    p->releaseResources();
    return 0;
}
