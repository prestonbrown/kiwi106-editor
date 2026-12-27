#include "Engine.h"
#include <map>

namespace
{
constexpr uint8_t kiwi[] { 0x00, 0x21, 0x16, 0x60, 0x03 };
constexpr int headerSize = 7; // the five above, device ID, command
constexpr int requestEditBuffer = 0x03, editBuffer = 0x04, requestPatch = 0x05, setting = 0x0e;
constexpr double msPerByte = 10.0 / 31.25;
/** Settings back to back at the cable's full rate lose bytes on the way to the synth, which then plays the rest as notes.
    Measured with a Kiwi-106 on a low-cost USB cable: pauses up to 0.8 ms lose some, 1.5 ms and more none. */
constexpr double pauseAfterSysEx = 4;
/** How much may be waiting in the cable when another setting is sent: what a note may have to wait. */
constexpr double cableAhead = 1.5;
/** Notes may queue this far. Low-cost USB MIDI cables lose bytes when more than a little is waiting in them. */
constexpr double cableAheadOfNotes = 12;

/** The longest answer, a sequence, takes 0.54 s on the cable. */
constexpr double answerTimeout = 1200;
/** An answer to the device inquiry is short, and a song's sound waits for it. */
constexpr double identityTimeout = 400;
/** Universal device inquiry, answered also with another ID and with the synth's SysEx switched off. */
constexpr uint8_t inquiry[] { 0x7e, 0x7f, 0x06, 0x01 };
constexpr int inquiryAnswer = 0x100;
constexpr int inquiryAnswerSize = 16;

/** The synth is still busy with a note for a while after it, and has a sound ready to be read this long after taking it. */
constexpr double settleMs = 15;
/** Playing that never pauses holds a whole sound back no longer than this. */
constexpr double longestHold = 250;
/** The synth's arpeggiator puts its notes into the middle of its answers, which can leave a USB MIDI interface cutting
    every later one until it is unplugged. So the engine asks for a sound only when none has played for this long. */
constexpr double quietMs = 1000;
constexpr int mostFailures = 20;
/** After this many whole sounds with no answer, there is no way back from the synth, or a broken one, and asking stops. */
constexpr int mostUnanswered = 2;

double now() { return juce::Time::getMillisecondCounterHiRes(); }

/** The command of a message to or from a Kiwi-106, or 0. */
int commandOf (const juce::MidiMessage& m)
{
    const auto* d = m.getSysExData();
    return m.isSysEx() && m.getSysExDataSize() >= headerSize && std::equal (std::begin (kiwi), std::end (kiwi), d) ? d[6] : 0;
}

const uint8_t* bodyOf (const juce::MidiMessage& m) { return m.getSysExData() + headerSize; }

bool isWholeSound (const juce::MidiMessage& m, int command) { return commandOf (m) == command && m.getSysExDataSize() == headerSize + 2 + patchSize; }

/** Two bytes come before the 128 of a sound. */
const uint8_t* soundIn (const juce::MidiMessage& m) { return bodyOf (m) + 2; }

bool isUndamaged (const uint8_t* sound) { return std::all_of (sound, sound + patchSize, [] (uint8_t b) { return b < 0x80; }); }

/** The command that answers this message: every odd command asks for the one after it. 0 when it asks for nothing. */
int answerTo (const juce::MidiMessage& m)
{
    const auto* d = m.getSysExData();
    if (m.isSysEx() && m.getSysExDataSize() == 4 && d[0] == inquiry[0] && d[2] == inquiry[2] && d[3] == inquiry[3]) return inquiryAnswer;
    const int command = commandOf (m);
    return command & 1 ? command + 1 : 0;
}

bool isIdentity (const juce::MidiMessage& m)
{
    const auto* d = m.getSysExData();
    return m.isSysEx() && m.getSysExDataSize() == inquiryAnswerSize && d[0] == 0x7e && d[2] == 0x06 && d[3] == 0x02
        && std::equal (std::begin (kiwi), std::end (kiwi), d + 4);
}

bool answers (const juce::MidiMessage& m, int command) { return command == inquiryAnswer ? isIdentity (m) : command != 0 && commandOf (m) == command; }

juce::MidiMessage message (int id, int command, const uint8_t* body, size_t size)
{
    std::vector<uint8_t> data (std::begin (kiwi), std::end (kiwi));
    data.push_back ((uint8_t) id);
    data.push_back ((uint8_t) command);
    data.insert (data.end(), body, body + size);
    return juce::MidiMessage::createSysExMessage (data.data(), (int) data.size());
}

/** How many engines in this program have settled on each output. */
struct Users
{
    juce::CriticalSection lock;
    std::map<juce::String, int> count;
};

Users& users()
{
    static Users u;
    return u;
}

void countUser (const juce::String& output, int change)
{
    auto& u = users();
    const juce::ScopedLock sl (u.lock);
    u.count[output] += change;
}
} // namespace

