#pragma once
#include <juce_core/juce_core.h>

/** Writes the file whole or not at all. Gives what went wrong, or nothing. */
juce::String writeWhole (const juce::File&, const juce::MemoryBlock&);

/** The name chosen in a save dialog, with the kind of file it is when that was left out. */
juce::File withKindOf (const juce::File& chosen, const juce::String& suggestedName);
