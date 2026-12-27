#pragma once
#include "Processor.h"

/** What the plugin's window has to hear of, collected on any thread until its page can take it. */
class WindowFeed
{
public:
    explicit WindowFeed (Processor&);
    ~WindowFeed();

    struct News
    {
        std::vector<juce::MidiMessage> replies, notes;
        /** The whole sound when the host has brought another, or nothing. */
        juce::MemoryBlock sound;
        std::vector<std::pair<int, int>> settings;
    };
    /** Everything since the last call. Take nothing while the page cannot hear: it is gone from here afterward. */
    News take (bool withSettings);

private:
    using Messages = std::vector<juce::MidiMessage>;
    void add (Messages&, const juce::MidiMessage&);

    Processor& processor;
    juce::CriticalSection lock;
    Messages replies, notes;
};