Engine::Engine()
    : juce::Thread ("Kiwi-106 MIDI"),
      portamento ((size_t) std::distance (defs.begin(), std::find_if (defs.begin(), defs.end(), [] (auto& d) { return juce::StringRef (d.id) == juce::StringRef ("portamento"); }))),
      wanted (defs.size()), dirty (defs.size()), sentAt (defs.size(), 0)
{
    std::copy (std::begin (initialPatch), std::end (initialPatch), patch);
    for (size_t i = 0; i < defs.size(); ++i)
    {
        wanted[i] = defs[i].initial;
        dirty[i] = false;
    }
    startThread (juce::Thread::Priority::high);
}

Engine::~Engine() { stop(); }

void Engine::stop()
{
    stopThread (2000);
    close();
}

int Engine::read (const uint8_t* p, const ParamDef& d)
{
    switch (d.kind)
    {
        case Kind::u12: return (p[d.offset] & 0x1f) << 7 | p[d.offset + 1];
        case Kind::nibble8: return (p[d.offset] & 0x0f) << 4 | (p[d.offset + 1] & 0x0f);
        case Kind::field: return (p[d.offset] >> d.shift) & ((1 << d.width) - 1);
    }
    return 0;
}

void Engine::write (uint8_t* p, const ParamDef& d, int v)
{
    v = juce::jlimit (0, d.max, v);
    switch (d.kind)
    {
        case Kind::u12: p[d.offset] = (uint8_t) (v >> 7); p[d.offset + 1] = (uint8_t) (v & 0x7f); break;
        case Kind::nibble8: p[d.offset] = (uint8_t) (v >> 4); p[d.offset + 1] = (uint8_t) (v & 0x0f); break;
        case Kind::field:
        {
            const int mask = ((1 << d.width) - 1) << d.shift;
            p[d.offset] = (uint8_t) ((p[d.offset] & ~mask) | ((v << d.shift) & mask));
            break;
        }
    }
}

// ---- Ports ---------------------------------------------------------------------------------

bool Engine::open (const juce::String& in, const juce::String& out, Pair pair)
{
    const auto find = [] (const auto& devices, const juce::String& name) -> juce::String
    {
        for (const auto& d : devices)
            if (d.name == name) return d.identifier;
        return {};
    };
    const auto inId = find (juce::MidiInput::getAvailableDevices(), in), outId = find (juce::MidiOutput::getAvailableDevices(), out);
    if (inId.isEmpty() || outId.isEmpty()) return false;
    close();
    auto newOutput = juce::MidiOutput::openDevice (outId);
    auto newInput = juce::MidiInput::openDevice (inId, this);
    if (! newOutput || ! newInput) return false;
    auto* const started = newInput.get();
    {
        const juce::ScopedLock sl (lock);
        input = std::move (newInput);
        output = std::move (newOutput);
        inName = in;
        outName = out;
        opened = true;
        if (pair == Pair::usual)
        {
            askIdentity = true;
            settle();
        }
    }
    started->start();
    return true;
}

/** These ports are the plugin's own from now on. */
void Engine::settle()
{
    settled = true;
    sharedAs = outName;
    countUser (sharedAs, 1);
    if (outName == owedTo)
    {
        for (const auto& m : owedEndings) send (m);
        owedEndings.clear();
        owedTo.clear();
    }
    wholeNeeded = hasSound;
}

