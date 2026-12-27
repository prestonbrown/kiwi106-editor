// Tests of the plugin without its window: Engine, Processor and WindowFeed against a made-up synth on virtual MIDI ports.
//   PluginTest            runs every case, several at a time, and exits with 1 when one fails
//   PluginTest <case>     runs one
// Every process has port names and a settings folder of its own, so runs do not disturb each other or the real settings.
#include "WindowSide.h"
#include "Files.h"
#include <cstdlib>
#include <thread>

using namespace juce;

// ---- Counting allocations --------------------------------------------------------------------

// Volatile, as compilers take it for granted that allocating changes no variable.
static thread_local volatile int allocations = 0;
extern "C" void* __real_malloc (size_t);
extern "C" void* __wrap_malloc (size_t);
extern "C" void* __wrap_malloc (size_t n)
{
    allocations = allocations + 1;
    return __real_malloc (n);
}
void* operator new (size_t n)
{
    allocations = allocations + 1;
    if (auto* p = __real_malloc (jmax ((size_t) 1, n))) return p;
    std::abort();
}
void operator delete (void* p) noexcept { std::free (p); }
void operator delete (void* p, size_t) noexcept { std::free (p); }

// ---- Tools -----------------------------------------------------------------------------------

static int failures = 0;

static void expect (bool ok, const String& what)
{
    if (ok) return;
    ++failures;
    std::cout << "  not so: " << what << std::endl;
}
template <typename A, typename B>
static void expectSame (const A& got, const B& wanted, const String& what)
{
    expect (got == wanted, what + " is " + String (got) + ", should be " + String (wanted));
}

static double now() { return Time::getMillisecondCounterHiRes(); }
static void pump (int ms) { MessageManager::getInstance()->runDispatchLoopUntil (ms); }
static bool waitFor (const std::function<bool()>& ready, int ms = 6000)
{
    for (const double end = now() + ms; now() < end; pump (5))
        if (ready()) return true;
    return ready();
}

static const String prefix = "KiwiTest" + String ((int64) getpid());

/** The settings file the plugin reads, opened afresh. */
struct Preferences : ApplicationProperties
{
    Preferences()
    {
        PropertiesFile::Options o;
        o.applicationName = "Kiwi-106 plugin";
        o.folderName = "Kiwi-106 Editor";
        o.filenameSuffix = ".settings";
        setStorageParameters (o);
    }
};
static void rememberPorts (const MadeUpSynth& s)
{
    Preferences p;
    p.getUserSettings()->setValue ("input", s.outName);
    p.getUserSettings()->setValue ("output", s.inName);
    p.saveIfNeeded();
}
static String rememberedOutput() { return Preferences().getUserSettings()->getValue ("output"); }

static std::unique_ptr<Processor> makePlugin()
{
    auto p = std::make_unique<Processor>();
    p->setRateAndBufferSizeDetails (48000, 256);
    p->prepareToPlay (48000, 256);
    return p;
}
static MemoryBlock song (const Sound& s)
{
    ValueTree t ("kiwi106");
    t.setProperty ("version", 1, nullptr);
    t.setProperty ("sound", MemoryBlock (s.data(), s.size()).toBase64Encoding(), nullptr);
    MemoryBlock b;
    MemoryOutputStream out (b, false);
    t.writeToStream (out);
    return b;
}
static void openSong (Processor& p, const Sound& s)
{
    const auto b = song (s);
    p.setStateInformation (b.getData(), (int) b.getSize());
}
/** What the host would save now. */
static Sound saved (Processor& p)
{
    MemoryBlock state, bytes;
    p.getStateInformation (state);
    bytes.fromBase64Encoding (ValueTree::readFromData (state.getData(), state.getSize())["sound"].toString());
    Sound s {};
    if (bytes.getSize() == s.size()) std::copy_n (static_cast<const uint8*> (bytes.getData()), s.size(), s.begin());
    return s;
}
static AudioProcessorParameter& setting (Processor& p, const String& id)
{
    for (size_t i = 0; i < patchParams().size(); ++i)
        if (id == patchParams()[i].id) return *p.getParameters()[(int) i];
    std::cout << "no setting " << id << std::endl;
    std::exit (2);
}
static void automate (Processor& p, const String& id, float value) { setting (p, id).setValue (value); }
static int cutoffSeenByHost (Processor& p) { return roundToInt (setting (p, "vcfCutoff").getValue() * 4095); }
static void block (Processor& p, const std::vector<MidiMessage>& ms, bool bypassed = false)
{
    AudioBuffer<float> audio (2, 256);
    MidiBuffer midi;
    int i = 0;
    for (const auto& m : ms) midi.addEvent (m, i++ % 256);
    if (bypassed) p.processBlockBypassed (audio, midi);
    else p.processBlock (audio, midi);
}
static MidiMessage on (int n, int channel = 1) { return MidiMessage::noteOn (channel, n, (uint8) 100); }
static MidiMessage off (int n, int channel = 1) { return MidiMessage::noteOff (channel, n); }
static MidiMessage cutoffMessage (int v) { return kiwiMessage (0, 0x0e, { cutoffOffset, (uint8) (v >> 7), (uint8) (v & 127) }); }
static const MidiMessage readWorking = kiwiMessage (0, 3, {}), loadFirstPatch = kiwiMessage (0, 5, { 0, 0 });

