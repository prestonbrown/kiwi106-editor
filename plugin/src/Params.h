// Written by plugin/gen-params.mjs from src/lib/protocol/patch.ts. Change that file, not this one.
#pragma once
#include <cstdint>
#include <vector>

enum class Kind { u12, field, nibble8 };

struct ParamDef
{
    const char* id;
    const char* name;
    Kind kind;
    int offset, shift, width, max, initial;
    /** The synth stores these when sent singly, but acts on them only in a whole patch. */
    bool needsWholePatch;
    std::vector<const char*> options;
};

inline const std::vector<ParamDef>& patchParams()
{
    static const std::vector<ParamDef> table {
    { "dcoRange", "DCO Range", Kind::field, 20, 0, 2, 2, 1, false, { "16'", "8'", "4'" } },
    { "dcoSaw", "DCO Saw", Kind::field, 20, 2, 1, 1, 1, false, { "Off", "On" } },
    { "dcoPulse", "DCO Pulse", Kind::field, 20, 3, 1, 1, 0, false, { "Off", "On" } },
    { "dcoEnvAmount", "DCO ENV", Kind::u12, 21, 0, 0, 4095, 0, false, {} },
    { "dcoEnvSelect", "DCO ENV source", Kind::field, 31, 0, 1, 1, 0, false, { "ENV 1", "ENV 2" } },
    { "dcoEnvPolarity", "DCO ENV polarity", Kind::field, 31, 5, 1, 1, 0, false, { "Normal", "Inverted" } },
    { "dcoLfoAmount", "DCO LFO", Kind::u12, 23, 0, 0, 4095, 0, false, {} },
    { "dcoLfoSelect", "DCO LFO source", Kind::field, 31, 1, 1, 1, 0, false, { "LFO 1", "LFO 2" } },
    { "dcoBendAmount", "DCO Bend", Kind::u12, 25, 0, 0, 4095, 0, false, {} },
    { "dcoBendLfoAmount", "DCO Mod wheel LFO", Kind::u12, 27, 0, 0, 4095, 0, false, {} },
    { "pwmAmount", "DCO PWM", Kind::u12, 29, 0, 0, 4095, 0, false, {} },
    { "pwmSource", "DCO PWM source", Kind::field, 31, 2, 3, 4, 0, false, { "Manual", "LFO 1", "LFO 2", "ENV 1", "ENV 2" } },
    { "pwmEnvPolarity", "DCO PWM ENV polarity", Kind::field, 31, 6, 1, 1, 0, false, { "Normal", "Inverted" } },
    { "subLevel", "DCO Sub", Kind::u12, 32, 0, 0, 4095, 0, false, {} },
    { "noiseLevel", "DCO Noise", Kind::u12, 34, 0, 0, 4095, 0, false, {} },
    { "hpf", "VCF HPF", Kind::field, 36, 0, 2, 3, 0, false, { "0", "1", "2", "3" } },
    { "vcfCutoff", "VCF Cutoff", Kind::u12, 37, 0, 0, 4095, 4095, false, {} },
    { "vcfResonance", "VCF Resonance", Kind::u12, 39, 0, 0, 4095, 0, false, {} },
    { "vcfEnvAmount", "VCF ENV", Kind::u12, 43, 0, 0, 4095, 0, false, {} },
    { "vcfEnvSelect", "VCF ENV source", Kind::field, 49, 0, 1, 1, 0, false, { "ENV 1", "ENV 2" } },
    { "vcfEnvPolarity", "VCF ENV polarity", Kind::field, 49, 2, 1, 1, 0, false, { "Normal", "Inverted" } },
    { "vcfLfoAmount", "VCF LFO", Kind::u12, 41, 0, 0, 4095, 0, false, {} },
    { "vcfLfoSelect", "VCF LFO source", Kind::field, 49, 1, 1, 1, 0, false, { "LFO 1", "LFO 2" } },
    { "vcfLfoPolarity", "VCF LFO polarity", Kind::field, 49, 3, 1, 1, 0, false, { "Normal", "Inverted" } },
    { "vcfKeyAmount", "VCF Key follow", Kind::u12, 45, 0, 0, 4095, 0, false, {} },
    { "vcfBendAmount", "VCF Bend", Kind::u12, 47, 0, 0, 4095, 0, false, {} },
    { "vcaLevel", "VCA Level", Kind::u12, 79, 0, 0, 4095, 2048, false, {} },
    { "vcaGate", "VCA Mode", Kind::field, 83, 0, 1, 1, 0, false, { "ENV", "Gate" } },
    { "vcaEnvSelect", "VCA ENV source", Kind::field, 83, 1, 1, 1, 0, false, { "ENV 1", "ENV 2" } },
    { "vcaLfoAmount", "VCA LFO", Kind::u12, 81, 0, 0, 4095, 0, false, {} },
    { "vcaLfoSelect", "VCA LFO source", Kind::field, 83, 2, 1, 1, 0, false, { "LFO 1", "LFO 2" } },
    { "vcaLfoPolarity", "VCA LFO polarity", Kind::field, 83, 4, 1, 1, 0, false, { "Normal", "Inverted" } },
    { "env1Attack", "ENV 1 A", Kind::u12, 50, 0, 0, 4095, 0, false, {} },
    { "env1Decay", "ENV 1 D", Kind::u12, 52, 0, 0, 4095, 0, false, {} },
    { "env1Sustain", "ENV 1 S", Kind::u12, 54, 0, 0, 4095, 4095, false, {} },
    { "env1Release", "ENV 1 R", Kind::u12, 56, 0, 0, 4095, 0, false, {} },
    { "env2Attack", "ENV 2 A", Kind::u12, 58, 0, 0, 4095, 0, false, {} },
    { "env2Decay", "ENV 2 D", Kind::u12, 60, 0, 0, 4095, 0, false, {} },
    { "env2Sustain", "ENV 2 S", Kind::u12, 62, 0, 0, 4095, 4095, false, {} },
    { "env2Release", "ENV 2 R", Kind::u12, 64, 0, 0, 4095, 0, false, {} },
    { "lfo1Wave", "LFO 1 Wave", Kind::field, 67, 0, 3, 5, 0, false, { "Sine", "Triangle", "Square", "Saw", "Reverse saw", "Random" } },
    { "lfo1Rate", "LFO 1 Rate", Kind::u12, 68, 0, 0, 4095, 0, false, {} },
    { "lfo1Delay", "LFO 1 Delay", Kind::u12, 70, 0, 0, 4095, 0, false, {} },
    { "lfo1Mode", "LFO 1 Mode", Kind::field, 77, 0, 1, 1, 0, false, { "Normal", "Plus" } },
    { "lfo1Sync", "LFO 1 Sync", Kind::field, 77, 1, 5, 16, 0, false, { "Free", "2 notes", "Dotted whole", "Whole", "Dotted 1/2", "1/2", "Dotted 1/4", "1/4", "Dotted 1/8", "1/4 triplet", "1/8", "1/8 triplet", "1/16", "1/16 triplet", "1/32", "1/32 triplet", "1/64 triplet" } },
    { "lfo2Wave", "LFO 2 Wave", Kind::field, 72, 0, 3, 5, 0, false, { "Sine", "Triangle", "Square", "Saw", "Reverse saw", "Random" } },
    { "lfo2Rate", "LFO 2 Rate", Kind::u12, 73, 0, 0, 4095, 0, false, {} },
    { "lfo2Delay", "LFO 2 Delay", Kind::u12, 75, 0, 0, 4095, 0, false, {} },
    { "lfo2Mode", "LFO 2 Mode", Kind::field, 103, 0, 1, 1, 0, false, { "Normal", "Plus" } },
    { "lfo2Sync", "LFO 2 Sync", Kind::field, 103, 1, 5, 16, 0, false, { "Free", "2 notes", "Dotted whole", "Whole", "Dotted 1/2", "1/2", "Dotted 1/4", "1/4", "Dotted 1/8", "1/4 triplet", "1/8", "1/8 triplet", "1/16", "1/16 triplet", "1/32", "1/32 triplet", "1/64 triplet" } },
    { "voiceMode", "Voice Voice mode", Kind::field, 89, 0, 3, 5, 0, false, { "Poly 1", "Poly 2", "Unison legato", "Unison staccato", "Mono legato", "Mono staccato" } },
    { "detune", "Voice Detune", Kind::u12, 90, 0, 0, 4095, 0, false, {} },
    { "detuneScope", "Voice Detune applies to", Kind::field, 92, 0, 1, 1, 0, false, { "Unison only", "All but mono" } },
    { "portamentoRate", "Voice Portamento rate", Kind::u12, 84, 0, 0, 4095, 0, false, {} },
    { "portamento", "Voice Portamento", Kind::field, 86, 0, 1, 1, 0, false, { "Off", "On" } },
    { "chorus", "Voice Chorus", Kind::field, 78, 0, 2, 2, 0, false, { "Off", "I", "II" } },
    { "atDcoLfo", "Control Aftertouch to DCO LFO", Kind::field, 94, 0, 1, 1, 0, false, { "Off", "On" } },
    { "atVcf", "Control Aftertouch to VCF", Kind::field, 94, 1, 1, 1, 0, false, { "Off", "On" } },
    { "atVca", "Control Aftertouch to VCA", Kind::field, 94, 2, 1, 1, 0, false, { "Off", "On" } },
    { "mwDcoLfo", "Control Mod wheel to DCO LFO", Kind::field, 95, 0, 1, 1, 0, false, { "Off", "On" } },
    { "mwVcf", "Control Mod wheel to VCF", Kind::field, 95, 1, 1, 1, 0, false, { "Off", "On" } },
    { "mwVca", "Control Mod wheel to VCA", Kind::field, 95, 2, 1, 1, 0, false, { "Off", "On" } },
    { "dynamicsVcf", "Control Velocity to VCF", Kind::field, 102, 0, 2, 3, 0, false, { "Off", "30%", "60%", "100%" } },
    { "dynamicsVca", "Control Velocity to VCA", Kind::field, 102, 2, 2, 3, 0, false, { "Off", "30%", "60%", "100%" } },
    { "arpEnable", "Arp / Seq Arpeggiator", Kind::field, 96, 0, 1, 1, 0, true, { "Off", "On" } },
    { "seqEnable", "Arp / Seq Sequencer", Kind::field, 96, 1, 1, 1, 0, true, { "Off", "On" } },
    { "patternEnable", "Arp / Seq Pattern", Kind::field, 96, 2, 1, 1, 0, true, { "Off", "On" } },
    { "hold", "Arp / Seq Hold", Kind::field, 96, 3, 1, 1, 0, true, { "Off", "On" } },
    { "arpOctaves", "Arp / Seq Arp range", Kind::field, 93, 0, 2, 2, 0, false, { "1 oct", "2 oct", "3 oct" } },
    { "arpMode", "Arp / Seq Arp mode", Kind::field, 93, 3, 3, 4, 0, false, { "Up", "Down", "Up/down", "Random", "As played" } },
    { "arpClockDivide", "Arp / Seq Arp rate", Kind::field, 99, 0, 4, 12, 0, false, { "1/2", "1/4", "1/8", "1/8 half swing", "1/8 full swing", "1/8 triplet", "1/16", "1/16 half swing", "1/16 full swing", "1/16 triplet", "1/32", "1/32 triplet", "1/64 triplet" } },
    { "patchTempo", "Arp / Seq Patch tempo", Kind::nibble8, 97, 0, 0, 255, 0, false, {} },
    { "loadSequence", "Arp / Seq Load sequence", Kind::field, 87, 0, 4, 8, 0, false, { "None", "1", "2", "3", "4", "5", "6", "7", "8" } },
    { "loadPattern", "Arp / Seq Load pattern", Kind::field, 88, 0, 4, 8, 0, false, { "None", "1", "2", "3", "4", "5", "6", "7", "8" } },
    { "seqClockDivide", "Arp / Seq Seq rate", Kind::field, 104, 0, 4, 12, 0, false, { "1/2", "1/4", "1/8", "1/8 half swing", "1/8 full swing", "1/8 triplet", "1/16", "1/16 half swing", "1/16 full swing", "1/16 triplet", "1/32", "1/32 triplet", "1/64 triplet" } },
    { "seqKeyDownPlay", "Arp / Seq Seq plays only while a key is held", Kind::field, 100, 1, 1, 1, 0, false, { "Off", "On" } },
    { "seqAutoTranspose", "Arp / Seq Seq transposes to last key", Kind::field, 100, 2, 1, 1, 0, false, { "Off", "On" } },
    { "seqTransposeReset", "Arp / Seq Seq restarts on transpose", Kind::field, 100, 3, 1, 1, 0, false, { "Off", "On" } },
    { "seqTranspose", "Arp / Seq Seq transpose", Kind::field, 101, 0, 6, 36, 0, false, {} },
    };
    return table;
}

constexpr int patchSize = 128;
inline const uint8_t initialPatch[patchSize] { 73, 110, 105, 116, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 32, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 31, 127, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 31, 127, 0, 0, 0, 0, 0, 0, 31, 127, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 };
