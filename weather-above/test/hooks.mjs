// Node loader hook: map the CDN d3-geo import to the local test stub, and
// make other https imports (topojson) fail like an offline browser would.
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('https://cdn.jsdelivr.net/npm/d3-geo')) {
    return { url: new URL('./stubs/d3-geo.mjs', import.meta.url).href, shortCircuit: true };
  }
  return next(specifier, context);
}