/** The moves by hand the host hears of. It switches a setting's automation off for one. */
struct Moves : AudioProcessorListener
{
    explicit Moves (Processor& owner) : p (owner) { p.addListener (this); }
    ~Moves() override { p.removeListener (this); }
    void audioProcessorParameterChanged (AudioProcessor*, int, float) override {}
    void audioProcessorChanged (AudioProcessor*, const ChangeDetails&) override {}
    void audioProcessorParameterChangeGestureBegin (AudioProcessor*, int i) override { moved.add (patchParams()[(size_t) i].id); }
    String all() const { return moved.isEmpty() ? "none" : moved.joinIntoString (" "); }
    Processor& p;
    StringArray moved;
};

/** One synth, on the ports the plugin remembers. */
struct Desk
{
    Desk()
    {
        synth.change ([] (auto& s)
        {
            s.working = makeSound ("PRECIOUS UNSAVED", 1234);
            s.stored = makeSound ("STORED PATCH", 500);
        });
        rememberPorts (synth);
    }
    bool hears (int note) const { return synth.look().held.count ({ 1, note }) > 0; }
    bool isSilent() const { return synth.look().held.empty(); }
    String name() const { return nameOf (synth.look().working); }
    int cutoff() const { return cutoffOf (synth.look().working); }
    MadeUpSynth synth { prefix };
};
/** The plugin has connected and taken the synth's sound, and nothing is on its way any more. */
static bool isReady (Processor& p)
{
    const bool ready = waitFor ([&] { return nameOf (saved (p)) == "PRECIOUS UNSAVED"; });
    pump (250);
    return ready;
}
/** Reads a sound the way the window does, and shows it. */
static Sound readInWindow (Window& w, const MidiMessage& request)
{
    w.dumps();
    w.send (request);
    std::vector<Sound> got;
    expect (waitFor ([&] { got = w.dumps(); return ! got.empty(); }), "the window gets the answer to its request");
    if (got.empty()) return {};
    w.show (got.back(), true);
    return got.back();
}

// ---- The plugin's sound ------------------------------------------------------------------------

static void loadedPatch()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    Moves moves (*p);
    readInWindow (w, loadFirstPatch);
    pump (400);
    expectSame (nameOf (saved (*p)), "STORED PATCH", "the song's sound after loading a patch");
    expectSame (cutoffSeenByHost (*p), 500, "the host's cutoff after loading a patch");
    expectSame (moves.all(), "none", "moves by hand");
    automate (*p, "arpEnable", 1);
    expect (waitFor ([&] { return desk.synth.look().working[96] & 1; }), "the arp goes on");
    expectSame (desk.name(), "STORED PATCH", "the synth's sound after an automated switch");
    expectSame (desk.cutoff(), 500, "the synth's cutoff after an automated switch");
}

static void patchReadForNames()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    w.send (loadFirstPatch);
    expect (waitFor ([&] { return ! w.dumps().empty(); }), "the window gets the patch");
    pump (200);
    expectSame (nameOf (saved (*p)), "PRECIOUS UNSAVED", "the song's sound after a patch was read for its name");
}

static void importedSound()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    Moves moves (*p);
    const auto import = makeSound ("IMPORT", 321);
    w.show (import, false);
    w.send (kiwiMessage (0, 4, soundBody (import)));
    expect (waitFor ([&] { return desk.name() == "IMPORT"; }), "the import reaches the synth");
    pump (300);
    expectSame (nameOf (saved (*p)), "IMPORT", "the song's sound");
    expectSame (cutoffSeenByHost (*p), 321, "the host's cutoff");
    expectSame (moves.all(), "none", "moves by hand");
}

