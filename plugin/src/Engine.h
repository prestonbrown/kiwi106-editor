// The connection to one Kiwi-106. It lives as long as the plugin, so automation and recall work with the window closed.
//
// One thread does all the sending. A MIDI cable carries 3125 bytes a second and a setting takes 12, so settings wait
// here, latest value only, until the cable is nearly free. Notes go first.
//
// The engine owns the plugin's sound: what the song saves and what the synth is sent. It changes through the host
// (setValue, setSound), the window (moveByHand, takeFromWindow), or the synth's answer to the engine's own request while
// there is no sound yet. Dumps that others asked for pass by.
#pragma once
#include "Params.h"
#include "Track.h"
#include <juce_audio_devices/juce_audio_devices.h>
#include <atomic>
#include <deque>
#include <functional>

class Engine : private juce::Thread, private juce::MidiInputCallback
{
public:
    Engine();
    ~Engine() override;
    /** Ends the notes and closes the ports for good. No callback comes after it. */
    void stop();

    /** The plugin has taken the synth's sound as its own. Called on the MIDI thread. */
    std::function<void()> onSound;
    /** Gets every message from the synth but the answers to the engine's own requests, on the MIDI thread.
        Once this returns, the one before is no longer called. */
    void setReceiver (std::function<void (const juce::MidiMessage&)>);
    /** Called on the sending thread with each message of the host's track, as it leaves for the synth. */
    void setTrackListener (std::function<void (const juce::MidiMessage&)>);

    /** The plugin's own ports, or ones being tried: those get no note and no sound until a Kiwi-106 has answered. */
    enum class Pair { usual, tried };
    /** Opens both ports by name. False, with the ports as they were, when either is not there. */
    bool open (const juce::String& inputName, const juce::String& outputName, Pair);
    /** Ends the notes, and drops everything that waits to be sent. */
    void close();
    /** Closes ports on which no Kiwi-106 has answered. */
    void closeTried();
    bool isOpen() const { return opened; }
    /** The open ports are the plugin's own. */
    bool isSettled() const { return opened && settled; }
    /** True once after a Kiwi-106 has answered on ports that were being tried. */
    bool takeFound() { return found.exchange (false); }
    /** False once a cable is pulled. The open port itself does not tell. */
    bool portsPresent() const;
    /** Another copy of the plugin in this program plays the same synth. */
    bool sharesSynth() const;
    juce::String inputName() const { return inName; }
    juce::String outputName() const { return outName; }

    /** A setting moved by the host. Safe on the audio thread. */
    void setValue (int index, int value) noexcept;
    int value (int index) const noexcept { return wanted[(size_t) index].load(); }
    /** Safe on the audio thread. `at` is on juce::Time::getMillisecondCounterHiRes's clock. */
    void play (const juce::uint8* bytes, int size, double at) noexcept { track.push (bytes, size, at); }
    /** Ends the track's notes and forgets those not yet played. Safe on the audio thread. */
    void releaseNotes() noexcept { track.release(); }

    /** The whole sound, for the host to save. Empty while there is none. */
    juce::MemoryBlock sound() const;
    /** The sound of the song that is being opened. False, and nothing taken, when it is damaged. */
    bool setSound (const void* data, size_t size);

    /** A message from the window. It is lost while the ports are closed. */
    void sendFromWindow (const juce::MidiMessage&);
    /** A setting a person moved in the window, which also sends the message for it. */
    void moveByHand (int index, int value);
    /** The sound the window has now, which it has read from the synth or is about to send. False, and nothing taken,
        when it is damaged, or was read before the plugin's own sound had arrived in the synth. */
    bool takeFromWindow (const void* data, size_t size, bool readFromSynth);
    /** Ends the notes the window was playing. */
    void windowClosed();

    struct Counts { std::atomic<int> notes { 0 }; std::atomic<double> worstNoteWait { 0 }; };
    Counts counts;

private:
    /** What the synth has been asked for. Nothing but notes and controllers is sent until it answers. */
    enum class Asked { nothing, forWindow, identity, sound, check, noLongerWanted };

    void run() override;
    void handleIncomingMidiMessage (juce::MidiInput*, const juce::MidiMessage&) override;

    // The rest is called with `lock` held.
    void sendWaiting();
    void sendNotes();
    bool sendMove();
    void sendNext();
    bool isQuiet() const;
    bool sendCheck();
    bool sendWhole();
    bool sendForWindow();
    bool sendNextSetting();
    void send (const juce::MidiMessage&);
    void sendTrack (const juce::MidiMessage&);
    void sendSetting (int offset);
    void expectSetting (const uint8_t* body, bool pair);
    void sendEndings (HeldNotes&);
    void ask (const juce::MidiMessage&, Asked, double timeout);
    void answerOverdue();
    bool isOwnAnswer (const juce::MidiMessage&);
    void identified (int id);
    void checkArrived (const juce::MidiMessage&);
    void settle();
    void forgetWaiting();

    void adopt (const uint8_t* newSound, std::optional<double> readAt);
    void updatePatch();
    bool movedByHostSince (size_t index, double time) const { return dirty[index] || sentAt[index] >= time; }
    bool isPluginSound (const uint8_t*);

    static int read (const uint8_t* patch, const ParamDef&);
    static void write (uint8_t* patch, const ParamDef&, int value);

    const std::vector<ParamDef>& defs = patchParams();
    const size_t portamento;
    std::vector<std::atomic<int>> wanted;
    /** Moved by the host and not sent yet. */
    std::vector<std::atomic<bool>> dirty;
    TrackQueue track;

    std::atomic<bool> opened { false }, settled { false }, found { false }, hasSound { false };
    juce::String inName, outName; // the message thread's

    juce::CriticalSection receiverLock;
    std::function<void (const juce::MidiMessage&)> receiver, trackListener;

    /** Guards everything below. The audio thread never takes it. */
    juce::CriticalSection lock;
    std::unique_ptr<juce::MidiInput> input;
    std::unique_ptr<juce::MidiOutput> output;
    double busyUntil = 0;
    HeldNotes trackHeld, windowHeld;
    /** Let go again when these ports come back: the cable may have gone before the first time. */
    std::vector<juce::MidiMessage> owedEndings;
    juce::String owedTo;

    uint8_t patch[patchSize];
    std::vector<double> sentAt; // when a value from the host last left
    size_t nextDirty = 0;
    bool portamentoDue = false;

    std::deque<juce::MidiMessage> fromWindow, keysFromWindow;
    /** When the window's latest request for a sound left, and whether it was for the working sound. */
    double windowReadAt = 0;
    bool windowReadWorking = false;
    double soundSetAt = 0;

    Asked asked = Asked::nothing;
    int answerCommand = 0;
    double answerDue = 0, askedAt = 0;

    /** The synth takes only messages with its own ID, so it is asked for on opening. */
    int deviceId = 0;
    bool idKnown = false, askIdentity = false;
    juce::String sharedAs; // the name this copy is counted under for `sharesSynth`

    /** Notes on the way in can cost the synth bytes of a whole sound, so each one is read back and sent again if damaged. */
    bool wholeNeeded = false;
    uint8_t sent[patchSize];
    double wholeSentAt = 0, retryAt = 0, lastNote = 0;
    std::optional<double> checkAt, heldSince; // when it is to be read back, and since when it waits for a pause
    int failures = 0, unanswered = 0;
    bool moveWentLast = false;
};