bool Engine::portsPresent() const
{
    const auto has = [] (const auto& devices, const juce::String& name)
    {
        return std::any_of (devices.begin(), devices.end(), [&] (auto& d) { return d.name == name; });
    };
    return has (juce::MidiInput::getAvailableDevices(), inName) && has (juce::MidiOutput::getAvailableDevices(), outName);
}

bool Engine::sharesSynth() const
{
    if (! isSettled()) return false;
    auto& u = users();
    const juce::ScopedLock sl (u.lock);
    return u.count[outName] > 1;
}

void Engine::close()
{
    std::unique_ptr<juce::MidiInput> oldInput;
    {
        const juce::ScopedLock sl (lock);
        if (output)
        {
            auto endings = trackHeld.endings();
            for (const auto& m : windowHeld.endings()) endings.push_back (m);
            if (! endings.empty())
            {
                owedEndings = std::move (endings);
                owedTo = outName;
            }
            sendEndings (trackHeld);
            sendEndings (windowHeld);
        }
        if (settled) countUser (sharedAs, -1);
        opened = settled = found = false;
        oldInput = std::move (input);
        output.reset();
        forgetWaiting();
    }
    // Waits for a callback that is under way, which may be waiting for the lock.
    if (oldInput) oldInput->stop();
}

void Engine::closeTried()
{
    // A late answer settles the ports on the MIDI thread.
    if (opened && ! settled) close();
}

void Engine::forgetWaiting()
{
    track.clear();
    fromWindow.clear();
    keysFromWindow.clear();
    asked = Asked::nothing;
    answerDue = busyUntil = retryAt = windowReadAt = 0;
    checkAt.reset();
    heldSince.reset();
    failures = unanswered = 0;
    wholeNeeded = portamentoDue = idKnown = askIdentity = false;
}

// ---- The plugin's sound --------------------------------------------------------------------

/** `dirty` goes up before and after the value, so that neither `adopt` nor the sending thread can miss it. */
void Engine::setValue (int index, int v) noexcept
{
    const auto i = (size_t) index;
    if (wanted[i] == v) return;
    dirty[i] = true;
    wanted[i] = v;
    dirty[i] = true;
}

void Engine::updatePatch()
{
    for (size_t i = 0; i < defs.size(); ++i) write (patch, defs[i], wanted[i]);
}

juce::MemoryBlock Engine::sound() const
{
    if (! hasSound) return {};
    const juce::ScopedLock sl (lock);
    uint8_t p[patchSize];
    std::copy (std::begin (patch), std::end (patch), p);
    for (size_t i = 0; i < defs.size(); ++i) write (p, defs[i], wanted[i]);
    return { p, sizeof p };
}

/** Takes a sound in place of the plugin's. One read from the synth is as old as the request for it, so a setting the
    host has moved since keeps the host's value. */
void Engine::adopt (const uint8_t* p, std::optional<double> readAt)
{
    std::copy (p, p + patchSize, patch);
    for (size_t i = 0; i < defs.size(); ++i)
    {
        int before = wanted[i];
        const int v = juce::jmin (read (p, defs[i]), defs[i].max);
        if (! readAt)
        {
            dirty[i] = false;
            wanted[i] = v;
        }
        else if (! movedByHostSince (i, *readAt)) wanted[i].compare_exchange_strong (before, v);
    }
    hasSound = true;
}

bool Engine::setSound (const void* data, size_t size)
{
    const auto* p = static_cast<const uint8_t*> (data);
    if (size != patchSize || ! isUndamaged (p)) return false;
    const juce::ScopedLock sl (lock);
    adopt (p, std::nullopt);
    soundSetAt = now();
    wholeNeeded = true;
    failures = 0;
    retryAt = 0;
    checkAt.reset();
    if (asked == Asked::sound || asked == Asked::check) asked = Asked::noLongerWanted;
    return true;
}

void Engine::moveByHand (int index, int v)
{
    const juce::ScopedLock sl (lock);
    wanted[(size_t) index] = juce::jlimit (0, defs[(size_t) index].max, v);
}

