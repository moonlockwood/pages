// Node loader hook: map the vendored d3-geo import to the local test stub, and
// make other https imports (topojson) fail like an offline browser would.
export async function resolve(specifier, context, next) {
  if (specifier.endsWith('/vendor/d3-geo@3.1.1/d3-geo.js')) {
    return { url: new URL('./stubs/d3-geo.mjs', import.meta.url).href, shortCircuit: true };
  }
  return next(specifier, context);
}
