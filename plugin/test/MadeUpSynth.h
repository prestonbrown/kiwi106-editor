// A stand-in for the Kiwi-106 on virtual ALSA ports. It answers as docs/kiwi-106-field-notes.md describes, and is not one.
#pragma once
#include "Params.h"
#include <juce_audio_devices/juce_audio_devices.h>
#include <functional>
#include <iostream>
#include <set>

using Sound = std::array<juce::uint8, patchSize>;
constexpr int cutoffOffset = 37;

inline juce::MidiMessage kiwiMessage (int id, int command, std::vector<juce::uint8> body)
{
    std::vector<juce::uint8> b { 0, 0x21, 0x16, 0x60, 3, (juce::uint8) id, (juce::uint8) command };
    b.insert (b.end(), body.begin(), body.end());
    return juce::MidiMessage::createSysExMessage (b.data(), (int) b.size());
}

inline juce::MidiMessage inquiryMessage()
{
    const juce::uint8 b[] { 0x7e, 0x7f, 0x06, 0x01 };
    return juce::MidiMessage::createSysExMessage (b, sizeof b);
}

/** A sound with this name and cutoff, and new-patch values for the rest. */
inline Sound makeSound (const char* name, int cutoff)
{
    Sound s;
    std::copy (std::begin (initialPatch), std::end (initialPatch), s.begin());
    std::fill (s.begin(), s.begin() + 20, (juce::uint8) ' ');
    std::copy (name, name + std::strlen (name), s.begin());
    s[cutoffOffset] = (juce::uint8) (cutoff >> 7);
    s[cutoffOffset + 1] = (juce::uint8) (cutoff & 127);
    return s;
}
inline int cutoffOf (const Sound& s) { return s[cutoffOffset] << 7 | s[cutoffOffset + 1]; }
inline juce::String nameOf (const Sound& s) { return juce::String (reinterpret_cast<const char*> (s.data()), 20).trimEnd(); }
inline std::vector<juce::uint8> soundBody (const Sound& s)
{
    std::vector<juce::uint8> b { 0, 0 };
    b.insert (b.end(), s.begin(), s.end());
    return b;
}

class MadeUpSynth : private juce::MidiInputCallback
{
public:
    explicit MadeUpSynth (const juce::String& name) : inName (name + " in"), outName (name + " out") { plugIn(); }
    ~MadeUpSynth() override { pullCable(); }

    /** The plugin's output and input. */
    const juce::String inName, outName;

    void plugIn()
    {
        in = juce::MidiInput::createNewDevice (inName, this);
        auto newOut = juce::MidiOutput::createNewDevice (outName);
        if (! in || ! newOut)
        {
            std::cout << "FAILED: no virtual MIDI ports. These tests need the ALSA sequencer (/dev/snd/seq).\n";
            std::exit (3);
        }
        newOut->startBackgroundThread();
        {
            const juce::ScopedLock sl (lock);
            out = std::move (newOut);
        }
        in->start();
    }
    void pullCable()
    {
        if (in) in->stop();
        in.reset();
        std::unique_ptr<juce::MidiOutput> old;
        const juce::ScopedLock sl (lock);
        old = std::move (out);
    }

    /** What the synth holds and has seen, to be read with `look`. */
    struct State
    {
        Sound working {}, stored {};
        int id = 0, answerDelay = 45;
        bool silent = false;
        std::set<std::pair<int, int>> held;
        std::vector<int> cutoffs, commands, controllers;
        int stores = 0, notes = 0, badBytes = 0, bend = -1;
        int count (int command) const { return (int) std::count (commands.begin(), commands.end(), command); }
    };
    State look() const
    {
        const juce::ScopedLock sl (lock);
        return state;
    }
    void change (const std::function<void (State&)>& f)
    {
        const juce::ScopedLock sl (lock);
        f (state);
    }
    /** Sends a dump nobody asked for. */
    void blurt (const Sound& s)
    {
        const juce::ScopedLock sl (lock);
        if (out) out->sendMessageNow (kiwiMessage (state.id, 4, soundBody (s)));
    }

private:
    void reply (const juce::MidiMessage& m)
    {
        if (state.silent || ! out) return;
        juce::MidiBuffer b;
        b.addEvent (m, 0);
        out->sendBlockOfMessages (b, juce::Time::getMillisecondCounter() + (juce::uint32) state.answerDelay, 48000);
    }
    void handleIncomingMidiMessage (juce::MidiInput*, const juce::MidiMessage& m) override
    {
        const juce::ScopedLock sl (lock);
        if (m.isNoteOn())
        {
            ++state.notes;
            state.held.insert ({ m.getChannel(), m.getNoteNumber() });
        }
        if (m.isNoteOff()) state.held.erase ({ m.getChannel(), m.getNoteNumber() });
        if (m.isController()) state.controllers.push_back (m.getControllerNumber() << 8 | m.getControllerValue());
        if (m.isPitchWheel()) state.bend = m.getPitchWheelValue();
        if (m.isSysEx()) handleSysEx (m.getSysExData(), m.getSysExDataSize());
    }
    void handleSysEx (const juce::uint8* d, int n)
    {
        for (int i = 0; i < n; ++i) state.badBytes += d[i] > 127;
        if (n == 4 && d[0] == 0x7e && d[2] == 6 && d[3] == 1)
        {
            const juce::uint8 b[] { 0x7e, 0x7f, 6, 2, 0, 0x21, 0x16, 0x60, 3, 0, 2, 4, 1, 0, 1, (juce::uint8) state.id };
            return reply (juce::MidiMessage::createSysExMessage (b, sizeof b));
        }
        if (n < 7 || d[3] != 0x60 || d[5] != state.id) return;
        state.commands.push_back (d[6]);
        const auto* body = d + 7;
        switch (d[6])
        {
            case 3: return reply (kiwiMessage (state.id, 4, soundBody (state.working)));
            case 4:
                if (n != 7 + 2 + patchSize) return;
                std::copy (body + 2, body + 2 + patchSize, state.working.begin());
                state.working[86] = 0; // portamento goes off
                return;
            case 5: // also loads it
                state.working = state.stored;
                return reply (kiwiMessage (state.id, 6, soundBody (state.stored)));
            case 6: ++state.stores; return;
            case 0x0e: return takeSetting (body);
            default: return;
        }
    }
    void takeSetting (const juce::uint8* b)
    {
        const bool pair = std::any_of (patchParams().begin(), patchParams().end(), [&] (auto& p) { return p.offset == b[0] && p.kind != Kind::field; });
        if (pair) state.working[b[0]] = b[1];
        state.working[(size_t) b[0] + (pair ? 1 : 0)] = b[2];
        if (b[0] == cutoffOffset) state.cutoffs.push_back (cutoffOf (state.working));
    }

    juce::CriticalSection lock;
    State state;
    std::unique_ptr<juce::MidiInput> in;
    std::unique_ptr<juce::MidiOutput> out;
};