static void windowReadsDuringAutomation()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    Moves moves (*p);
    std::atomic<bool> stop { false };
    std::atomic<int> last { 0 };
    std::thread automation ([&]
    {
        for (int v = 1300; ! stop; v += 5)
        {
            automate (*p, "vcfCutoff", (float) v / 4095);
            last = v;
            std::this_thread::sleep_for (std::chrono::milliseconds (5));
        }
    });
    pump (300);
    int backward = 0;
    for (int i = 0; i < 5; ++i)
    {
        const auto old = readInWindow (w, readWorking);
        if (p->engine.value (int (setting (*p, "vcfCutoff").getParameterIndex())) <= cutoffOf (old)) ++backward;
        pump (150);
    }
    stop = true;
    automation.join();
    pump (400);
    expectSame (backward, 0, "reads that put an automated setting back");
    expectSame (moves.all(), "none", "moves by hand");
    expectSame (desk.cutoff(), last.load(), "the synth's cutoff at the end");
}

static void automationWithNoAnswer()
{
    Desk desk;
    desk.synth.change ([] (auto& s) { s.silent = true; });
    auto p = makePlugin();
    expect (waitFor ([&] { return p->engine.isOpen(); }), "the plugin opens its ports");
    pump (1500);
    for (const char* id : { "arpEnable", "seqEnable", "patternEnable", "hold" }) automate (*p, id, 1);
    automate (*p, "vcfCutoff", 2000.0f / 4095);
    block (*p, { on (60) });
    pump (3000);
    expectSame (desk.name(), "PRECIOUS UNSAVED", "the working sound");
    expectSame (desk.cutoff(), 1234, "its cutoff");
    expect (desk.hears (60), "notes are played");
    // Moved before the sound was known, so newer than the sound that now comes.
    desk.synth.change ([] (auto& s) { s.silent = false; });
    block (*p, { off (60) });
    expect (waitFor ([&] { return (desk.synth.look().working[96] & 15) == 15 && desk.cutoff() == 2000; }), "the automated settings arrive once the sound is known");
    expectSame (desk.name(), "PRECIOUS UNSAVED", "the working sound then");
}

static void songBeforeTheAnswer()
{
    Desk desk;
    desk.synth.change ([] (auto& s) { s.answerDelay = 80; });
    auto p = makePlugin();
    Moves moves (*p);
    expect (waitFor ([&] { return desk.synth.look().count (3) > 0; }), "the plugin asks for the sound");
    openSong (*p, makeSound ("SONG", 777));
    expect (waitFor ([&] { return desk.name() == "SONG"; }), "the song's sound reaches the synth");
    pump (500);
    expectSame (nameOf (saved (*p)), "SONG", "the plugin's sound");
    expectSame (desk.name(), "SONG", "the synth's sound");
    expectSame (moves.all(), "none", "moves by hand");
}

static void songBeforeTheWindowReads()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    // One request is on its way as the song is opened, and one follows.
    w.send (readWorking);
    pump (10);
    openSong (*p, makeSound ("SONG", 777));
    expect (waitFor ([&] { return ! w.dumps().empty(); }), "the older answer comes");
    w.show (makeSound ("PRECIOUS UNSAVED", 1234), true);
    expectSame (nameOf (saved (*p)), "SONG", "the plugin's sound after the older answer");
    expect (w.hostSound().has_value(), "the window is given the song's sound in its place");
    expectSame (nameOf (readInWindow (w, readWorking)), "SONG", "what the window reads next");
}

static void songReachesTheWindow()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    w.hostSound();
    openSong (*p, makeSound ("OTHER SONG", 777));
    const auto shown = w.hostSound();
    expect (shown.has_value(), "the window is told of the song's sound");
    if (shown) expectSame (nameOf (*shown), "OTHER SONG", "its name");
    if (shown) expectSame (cutoffOf (*shown), 777, "its cutoff");
    expect (! w.hostSound().has_value(), "it is told once");
}

