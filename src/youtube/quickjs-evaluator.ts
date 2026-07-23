import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten';
import type { Types } from 'youtubei.js/web';

const QUICKJS_MEMORY_LIMIT = 32 * 1024 * 1024;
const QUICKJS_TIMEOUT_MS = 2_000;

const WEB_URL_POLYFILL = String.raw`
  class URLSearchParams {
    constructor(input = '') {
      this._pairs = [];
      if (typeof input === 'string') {
        const source = input.startsWith('?') ? input.slice(1) : input;
        if (source) {
          for (const item of source.split('&')) {
            const separator = item.indexOf('=');
            const key = separator < 0 ? item : item.slice(0, separator);
            const value = separator < 0 ? '' : item.slice(separator + 1);
            this._pairs.push([
              decodeURIComponent(key.replace(/\+/g, ' ')),
              decodeURIComponent(value.replace(/\+/g, ' '))
            ]);
          }
        }
      } else if (Array.isArray(input)) {
        this._pairs = input.map(([key, value]) => [String(key), String(value)]);
      } else if (input && typeof input === 'object') {
        this._pairs = Object.entries(input).map(([key, value]) => [key, String(value)]);
      }
    }
    append(key, value) { this._pairs.push([String(key), String(value)]); }
    delete(key) { this._pairs = this._pairs.filter(([name]) => name !== String(key)); }
    get(key) { return this._pairs.find(([name]) => name === String(key))?.[1] ?? null; }
    getAll(key) { return this._pairs.filter(([name]) => name === String(key)).map(([, value]) => value); }
    has(key) { return this._pairs.some(([name]) => name === String(key)); }
    set(key, value) {
      this.delete(key);
      this.append(key, value);
    }
    sort() { this._pairs.sort(([left], [right]) => left.localeCompare(right)); }
    entries() { return this._pairs[Symbol.iterator](); }
    keys() { return this._pairs.map(([key]) => key)[Symbol.iterator](); }
    values() { return this._pairs.map(([, value]) => value)[Symbol.iterator](); }
    forEach(callback, thisArg) {
      for (const [key, value] of this._pairs) callback.call(thisArg, value, key, this);
    }
    toString() {
      const encode = (value) => encodeURIComponent(value).replace(/%20/g, '+');
      return this._pairs.map(([key, value]) => encode(key) + '=' + encode(value)).join('&');
    }
    [Symbol.iterator]() { return this.entries(); }
  }

  class URL {
    constructor(input, base) {
      let source = String(input);
      if (!/^[a-z][a-z\d+.-]*:\/\//i.test(source) && base) {
        const baseUrl = new URL(base);
        source = source.startsWith('/')
          ? baseUrl.origin + source
          : baseUrl.origin + baseUrl.pathname.replace(/[^/]*$/, '') + source;
      }
      const match = source.match(/^([a-z][a-z\d+.-]*:)?\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i);
      if (!match) throw new TypeError('Invalid URL');
      this.protocol = match[1] || '';
      this.host = match[2] || '';
      const portIndex = this.host.lastIndexOf(':');
      this.hostname = portIndex > -1 ? this.host.slice(0, portIndex) : this.host;
      this.port = portIndex > -1 ? this.host.slice(portIndex + 1) : '';
      this.pathname = match[3] || '/';
      this.hash = match[5] || '';
      this.searchParams = new URLSearchParams(match[4] || '');
      this.username = '';
      this.password = '';
    }
    get origin() { return this.protocol + '//' + this.host; }
    get search() {
      const value = this.searchParams.toString();
      return value ? '?' + value : '';
    }
    set search(value) { this.searchParams = new URLSearchParams(value); }
    get href() { return this.toString(); }
    set href(value) {
      const next = new URL(value);
      Object.assign(this, next);
    }
    toString() { return this.origin + this.pathname + this.search + this.hash; }
    toJSON() { return this.toString(); }
  }
`;

export async function evaluatePlayerScript(
  data: Types.BuildScriptResult,
  env: Record<string, Types.VMPrimative>
): Promise<Record<string, unknown> | void> {
  if (!data.output || data.output.length > 5_000_000) {
    throw new Error('播放器脚本为空或超出安全限制');
  }

  const quickJS = await getQuickJS();
  const serializedEnv = JSON.stringify(env).replace(/</g, '\\u003c');
  const code = `
    (function () {
      const __env = ${serializedEnv};
      for (const [key, value] of Object.entries(__env)) {
        globalThis[key] = value;
      }
      ${WEB_URL_POLYFILL}
      globalThis.URL = URL;
      globalThis.URLSearchParams = URLSearchParams;
      ${data.output}
    })()
  `;

  const result = quickJS.evalCode(code, {
    memoryLimitBytes: QUICKJS_MEMORY_LIMIT,
    maxStackSizeBytes: 2 * 1024 * 1024,
    shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + QUICKJS_TIMEOUT_MS)
  });

  if (result === undefined) return;
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    throw new Error('播放器脚本返回了无效结果');
  }
  return result as Record<string, unknown>;
}
