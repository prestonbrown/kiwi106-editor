#include "WindowFeed.h"

namespace
{
/** Kept for a page that is still loading or hidden. A backup in full view brings a few in each round. */
constexpr size_t mostWaiting = 500;
} // namespace

WindowFeed::WindowFeed (Processor& p) : processor (p)
{
    processor.engine.setReceiver ([this] (const juce::MidiMessage& m) { add (replies, m); });
    processor.engine.setTrackListener ([this] (const juce::MidiMessage& m)
    {
        if (m.isNoteOnOrOff() || m.isAllNotesOff() || m.isAllSoundOff()) add (notes, m);
    });
}

WindowFeed::~WindowFeed()
{
    processor.engine.setReceiver (nullptr);
    processor.engine.setTrackListener (nullptr);
}

/** The oldest make room: a page that has heard nothing for so long no longer waits for them. */
void WindowFeed::add (Messages& to, const juce::MidiMessage& m)
{
    const juce::ScopedLock sl (lock);
    if (to.size() >= mostWaiting) to.erase (to.begin());
    to.push_back (m);
}

WindowFeed::News WindowFeed::take (bool withSettings)
{
    News news;
    {
        const juce::ScopedLock sl (lock);
        news.replies.swap (replies);
        news.notes.swap (notes);
    }
    // The sound first: settings moved after it was taken are then still to come.
    news.sound = processor.takeSoundForWindow();
    if (withSettings) news.settings = processor.takeHostChanges();
    return news;
}