/** Notes going out while the synth answers can cut the answer short. */
static void noQuestionsDuringNotes()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    const auto asked = [&] { return desk.synth.look().count (3); };
    const int before = asked();
    for (int i = 0; i < 24; ++i)
    {
        block (*p, { on (60) });
        if (i % 6 == 2) automate (*p, "arpEnable", i % 12 == 2 ? 1.0f : 0.0f);
        // As if the last whole sound had come in damaged.
        if (i == 23) desk.synth.change ([] (auto& s) { s.working = makeSound ("DAMAGED", 77); });
        automate (*p, "vcfResonance", (float) i / 24);
        pump (60);
        block (*p, { off (60) });
        pump (40);
    }
    expectSame (desk.synth.look().count (4), 4, "whole sounds sent during the notes");
    expectSame (asked(), before, "sounds asked for during the notes");
    block (*p, { on (61) });
    pump (1500);
    expectSame (asked(), before, "sounds asked for during a held note");
    block (*p, { off (61) });
    expect (waitFor ([&] { return desk.name() == "PRECIOUS UNSAVED"; }), "the sound is checked and sent again after the notes");
    pump (1500);
    expect (asked() > before, "the sound was asked for after the notes");
    expect (saved (*p) == desk.synth.look().working, "the synth holds the song's sound");
}

static void pauseBetweenSettings()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    const auto settings = [&] { return desk.synth.look().count (14); };
    const int before = settings();
    const double start = Time::getMillisecondCounterHiRes();
    for (int i = 0; Time::getMillisecondCounterHiRes() - start < 1000; ++i)
    {
        automate (*p, "vcfResonance", (float) (i % 100) / 100);
        automate (*p, "vcfCutoff", (float) (i % 90) / 90);
        pump (2);
    }
    // Each takes 3.84 ms on the cable, and must be followed by at least 1.5 ms of nothing.
    const double most = (Time::getMillisecondCounterHiRes() - start) / (3.84 + 1.5);
    const int sent = settings() - before;
    expect (sent > 60 && sent < most, String (sent) + " settings sent, at most " + String (most, 0) + " leave the synth its pauses");
}

static void damagedSong()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    auto bad = makeSound ("BAD", 777);
    bad[110] = 0xf7;
    bad[111] = 0xc0;
    openSong (*p, bad);
    pump (500);
    expectSame (desk.synth.look().badBytes, 0, "bytes over 127 sent");
    expectSame (desk.synth.look().count (4), 0, "sounds sent, whole or cut short by such a byte");
    expectSame (nameOf (saved (*p)), "PRECIOUS UNSAVED", "the plugin's sound");
    expectSame (desk.name(), "PRECIOUS UNSAVED", "the synth's sound");
}

static void twoCopies()
{
    Desk desk;
    auto a = makePlugin(), b = makePlugin();
    Moves movesA (*a), movesB (*b);
    openSong (*a, makeSound ("SONG A", 1000));
    openSong (*b, makeSound ("SONG B", 2000));
    pump (3000);
    Window w (*b);
    readInWindow (w, readWorking);
    pump (300);
    expectSame (nameOf (saved (*a)), "SONG A", "the first copy's sound");
    expectSame (cutoffSeenByHost (*a), 1000, "the first copy's cutoff");
    expectSame (movesA.all() + "/" + movesB.all(), "none/none", "moves by hand");
    const int wholes = desk.synth.look().count (4);
    pump (1500);
    expectSame (desk.synth.look().count (4), wholes, "whole sounds sent once both have settled");
}

static void otherDeviceId()
{
    Desk desk;
    desk.synth.change ([] (auto& s) { s.id = 4; });
    auto p = makePlugin();
    openSong (*p, makeSound ("SONG", 777));
    expect (waitFor ([&] { return desk.name() == "SONG"; }), "the song's sound reaches a synth with ID 5");
}

// ---- Moves -------------------------------------------------------------------------------------

static void moveInWindow()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    Moves moves (*p);
    // The sequence gives a step another cutoff than the sound's.
    w.send (cutoffMessage (3000));
    expect (waitFor ([&] { return desk.cutoff() == 3000; }), "a step's value reaches the synth");
    pump (100);
    expectSame (moves.all(), "none", "moves by hand after a step's value");
    expectSame (cutoffOf (saved (*p)), 1234, "the song's cutoff after a step's value");
    w.move ("vcfCutoff", 2000, cutoffMessage (2000));
    expect (waitFor ([&] { return desk.cutoff() == 2000; }), "the move reaches the synth");
    pump (100);
    expectSame (moves.all(), "vcfCutoff", "moves by hand after a move");
    expectSame (cutoffOf (saved (*p)), 2000, "the song's cutoff after a move");
}

