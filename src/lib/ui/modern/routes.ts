// What an LFO or envelope drives with the current settings.

export function routes(get: (id: string) => number, kind: 'lfo' | 'env', n: 1 | 2): string[] {
  const picks = (id: string) => get(id) === n - 1;
  const PWM_SOURCE = { lfo: 0, env: 2 };
  const out: string[] = [];
  const Kind = kind === 'lfo' ? 'Lfo' : 'Env';
  if (picks(`dco${Kind}Select`) && get(`dco${Kind}Amount`) > 0) out.push('DCO');
  if (get('pwmSource') === PWM_SOURCE[kind] + n && get('pwmAmount') > 0) out.push('PWM');
  if (picks(`vcf${Kind}Select`) && get(`vcf${Kind}Amount`) > 0) out.push('VCF');
  if (picks(`vca${Kind}Select`) && (kind === 'env' ? get('vcaGate') === 0 : get('vcaLfoAmount') > 0)) out.push('VCA');
  return out;
}
