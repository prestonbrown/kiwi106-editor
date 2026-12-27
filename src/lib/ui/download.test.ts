import { afterEach, describe, expect, it, vi } from 'vitest';
import { download, saveFile } from './download';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('download', () => {
  it('keeps the file readable after the click returns, then lets it go', () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { createElement: () => ({ click: () => {} }) });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    download(Uint8Array.of(1), 'a.syx');
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });

  it('claims no more than the browser tells', async () => {
    vi.stubGlobal('document', { createElement: () => ({ click: () => {} }) });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    expect(await saveFile(Uint8Array.of(1), 'a.syx')).toBe('Sent to your downloads: a.syx');
  });
});