static void moveBesideAutomation()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    automate (*p, "dcoPulse", 1);
    expect (waitFor ([&] { return desk.synth.look().working[20] & 8; }), "the automated switch arrives");
    // The window turns the saw off, with the pulse in the same byte still off.
    const auto byte = (uint8) (makeSound ("", 0)[20] & ~(4 | 8));
    w.move ("dcoSaw", 0, kiwiMessage (0, 0x0e, { 20, 0, byte }));
    expect (waitFor ([&] { return ! (desk.synth.look().working[20] & 4); }), "the move arrives");
    expect (desk.synth.look().working[20] & 8, "the automated switch stays on");
}

/** Sends each value the plugin reports back to it `lag` ms later, as hosts with large buffers do. */
struct Echo : AudioProcessorListener
{
    Echo (Processor& owner, double lagMs) : p (owner), lag (lagMs) { p.addListener (this); }
    ~Echo() override { p.removeListener (this); }
    void audioProcessorParameterChanged (AudioProcessor*, int i, float v) override
    {
        if (! echoing && i == setting (p, "vcfCutoff").getParameterIndex()) waiting.push_back ({ now(), v });
    }
    void audioProcessorChanged (AudioProcessor*, const ChangeDetails&) override {}
    void run()
    {
        while (! waiting.empty() && now() - waiting.front().first >= lag)
        {
            const float v = waiting.front().second;
            waiting.pop_front();
            echoing = true;
            if (setting (p, "vcfCutoff").getValue() != v) setting (p, "vcfCutoff").setValueNotifyingHost (v);
            echoing = false;
        }
    }
    Processor& p;
    const double lag;
    std::deque<std::pair<double, float>> waiting;
    bool echoing = false;
};

static void lateEchoes()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    Echo echo (*p, 90);
    int last = 0;
    for (const double start = now(); now() - start < 1000;)
    {
        last = 1300 + (int) (now() - start);
        w.move ("vcfCutoff", last, cutoffMessage (last));
        for (const double z = now(); now() - z < 12; pump (1)) echo.run();
    }
    for (const double z = now(); now() - z < 600; pump (1)) echo.run();
    const auto cutoffs = desk.synth.look().cutoffs;
    int backward = 0;
    for (size_t i = 1; i < cutoffs.size(); ++i) backward += cutoffs[i] < cutoffs[i - 1];
    expect (cutoffs.size() > 40, "the drag reaches the synth");
    expectSame (backward, 0, "steps back during a drag upward");
    expectSame (desk.cutoff(), last, "the synth's cutoff at the end");
    expectSame (cutoffSeenByHost (*p), last, "the host's cutoff at the end");
    // Automation after the move is the host's again.
    automate (*p, "vcfCutoff", 1301.0f / 4095);
    expect (waitFor ([&] { return desk.cutoff() == 1301; }), "automation after the move arrives");
}

static void automationWhileTheWindowIsHidden()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    w.hostSettings();
    for (int v = 100; v <= 900; v += 100)
    {
        automate (*p, "vcfCutoff", (float) v / 4095);
        pump (20);
        w.passWithoutSettings();
    }
    expectSame (w.hostSettings()["vcfCutoff"], 900, "the cutoff the window hears of when it is back");
}

// ---- Notes -------------------------------------------------------------------------------------

static void bypass()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    block (*p, { on (60), on (64, 3), MidiMessage::controllerEvent (1, 64, 127) });
    expect (waitFor ([&] { return desk.hears (60); }), "the note sounds");
    pump (50);
    block (*p, { off (60) }, true);
    expect (waitFor ([&] { return desk.isSilent(); }, 1000), "bypass ends the notes on every channel");
    expectSame (desk.synth.look().controllers.back(), 64 << 8, "the last controller, the pedal let go");
    block (*p, { on (62), MidiMessage::controllerEvent (1, 64, 127) });
    expect (waitFor ([&] { return desk.hears (62); }), "notes play again after it");
    expect (waitFor ([&] { return desk.synth.look().controllers.back() == (64 << 8 | 127); }), "and the pedal works again");
}

static void stopped()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    const std::pair<const char*, std::function<void()>> ways[] {
        { "reset", [&] { p->reset(); } },
        { "releaseResources", [&] { p->releaseResources(); } },
        { "rendering a file", [&] { p->setNonRealtime (true); block (*p, {}); p->setNonRealtime (false); } },
    };
    for (const auto& [name, stop] : ways)
    {
        block (*p, { on (60) });
        expect (waitFor ([&] { return desk.hears (60); }), "the note sounds");
        stop();
        expect (waitFor ([&] { return desk.isSilent(); }, 1000), String (name) + " ends the note");
    }
}

