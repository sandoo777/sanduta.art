const Module = require('node:module');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const distSrcDir = path.join(rootDir, 'backend', 'dist', 'src');
const originalResolveFilename = Module._resolveFilename;

Module._resolveFilename = function resolveFilenameWithDistAlias(request, parent, isMain, options) {
  if (request && request.startsWith('@/')) {
    const relativeTarget = request.slice(2);
    const mappedPath = path.join(distSrcDir, relativeTarget);

    try {
      return originalResolveFilename.call(this, mappedPath, parent, isMain, options);
    } catch (error) {
      // Fall back to the normal Node resolution for non-build-time cases.
    }
  }

  return originalResolveFilename.call(this, request, parent, isMain, options);
};
