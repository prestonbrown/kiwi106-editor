#include "Files.h"

juce::String writeWhole (const juce::File& file, const juce::MemoryBlock& bytes)
{
    if (file.isDirectory()) return "That is a folder";
    juce::TemporaryFile temporary (file);
    {
        juce::FileOutputStream out (temporary.getFile());
        if (out.failedToOpen()) return out.getStatus().getErrorMessage();
        out.write (bytes.getData(), bytes.getSize());
        out.flush();
        if (out.getStatus().failed()) return out.getStatus().getErrorMessage();
    }
    return temporary.overwriteTargetFileWithTemporary() ? juce::String() : "The file could not be written";
}

juce::File withKindOf (const juce::File& chosen, const juce::String& suggestedName)
{
    if (chosen.getFileExtension().isNotEmpty()) return chosen;
    const auto named = chosen.withFileExtension (juce::File::createFileWithoutCheckingPath (suggestedName).getFileExtension());
    // The dialog asked about replacing the shorter name only.
    return named.getNonexistentSibling();
}