static void removed()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    block (*p, { on (60) });
    expect (waitFor ([&] { return desk.hears (60); }), "the note sounds");
    p.reset();
    expect (waitFor ([&] { return desk.isSilent(); }, 1000), "removing the plugin ends the note");
}

static void cablePulled()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    block (*p, { on (60) });
    expect (waitFor ([&] { return desk.hears (60); }), "the note sounds");
    desk.synth.pullCable();
    expect (waitFor ([&] { return ! p->engine.isOpen(); }), "the plugin notices");
    block (*p, { off (60) });
    desk.synth.plugIn();
    expect (waitFor ([&] { return p->engine.isOpen(); }), "the plugin connects again");
    expect (waitFor ([&] { return desk.isSilent(); }, 1000), "the note ends then");
}

static void storeWhileClosed()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    const auto store = kiwiMessage (0, 6, soundBody (makeSound ("STORE ME", 1)));
    // One waits behind an unanswered request as the cable goes, one comes after.
    desk.synth.change ([] (auto& s) { s.silent = true; });
    w.send (readWorking);
    pump (30);
    w.send (store);
    p->engine.close();
    w.send (store);
    expect (! p->engine.isOpen(), "the ports are closed");
    desk.synth.change ([] (auto& s) { s.silent = false; });
    expect (waitFor ([&] { return p->engine.isOpen(); }), "the plugin connects again");
    pump (1500);
    expectSame (desk.synth.look().stores, 0, "patches stored after connecting again");
}

static void denseControllers()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    const double start = now();
    bool down = false;
    int key = 40, notes = 0;
    for (int b = 0; now() - start < 3000; ++b)
    {
        std::vector<MidiMessage> ms;
        const int v = b * 3 & 127;
        for (int k = 0; k < 2; ++k)
            for (const auto& m : { MidiMessage::pitchWheel (1, v << 7), MidiMessage::controllerEvent (1, 1, v), MidiMessage::controllerEvent (1, 11, v), MidiMessage::channelPressureChange (1, v) }) ms.push_back (m);
        if (b % 12 == 0)
        {
            down = ! down;
            if (down) key = 40 + (key + 7) % 40;
            for (int n = 0; n < 4; ++n) ms.push_back (down ? on (key + n) : off (key + n));
            if (down) notes += 4;
        }
        block (*p, ms);
        while (now() - start < b * 256 / 48.0) std::this_thread::sleep_for (std::chrono::microseconds (300));
    }
    block (*p, { off (key), off (key + 1), off (key + 2), off (key + 3), MidiMessage::pitchWheel (1, 8192), MidiMessage::controllerEvent (1, 1, 5) });
    expect (waitFor ([&] { return desk.isSilent(); }, 3000), "no note hangs");
    pump (100);
    expectSame (desk.synth.look().notes, notes, "notes played");
    expect (p->engine.counts.worstNoteWait < 60, "a note waited " + String (p->engine.counts.worstNoteWait.load(), 1) + " ms for the controllers");
    expectSame (desk.synth.look().bend, 8192, "the bend at the end");
}

static void noRoomForNotes()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    std::vector<MidiMessage> ons, offs;
    for (int i = 0; i < 1500; ++i) ons.push_back (on (i % 128, 1 + i / 128 % 12));
    for (int i = 0; i < 1500; ++i) offs.push_back (off (i % 128, 1 + i / 128 % 12));
    block (*p, { on (60) });
    expect (waitFor ([&] { return desk.hears (60); }), "the note sounds");
    block (*p, ons);
    block (*p, offs);
    pump (6000);
    expect (desk.isSilent(), "no note hangs");
}

static void windowKeyHeld()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    {
        Window w (*p);
        w.send (on (60));
        expect (waitFor ([&] { return desk.hears (60); }), "the note sounds");
    }
    expect (waitFor ([&] { return desk.isSilent(); }, 1000), "closing the window ends it");
}

static void noAllocation()
{
    Desk desk;
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    AudioBuffer<float> audio (2, 256);
    MidiBuffer midi;
    midi.addEvent (kiwiMessage (0, 4, soundBody (makeSound ("SYSEX", 1))), 0);
    for (const auto& m : { on (60), off (60), MidiMessage::pitchWheel (1, 5), MidiMessage::controllerEvent (1, 64, 127) }) midi.addEvent (m, 1);
    auto& cutoff = setting (*p, "vcfCutoff");
    allocations = 0;
    const std::vector<int> one (100);
    const int counted = allocations;
    allocations = 0;
    p->processBlock (audio, midi);
    cutoff.setValue (0.5f);
    p->processBlockBypassed (audio, midi);
    const int made = allocations;
    expectSame (counted, 1, "allocations the test sees when there is one");
    expectSame (made, 0, "allocations on the audio thread");
}

