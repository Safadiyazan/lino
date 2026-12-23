/**
 * Web Worker stub for local DWG/DXF parsing via LibreDWG WebAssembly.
 *
 * TODO (Phase 1 - Ingestion):
 * 1. Install `@mlightcad/libredwg-web` and serve `libredwg.wasm` from `/public/wasm/`.
 * 2. Lazily instantiate the WASM module on first file drop and cache via CacheStorage.
 * 3. Keep all LibreDWG execution strictly inside this worker to maintain GPL-3.0 isolation
 *    from the MIT/proprietary main UI bundle (communicate only via serialized JSON messages).
 * 4. ALWAYS call `libredwg.dwg_free(dwgStruct)` inside a `finally` block to prevent WASM heap leaks.
 */

self.onmessage = async (event: MessageEvent<{ type: string; filename?: string; buffer?: ArrayBuffer }>) => {
  const { type, filename } = event.data;

  if (type === 'PARSE_DWG') {
    self.postMessage({
      type: 'PARSE_MOCK',
      message: `TODO: Parse "${filename ?? 'drawing.dwg'}" locally with LibreDWG WASM.`,
    });
  }
};

export {};