bool Engine::takeFromWindow (const void* data, size_t size, bool readFromSynth)
{
    const auto* p = static_cast<const uint8_t*> (data);
    if (size != patchSize || ! isUndamaged (p)) return false;
    const juce::ScopedLock sl (lock);
    if (readFromSynth)
    {
        const bool knownDamaged = windowReadWorking && wholeNeeded && failures > 0;
        if (windowReadAt < soundSetAt || knownDamaged) return false;
        adopt (p, windowReadAt);
        // The synth holds an older sound again if one was sent after the window's was loaded.
        if (wholeSentAt >= windowReadAt) wholeNeeded = true;
    }
    else adopt (p, std::nullopt);
    failures = 0;
    retryAt = 0;
    return true;
}

/** The window shows what the host moves a little late, so those settings may differ. */
bool Engine::isPluginSound (const uint8_t* p)
{
    constexpr double windowLag = 1000;
    updatePatch();
    uint8_t expected[patchSize];
    std::copy (std::begin (patch), std::end (patch), expected);
    for (size_t i = 0; i < defs.size(); ++i)
        if (movedByHostSince (i, now() - windowLag)) write (expected, defs[i], read (p, defs[i]));
    return std::equal (p, p + patchSize, expected);
}

// ---- From the synth ------------------------------------------------------------------------

void Engine::handleIncomingMidiMessage (juce::MidiInput* from, const juce::MidiMessage& m)
{
    bool changed = false;
    {
        const juce::ScopedLock sl (lock);
        if (from != input.get()) return;
        const bool had = hasSound;
        if (isOwnAnswer (m))
        {
            if (had || ! hasSound) return;
            changed = true;
        }
    }
    if (changed)
    {
        if (onSound) onSound();
        return;
    }
    const juce::ScopedLock sl (receiverLock);
    if (receiver) receiver (m);
}

bool Engine::isOwnAnswer (const juce::MidiMessage& m)
{
    if (isIdentity (m)) identified (m.getSysExData()[inquiryAnswerSize - 1]);
    if (asked == Asked::nothing || ! answers (m, answerCommand)) return false;
    const auto by = std::exchange (asked, Asked::nothing);
    answerDue = 0;
    if (by == Asked::sound && ! hasSound && isWholeSound (m, editBuffer) && isUndamaged (soundIn (m))) adopt (soundIn (m), askedAt);
    if (by == Asked::check) checkArrived (m);
    return by != Asked::forWindow;
}

void Engine::identified (int id)
{
    const bool other = std::exchange (deviceId, id) != id;
    idKnown = true;
    askIdentity = false;
    unanswered = 0;
    if (! settled)
    {
        settle();
        found = true;
    }
    else if (other && hasSound) wholeNeeded = true;
}

/** Compares what the synth holds with what was sent. Sending again waits longer each time: whatever keeps the synth
    busy has to end first. */
void Engine::checkArrived (const juce::MidiMessage& m)
{
    if (! isWholeSound (m, editBuffer))
    {
        ++unanswered;
        return;
    }
    unanswered = 0;
    bool whole = true;
    // The synth turns portamento off when a whole patch arrives.
    for (int i = 0; i < patchSize; ++i) whole = whole && (soundIn (m)[i] == sent[i] || i == defs[portamento].offset);
    if (whole) failures = 0;
    else if (++failures <= mostFailures)
    {
        retryAt = now() + juce::jmin (500.0, settleMs * (1 << juce::jmin (6, failures)));
        wholeNeeded = true;
    }
}

void Engine::setReceiver (std::function<void (const juce::MidiMessage&)> f)
{
    const juce::ScopedLock sl (receiverLock);
    receiver = std::move (f);
}

void Engine::setTrackListener (std::function<void (const juce::MidiMessage&)> f)
{
    const juce::ScopedLock sl (receiverLock);
    trackListener = std::move (f);
}

// ---- From the window -----------------------------------------------------------------------

void Engine::sendFromWindow (const juce::MidiMessage& m)
{
    const juce::ScopedLock sl (lock);
    if (output) (m.isSysEx() ? fromWindow : keysFromWindow).push_back (m);
}

