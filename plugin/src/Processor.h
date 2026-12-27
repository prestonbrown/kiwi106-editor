#pragma once
#include "Engine.h"
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_data_structures/juce_data_structures.h>

class Processor;

/** One patch setting, as the host sees it. */
class Setting : public juce::AudioParameterInt
{
public:
    Setting (Processor&, int index);

    /** Takes a value the engine already has, without a word to the host. */
    void follow (int value);
    /** Tells the host of a move by hand, which `begin` and `rest` enclose. */
    void report (int value);
    void begin();
    void rest();
    bool inHand() const { return handOpen; }

private:
    void valueChanged (int) override;
    bool isEcho (int value) const;

    static constexpr int none = -1;
    Processor& owner;
    const int index;
    /** The value being set by `follow` or `report`, which is not the host's. */
    std::atomic<int> ours { none };
    /** What was reported during this move. A host may send any of it back late. */
    std::array<std::atomic<int>, 32> reported;
    size_t nextReported = 0;
    std::atomic<bool> handOpen { false };
};

/** Plays the track's notes on the Kiwi-106 and keeps its sound with the song. Makes no audio of its own. */
class Processor : public juce::AudioProcessor, private juce::Timer
{
public:
    Processor();
    ~Processor() override;

    Engine engine;

    /** Opens these ports to look for a Kiwi-106. Once one has answered they are this plugin's, and every new copy opens
        them too. */
    bool tryPorts (const juce::String& input, const juce::String& output);
    /** Goes back to the plugin's own ports, if none has answered on the ones being tried. */
    void stopTrying();
    void hostChanged (int index, int value) noexcept;

    /** Settings the host moved since the last call, for the window to show. */
    std::vector<std::pair<int, int>> takeHostChanges();
    /** The plugin's sound when the window has to show it afresh, or nothing. */
    juce::MemoryBlock takeSoundForWindow();
    /** A setting a person moved in the window. */
    void movedInWindow (const juce::String& id, int value);
    /** The sound the window has now, read from the synth or about to be sent. */
    void soundInWindow (const juce::MemoryBlock&, bool readFromSynth);

    void prepareToPlay (double, int) override {}
    void releaseResources() override { engine.releaseNotes(); }
    void reset() override { engine.releaseNotes(); }
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    void processBlockBypassed (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    bool isBusesLayoutSupported (const BusesLayout&) const override;
    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }
    const juce::String getName() const override { return JucePlugin_Name; }
    bool acceptsMidi() const override { return true; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}
    void getStateInformation (juce::MemoryBlock&) override;
    void setStateInformation (const void*, int) override;

private:
    void timerCallback() override;
    void connectToUsual();
    void watchPorts (juce::uint32 time);
    void followEngine();
    void followSound();
    void fallSilent (juce::AudioBuffer<float>&, juce::MidiBuffer&);

    std::vector<Setting*> settings;
    std::vector<std::atomic<bool>> fromHost, movedByHand;
    std::vector<juce::uint32> lastMove; // when a setting last moved in the window
    std::atomic<bool> newSound { false }, soundForWindow { false };
    bool silent = false; // the audio thread's: bypassed or rendering, with the notes ended
    juce::ApplicationProperties preferences;
    juce::uint32 nextTry = 0, tryingSince = 0;
};