// ---- Ports -------------------------------------------------------------------------------------

static void failedSearch()
{
    Desk desk;
    MadeUpSynth other (prefix + " other");
    other.change ([] (auto& s) { s.silent = true; });
    auto p = makePlugin();
    openSong (*p, makeSound ("SONG", 777));
    expect (waitFor ([&] { return desk.name() == "SONG"; }), "the song's sound reaches the synth");
    Window w (*p);
    block (*p, { on (60) });
    expect (waitFor ([&] { return desk.hears (60); }), "the note sounds");
    expect (w.tryPorts (other.outName, other.inName), "the other ports open");
    expect (waitFor ([&] { return desk.isSilent(); }, 1000), "changing ports ends the note");
    w.send (inquiryMessage());
    for (int i = 0; i < 16; ++i)
    {
        block (*p, { on (70), off (70) });
        pump (50);
    }
    w.stopTrying();
    pump (1500);
    expectSame (other.look().notes, 0, "notes sent to ports where no Kiwi-106 answered");
    expectSame ((int) other.look().commands.size(), 0, "Kiwi-106 messages sent there");
    expectSame (p->engine.outputName(), desk.synth.inName, "the port afterward");
    expect (p->engine.isOpen(), "it is open");
    expectSame (rememberedOutput(), desk.synth.inName, "the remembered port");
}

static void abandonedSearch()
{
    Desk desk;
    MadeUpSynth other (prefix + " other");
    other.change ([] (auto& s) { s.silent = true; });
    auto p = makePlugin();
    expect (isReady (*p), "the plugin takes the synth's sound");
    Window w (*p);
    expect (w.tryPorts (other.outName, other.inName), "the other ports open");
    expect (waitFor ([&] { return p->engine.isOpen() && p->engine.outputName() == desk.synth.inName; }), "the plugin goes back to its own ports by itself");
}

static void foundPorts()
{
    Desk desk;
    MadeUpSynth other (prefix + " other");
    other.change ([] (auto& s) { s.working = makeSound ("OTHER SYNTH", 42); });
    auto p = makePlugin();
    openSong (*p, makeSound ("SONG", 777));
    expect (waitFor ([&] { return desk.name() == "SONG"; }), "the song's sound reaches the synth");
    Window w (*p);
    expect (w.tryPorts (other.outName, other.inName), "the other ports open");
    w.send (inquiryMessage());
    expect (waitFor ([&] { return nameOf (other.look().working) == "SONG"; }), "the song's sound goes to the synth that answered");
    expect (waitFor ([&] { return rememberedOutput() == other.inName; }), "its port is remembered");
    w.stopTrying();
    pump (1200);
    expectSame (p->engine.outputName(), other.inName, "the port afterward");
}

/** AddressSanitizer reports a write to a plugin that is gone. */
static void removedUnderDumps()
{
    Desk desk;
    std::atomic<bool> stop { false };
    std::thread flood ([&]
    {
        for (int k = 0; ! stop; ++k)
        {
            desk.synth.blurt (makeSound ("FLOOD", k * 97 & 4095));
            std::this_thread::sleep_for (std::chrono::microseconds (500));
        }
    });
    for (int i = 0; i < 25; ++i)
    {
        auto p = makePlugin();
        pump (120);
    }
    stop = true;
    flood.join();
}

static void savedFiles()
{
    const TemporaryFile folder;
    folder.getFile().createDirectory();
    const auto file = folder.getFile().getChildFile ("backup.syx");
    expectSame (writeWhole (file, MemoryBlock ("abc", 3)), "", "the error of a good save");
    expectSame (file.loadFileAsString(), "abc", "the file");
    expect (writeWhole (folder.getFile().getChildFile ("missing/backup.syx"), MemoryBlock ("abc", 3)).isNotEmpty(), "a missing folder is reported");
    expect (writeWhole (folder.getFile(), MemoryBlock ("abc", 3)).isNotEmpty(), "a folder is reported");
    expectSame (withKindOf (folder.getFile().getChildFile ("mine"), "backup.syx").getFileName(), "mine.syx", "a name without its ending");
    expect (withKindOf (folder.getFile().getChildFile ("backup"), "backup.syx") != file, "a file the dialog did not ask about is not replaced");
    folder.getFile().deleteRecursively();
}