void Engine::windowClosed()
{
    const juce::ScopedLock sl (lock);
    sendEndings (windowHeld);
}

// ---- Sending -------------------------------------------------------------------------------

void Engine::run()
{
    while (! threadShouldExit())
    {
        {
            const juce::ScopedLock sl (lock);
            if (settled) sendWaiting();
            else
            {
                track.clear();
                if (output && busyUntil <= now() && now() >= answerDue) sendForWindow();
            }
        }
        wait (1);
    }
}

void Engine::send (const juce::MidiMessage& m)
{
    if (! output) return;
    output->sendMessageNow (m);
    busyUntil = juce::jmax (now(), busyUntil) + m.getRawDataSize() * msPerByte + (m.isSysEx() ? pauseAfterSysEx : 0);
}

void Engine::sendTrack (const juce::MidiMessage& m)
{
    send (m);
    trackHeld.sent (m);
    lastNote = juce::jmax (now(), busyUntil);
    const juce::ScopedLock sl (receiverLock);
    if (trackListener) trackListener (m);
}

void Engine::sendEndings (HeldNotes& held)
{
    for (const auto& m : held.endings())
        if (&held == &trackHeld) sendTrack (m);
        else send (m);
    held.clear();
}

void Engine::sendWaiting()
{
    if (track.takeRelease()) sendEndings (trackHeld);
    sendNotes();
    if (busyUntil - now() >= cableAhead) return;
    // Controllers take turns with the rest, so that dense ones do not hold up the settings.
    moveWentLast = ! moveWentLast && sendMove();
    if (moveWentLast || now() < answerDue) return;
    if (asked != Asked::nothing) answerOverdue();
    sendNext();
}

void Engine::sendNotes()
{
    const auto cableFull = [this] { return busyUntil - now() > cableAheadOfNotes; };
    for (const auto* e = track.nextNote (now()); e != nullptr && ! cableFull(); e = track.nextNote (now()))
    {
        counts.worstNoteWait = juce::jmax (counts.worstNoteWait.load(), juce::jmax (now(), busyUntil) - e->at);
        sendTrack (e->message());
        ++counts.notes;
        track.popNote();
    }
    while (! keysFromWindow.empty() && ! cableFull())
    {
        send (keysFromWindow.front());
        lastNote = juce::jmax (now(), busyUntil);
        windowHeld.sent (keysFromWindow.front());
        keysFromWindow.pop_front();
    }
}

bool Engine::sendMove()
{
    const auto e = track.nextMove (now());
    if (e) sendTrack (e->message());
    return e.has_value();
}

/** Sends the most urgent thing that is not a note. */
void Engine::sendNext()
{
    if (sendCheck()) return;
    if (std::exchange (askIdentity, false)) return ask (juce::MidiMessage::createSysExMessage (inquiry, sizeof inquiry), Asked::identity, identityTimeout);
    // A sound just opened or chosen goes first, so that the window reads that one and not the one before.
    if (failures == 0 && sendWhole()) return;
    if (sendForWindow()) return;
    if (! hasSound)
    {
        if (! isQuiet()) return;
        askIdentity = ! idKnown;
        return ask (message (deviceId, requestEditBuffer, nullptr, 0), Asked::sound, answerTimeout);
    }
    if (! sendWhole()) sendNextSetting();
}

void Engine::ask (const juce::MidiMessage& m, Asked by, double timeout)
{
    asked = by;
    answerCommand = answerTo (m);
    askedAt = now();
    answerDue = askedAt + timeout;
    send (m);
}

void Engine::answerOverdue()
{
    if (std::exchange (asked, Asked::nothing) != Asked::check) return;
    ++unanswered;
    // Its ID may have been changed on the synth.
    askIdentity = true;
}

bool Engine::isQuiet() const { return ! trackHeld.anyNote() && ! windowHeld.anyNote() && now() - lastNote > quietMs; }

/** Reads a whole sound back once the synth has had time to take it and no notes are playing. True while it waits only for
    the synth: during notes everything else goes on. */
bool Engine::sendCheck()
{
    if (! checkAt || ! isQuiet()) return false;
    if (now() < *checkAt) return true;
    checkAt.reset();
    ask (message (deviceId, requestEditBuffer, nullptr, 0), Asked::check, answerTimeout);
    return true;
}

