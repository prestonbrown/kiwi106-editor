// Writes the plugin's table of patch settings from the editor's own (src/lib/protocol/patch.ts).
//   node plugin/gen-params.mjs > plugin/src/Params.h
import { pathToFileURL } from 'node:url';

/** The text of Params.h for the settings in the module src/lib/protocol/patch.ts. */
export function paramsHeader({ PATCH_PARAMS, paramMax, newPatch, getParam }) {
  const KIND = { u12: 'Kind::u12', field: 'Kind::field', nibble8: 'Kind::nibble8' };
  const text = (s) => JSON.stringify(s.replaceAll('→', 'to'));
  const NEEDS_WHOLE_PATCH = ['arpEnable', 'seqEnable', 'patternEnable', 'hold'];
  const plain = newPatch();
  const name = (p) => `${p.section} ${p.label}${p.id === 'portamentoRate' ? ' rate' : ''}`;
  const rows = PATCH_PARAMS.map((p) => {
    const names = p.options ? `{ ${p.options.map(text).join(', ')} }` : '{}';
    return `    { "${p.id}", ${text(name(p))}, ${KIND[p.kind]}, ${p.offset}, ${p.shift ?? 0}, ${p.width ?? 0}, ${paramMax(p)}, ${getParam(plain, p)}, ${NEEDS_WHOLE_PATCH.includes(p.id)}, ${names} },`;
  });
  return `// Written by plugin/gen-params.mjs from src/lib/protocol/patch.ts. Change that file, not this one.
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
${rows.join('\n')}
    };
    return table;
}

constexpr int patchSize = ${plain.length};
inline const uint8_t initialPatch[patchSize] { ${[...plain].join(', ')} };
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  process.stdout.write(paramsHeader(await vite.ssrLoadModule('/src/lib/protocol/patch.ts')));
  await vite.close();
}