// ---- Running -----------------------------------------------------------------------------------

struct Case { const char* name; void (*run)(); };
static const Case cases[] {
    { "loaded-patch", loadedPatch },
    { "patch-read-for-names", patchReadForNames },
    { "imported-sound", importedSound },
    { "window-reads-during-automation", windowReadsDuringAutomation },
    { "automation-with-no-answer", automationWithNoAnswer },
    { "song-before-the-answer", songBeforeTheAnswer },
    { "song-before-the-window-reads", songBeforeTheWindowReads },
    { "song-reaches-the-window", songReachesTheWindow },
    { "no-questions-during-notes", noQuestionsDuringNotes },
    { "pause-between-settings", pauseBetweenSettings },
    { "damaged-song", damagedSong },
    { "two-copies", twoCopies },
    { "other-device-id", otherDeviceId },
    { "move-in-window", moveInWindow },
    { "move-beside-automation", moveBesideAutomation },
    { "late-echoes", lateEchoes },
    { "automation-while-hidden", automationWhileTheWindowIsHidden },
    { "bypass", bypass },
    { "stopped", stopped },
    { "removed", removed },
    { "cable-pulled", cablePulled },
    { "store-while-closed", storeWhileClosed },
    { "dense-controllers", denseControllers },
    { "no-room-for-notes", noRoomForNotes },
    { "window-key-held", windowKeyHeld },
    { "no-allocation", noAllocation },
    { "failed-search", failedSearch },
    { "abandoned-search", abandonedSearch },
    { "found-ports", foundPorts },
    { "removed-under-dumps", removedUnderDumps },
    { "saved-files", savedFiles },
};

/** The plugin under test must not see this user's own settings. */
static File useOwnSettings()
{
    const auto home = File::getSpecialLocation (File::tempDirectory).getChildFile (prefix);
    home.createDirectory();
    setenv ("HOME", home.getFullPathName().toRawUTF8(), 1);
    setenv ("XDG_CONFIG_HOME", home.getChildFile ("config").getFullPathName().toRawUTF8(), 1);
    return home;
}

static int runOne (const Case& c)
{
    const auto home = useOwnSettings();
    ScopedJuceInitialiser_GUI gui;
    if (! File::getSpecialLocation (File::userApplicationDataDirectory).isAChildOf (home))
    {
        std::cout << "FAILED: the settings folder is not the test's own\n";
        return 3;
    }
    c.run();
    pump (50);
    home.deleteRecursively();
    std::cout << (failures ? "FAILED " : "ok ") << c.name << std::endl;
    return failures ? 1 : 0;
}

static int runAll()
{
    constexpr size_t atOnce = 8;
    constexpr double longest = 60000;
    struct Running { ChildProcess process; String name; double started = now(); };
    std::vector<std::unique_ptr<Running>> running;
    const auto self = File::getSpecialLocation (File::currentExecutableFile).getFullPathName();
    int failed = 0;
    size_t next = 0;
    while (next < std::size (cases) || ! running.empty())
    {
        while (running.size() < atOnce && next < std::size (cases))
        {
            auto r = std::make_unique<Running>();
            r->name = cases[next++].name;
            r->process.start (StringArray { self, r->name });
            running.push_back (std::move (r));
        }
        for (auto it = running.begin(); it != running.end();)
        {
            auto& r = **it;
            const bool late = now() - r.started > longest;
            if (r.process.isRunning() && ! late) { ++it; continue; }
            if (late) r.process.kill();
            const auto text = r.process.readAllProcessOutput();
            const bool ok = ! late && r.process.getExitCode() == 0 && text.contains ("ok " + r.name);
            std::cout << text << (ok ? "" : "FAILED " + r.name + (late ? ": no end\n" : "\n")) << std::flush;
            failed += ! ok;
            it = running.erase (it);
        }
        Thread::sleep (20);
    }
    std::cout << (int) std::size (cases) - failed << " of " << std::size (cases) << " passed" << std::endl;
    return failed ? 1 : 0;
}

/** The tests open no window. */
AudioProcessorEditor* Processor::createEditor() { return nullptr; }

int main (int argc, char** argv)
{
    if (argc < 2) return runAll();
    for (const auto& c : cases)
        if (String (argv[1]) == c.name) return runOne (c);
    std::cout << "no case called " << argv[1] << std::endl;
    return 2;
}