/** Sends the whole sound in a pause between notes. True while it waits for one. */
bool Engine::sendWhole()
{
    if (! wholeNeeded || ! hasSound || now() < retryAt) return false;
    if (! heldSince) heldSince = now();
    if (now() - lastNote <= settleMs && now() - *heldSince <= longestHold) return true;
    heldSince.reset();
    wholeNeeded = false;
    wholeSentAt = now();
    for (size_t i = 0; i < defs.size(); ++i)
        if (dirty[i].exchange (false)) sentAt[i] = wholeSentAt;
    updatePatch();
    std::copy (std::begin (patch), std::end (patch), sent);
    uint8_t body[2 + patchSize] {};
    std::copy (std::begin (patch), std::end (patch), body + 2);
    send (message (deviceId, editBuffer, body, sizeof body));
    // With a second copy on the same synth the answer may be the other's sound, and both would go on sending.
    if (unanswered < mostUnanswered && ! sharesSynth()) checkAt = busyUntil + settleMs;
    // The synth turns portamento off when a whole patch arrives.
    portamentoDue = wanted[portamento] != 0;
    return true;
}

/** The synth is to hold this setting when the sound sent before it is read back. */
void Engine::expectSetting (const uint8_t* body, bool pair)
{
    const int offset = body[0];
    if (pair) sent[offset] = body[1];
    sent[offset + (pair ? 1 : 0)] = body[2];
}

/** Sends the byte or pair of bytes at this offset, with the plugin's own values for every setting in it. */
void Engine::sendSetting (int offset)
{
    bool pair = false;
    for (size_t i = 0; i < defs.size(); ++i)
    {
        if (defs[i].offset != offset) continue;
        pair = defs[i].kind != Kind::field;
        if (! defs[i].needsWholePatch && dirty[i].exchange (false)) sentAt[i] = now();
    }
    updatePatch();
    const uint8_t body[] { (uint8_t) offset, pair ? patch[offset] : (uint8_t) 0, pair ? patch[offset + 1] : patch[offset] };
    expectSetting (body, pair);
    send (message (deviceId, setting, body, sizeof body));
}

bool Engine::sendNextSetting()
{
    if (std::exchange (portamentoDue, false))
    {
        sendSetting (defs[portamento].offset);
        return true;
    }
    for (size_t n = 0; n < defs.size(); ++n)
    {
        const auto i = (nextDirty + n) % defs.size();
        if (! dirty[i]) continue;
        if (defs[i].needsWholePatch)
        {
            wholeNeeded = true;
            continue;
        }
        sendSetting (defs[i].offset);
        nextDirty = i + 1;
        return true;
    }
    return false;
}

bool Engine::sendForWindow()
{
    if (fromWindow.empty()) return false;
    const auto m = fromWindow.front();
    fromWindow.pop_front();
    const int command = commandOf (m);
    if (hasSound && isWholeSound (m, editBuffer) && isPluginSound (soundIn (m)))
    {
        // Sent by the engine, which waits for a pause between notes and checks that it arrived.
        failures = 0;
        retryAt = 0;
        wholeNeeded = true;
        return true;
    }
    if (hasSound && command == setting && m.getSysExDataSize() == headerSize + 3)
    {
        // Several settings share this byte, and the window may not have seen the host move the others yet.
        const int offset = bodyOf (m)[0];
        if (std::any_of (defs.begin(), defs.end(), [offset] (auto& d) { return d.offset == offset && d.kind == Kind::field; }))
        {
            sendSetting (offset);
            return true;
        }
        if (offset + 1 < patchSize) expectSetting (bodyOf (m), true);
    }
    // The synth holds another sound after these.
    if (command == requestPatch || command == editBuffer) checkAt.reset();
    if (command == requestEditBuffer || command == requestPatch)
    {
        windowReadAt = now();
        windowReadWorking = command == requestEditBuffer;
    }
    if (answerTo (m)) ask (m, Asked::forWindow, answerTimeout);
    else send (m);
    return true;
}
