// Marks dist/esm as ES modules and dist/cjs as CommonJS so Node picks the right loader for each
// half of the dual build regardless of the consuming project's own "type".
const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, '..', 'dist');
fs.writeFileSync(path.join(dist, 'esm', 'package.json'), JSON.stringify({ type: 'module' }, null, 2) + '\n');
fs.writeFileSync(path.join(dist, 'cjs', 'package.json'), JSON.stringify({ type: 'commonjs' }, null, 2) + '\n');
