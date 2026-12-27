#pragma once
#include "WindowFeed.h"
#include <juce_gui_extra/juce_gui_extra.h>

/** The web editor in a plugin window. Its MIDI goes through the plugin (src/lib/midi/plugin.ts). */
class Editor : public juce::AudioProcessorEditor, private juce::Timer
{
public:
    explicit Editor (Processor&);
    ~Editor() override;
    void resized() override;

private:
    /** Links that ask for a window of their own open in the computer's browser. */
    struct Page : juce::WebBrowserComponent
    {
        using WebBrowserComponent::WebBrowserComponent;
        void newWindowAttemptingToLoad (const juce::String& url) override;
    };

    void timerCallback() override;
    juce::var ports() const;
    void save (const juce::String& name, const juce::MemoryBlock&, juce::WebBrowserComponent::NativeFunctionCompletion);
    static juce::WebBrowserComponent::Options options (Editor&);
    static std::optional<juce::WebBrowserComponent::Resource> page (const juce::String& path);

    Processor& processor;
    WindowFeed feed;
    std::unique_ptr<juce::FileChooser> chooser;
    bool pageListens = false, skipSettings = false;
    Page web;
};
