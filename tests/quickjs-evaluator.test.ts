import { describe, expect, it } from 'vitest';
import { evaluatePlayerScript } from '../src/youtube/quickjs-evaluator';

describe('QuickJS player evaluator', () => {
  it('evaluates a generated script in an isolated WASM runtime', async () => {
    const result = await evaluatePlayerScript(
      {
        output:
          'return { sig: globalThis.sig.split("").reverse().join(""), n: globalThis.n + "-ok" };',
        exported: []
      },
      { sig: 'abc123', n: 'token' }
    );

    expect(result).toEqual({ sig: '321cba', n: 'token-ok' });
  });

  it('rejects invalid output without polluting the host global', async () => {
    await expect(
      evaluatePlayerScript(
        {
          output: 'return "invalid";',
          exported: []
        },
        { sig: 'secret' }
      )
    ).rejects.toThrow('无效结果');
    expect(Reflect.has(globalThis, 'sig')).toBe(false);
  });

  it('provides the URL APIs used by extracted YouTube player code', async () => {
    const result = await evaluatePlayerScript(
      {
        output: `
          const url = new URL("https://example.com/video?n=old");
          url.searchParams.set("n", globalThis.n);
          return { href: url.toString(), n: url.searchParams.get("n") };
        `,
        exported: []
      },
      { n: 'new token' }
    );
    expect(result).toEqual({
      href: 'https://example.com/video?n=new+token',
      n: 'new token'
    });
  });
});
