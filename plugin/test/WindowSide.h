// What the plugin's window does through the plugin, for PluginTest.
#pragma once
#include "MadeUpSynth.h"
#include "WindowFeed.h"

class Window
{
public:
    explicit Window (Processor& owner) : p (owner), feed (owner) {}
    ~Window()
    {
        p.stopTrying();
        p.engine.windowClosed();
    }

    void send (const juce::MidiMessage& m) { p.engine.sendFromWindow (m); }
    /** A setting moved by hand: the plugin is told, then the message goes out. */
    void move (const juce::String& id, int value, const juce::MidiMessage& m)
    {
        p.movedInWindow (id, value);
        send (m);
    }
    /** The window shows another sound. */
    void show (const Sound& s, bool readFromSynth) { p.soundInWindow ({ s.data(), s.size() }, readFromSynth); }

    bool tryPorts (const juce::String& in, const juce::String& out) { return p.tryPorts (in, out); }
    void stopTrying() { p.stopTrying(); }

    /** Sound dumps that have come from the synth since the last call. */
    std::vector<Sound> dumps()
    {
        take();
        return std::exchange (arrived, {});
    }
    /** A sound the host has brought, or nothing. */
    std::optional<Sound> hostSound()
    {
        take();
        return std::exchange (brought, std::nullopt);
    }
    /** A round of news that draws no settings. Those stay for the next one. */
    void passWithoutSettings() { hear (feed.take (false)); }
    std::map<juce::String, int> hostSettings()
    {
        take();
        return std::exchange (settings, {});
    }

private:
    void take() { hear (feed.take (true)); }
    void hear (const WindowFeed::News& news)
    {
        for (const auto& m : news.replies)
            if (m.getSysExDataSize() == 9 + patchSize && (m.getSysExData()[6] == 4 || m.getSysExData()[6] == 6))
            {
                Sound s;
                std::copy_n (m.getSysExData() + 9, patchSize, s.begin());
                arrived.push_back (s);
            }
        if (! news.sound.isEmpty())
        {
            brought.emplace();
            std::copy_n (static_cast<const juce::uint8*> (news.sound.getData()), patchSize, brought->begin());
        }
        for (const auto& [i, v] : news.settings) settings[patchParams()[(size_t) i].id] = v;
    }

    Processor& p;
    WindowFeed feed;
    std::vector<Sound> arrived;
    std::optional<Sound> brought;
    std::map<juce::String, int> settings;
};
