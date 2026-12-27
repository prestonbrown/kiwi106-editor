#include "Track.h"

namespace
{
constexpr int bendSlot = 256, pressureSlot = 257, slotsPerChannel = 258;

bool isPedal (const TrackQueue::Event& e) { return (e.bytes[0] & 0xf0) == 0xb0 && e.bytes[1] >= 64 && e.bytes[1] < 70; }

/** Where the latest value of a bend, controller or pressure waits; -1 for anything that keeps its place among the notes. */
int slotOf (const TrackQueue::Event& e)
{
    const int channel = (e.bytes[0] & 0x0f) * slotsPerChannel, number = e.bytes[1];
    switch (e.bytes[0] & 0xf0)
    {
        case 0xa0: return channel + 128 + number;
        case 0xb0:
        {
            // A bank choice belongs before its program change, and the last eight end notes.
            const bool ordered = number == 0 || number == 32 || isPedal (e) || number >= 120;
            return ordered ? -1 : channel + number;
        }
        case 0xd0: return channel + pressureSlot;
        case 0xe0: return channel + bendSlot;
        default: return -1;
    }
}
} // namespace

template <int size>
bool TrackQueue::Fifo<size>::push (const Event& e) noexcept
{
    const auto slot = slots.write (1);
    if (slot.blockSize1 == 0) return false;
    events[(size_t) slot.startIndex1] = e;
    return true;
}

template <int size>
const TrackQueue::Event* TrackQueue::Fifo<size>::front() const
{
    if (slots.getNumReady() == 0) return nullptr;
    int start1, size1, start2, size2;
    slots.prepareToRead (1, start1, size1, start2, size2);
    return &events[(size_t) start1];
}

void TrackQueue::push (const juce::uint8* bytes, int size, double at) noexcept
{
    if (size < 1 || size > 3) return;
    Event e;
    std::copy (bytes, bytes + size, e.bytes.begin());
    e.size = size;
    e.at = at;
    if (slotOf (e) >= 0) moves.push (e);
    else if (! isPedal (e) || pedalMoved (e)) pushNote (e);
}

void TrackQueue::pushNote (const Event& e) noexcept
{
    if (notes.push (e)) ++written;
    else release();
}

/** A pedal lane may hold every step in between, so only up and down count. */
bool TrackQueue::pedalMoved (const Event& e) noexcept
{
    if (pedalsUnknown.exchange (false)) pedalKnown = {};
    const auto channel = (size_t) (e.bytes[0] & 0x0f), pedal = (size_t) (e.bytes[1] - firstPedal);
    const bool down = e.bytes[2] >= 64;
    if (std::exchange (pedalKnown[channel][pedal], true) && pedalDown[channel][pedal] == down) return false;
    pedalDown[channel][pedal] = down;
    return true;
}

void TrackQueue::release() noexcept
{
    pedalsUnknown = true;
    releaseUpTo = written.load();
    releaseAsked = true;
}

bool TrackQueue::takeRelease()
{
    if (! releaseAsked.exchange (false)) return false;
    const auto upTo = releaseUpTo.load();
    while ((juce::int32) (upTo - read) > 0) popNote();
    return true;
}

const TrackQueue::Event* TrackQueue::nextNote (double now) const
{
    const auto* e = notes.front();
    return e != nullptr && e->at <= now ? e : nullptr;
}

void TrackQueue::popNote()
{
    notes.pop();
    ++read;
}

std::optional<TrackQueue::Event> TrackQueue::nextMove (double now)
{
    for (const auto* e = moves.front(); e != nullptr && e->at <= now; e = moves.front())
    {
        const int slot = slotOf (*e);
        if (! std::exchange (latest[(size_t) slot], *e)) waiting.push_back (slot);
        moves.pop();
    }
    if (waiting.empty()) return std::nullopt;
    const auto slot = (size_t) waiting.front();
    waiting.pop_front();
    return std::exchange (latest[slot], std::nullopt);
}

void TrackQueue::clear()
{
    takeRelease();
    while (notes.front() != nullptr) popNote();
    while (moves.front() != nullptr) moves.pop();
    for (const int slot : waiting) latest[(size_t) slot].reset();
    waiting.clear();
}

void HeldNotes::sent (const juce::MidiMessage& m)
{
    if (m.getChannel() == 0) return;
    const auto channel = (size_t) m.getChannel() - 1;
    if (m.isNoteOn()) notes[channel].set ((size_t) m.getNoteNumber());
    else if (m.isNoteOff()) notes[channel].reset ((size_t) m.getNoteNumber());
    else if (m.isController() && m.getControllerNumber() >= 64 && m.getControllerNumber() < 70)
        pedals[channel].set ((size_t) m.getControllerNumber(), m.getControllerValue() >= 64);
}

std::vector<juce::MidiMessage> HeldNotes::endings() const
{
    std::vector<juce::MidiMessage> all;
    for (int channel = 0; channel < 16; ++channel)
        for (int n = 0; n < 128; ++n)
        {
            if (notes[(size_t) channel][(size_t) n]) all.push_back (juce::MidiMessage::noteOff (channel + 1, n));
            if (pedals[(size_t) channel][(size_t) n]) all.push_back (juce::MidiMessage::controllerEvent (channel + 1, n, 0));
        }
    return all;
}

void HeldNotes::clear()
{
    notes = {};
    pedals = {};
}

bool HeldNotes::anyNote() const
{
    return std::any_of (notes.begin(), notes.end(), [] (const auto& channel) { return channel.any(); });
}
