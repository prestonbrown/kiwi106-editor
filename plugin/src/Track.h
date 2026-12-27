// What the host's track plays, on its way to the synth.
#pragma once
#include <juce_audio_basics/juce_audio_basics.h>
#include <array>
#include <atomic>
#include <bitset>
#include <deque>
#include <optional>

/** Hands the track's messages from the audio thread to the sending thread. Nothing here waits or locks on the audio side.
    Notes keep their order. Bends, controllers and pressure keep only their latest value, as the cable cannot carry
    every step of several lanes. Pedals travel with the notes, as a step up or down between two notes matters. */
class TrackQueue
{
public:
    struct Event
    {
        std::array<juce::uint8, 3> bytes {};
        int size = 0;
        double at = 0;
        juce::MidiMessage message() const { return { bytes.data(), size }; }
    };

    /** On the audio thread. A note that finds no room ends all of them, so that none is left hanging. */
    void push (const juce::uint8* bytes, int size, double at) noexcept;
    /** On any thread. Notes pushed before this are not played, and `takeRelease` is true once. */
    void release() noexcept;

    /** The rest is for the sending thread. */
    bool takeRelease();
    /** The next note whose time has come, or null. It stays until `popNote`. */
    const Event* nextNote (double now) const;
    void popNote();
    /** The controller that has waited longest, with its latest value. */
    std::optional<Event> nextMove (double now);
    void clear();

private:
    template <int size>
    struct Fifo
    {
        juce::AbstractFifo slots { size };
        std::array<Event, (size_t) size> events;

        bool push (const Event&) noexcept;
        const Event* front() const;
        void pop() { slots.finishedRead (1); }
    };
    static constexpr int firstPedal = 64, pedals = 6;

    bool pedalMoved (const Event&) noexcept;
    void pushNote (const Event&) noexcept;

    Fifo<1024> notes;
    Fifo<4096> moves;
    std::atomic<juce::uint32> written { 0 }, releaseUpTo { 0 };
    std::atomic<bool> releaseAsked { false }, pedalsUnknown { true };
    juce::uint32 read = 0;
    std::array<std::array<bool, pedals>, 16> pedalKnown {}, pedalDown {};
    std::deque<int> waiting;
    std::array<std::optional<Event>, 16 * 258> latest;
};

/** The notes and pedals that are down on the synth. A message that ends all notes is not taken to have done so. */
class HeldNotes
{
public:
    void sent (const juce::MidiMessage&);
    /** What lets go of all of them. */
    std::vector<juce::MidiMessage> endings() const;
    void clear();
    bool anyNote() const;

private:
    std::array<std::bitset<128>, 16> notes, pedals;
};
