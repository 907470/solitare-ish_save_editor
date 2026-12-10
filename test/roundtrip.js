// Usage: node test/roundtrip.js path/to/save.ld
// Confirms parse -> write reproduces the file byte-for-byte.
const fs = require('fs'), N = require('../nrbf.js');
const a = fs.readFileSync(process.argv[2]);
const b = Buffer.from(N.write(N.parse(new Uint8Array(a))));
console.log(Buffer.compare(a, b) === 0 ? 'OK: byte-identical round trip' : 'FAIL: output differs');
process.exit(Buffer.compare(a, b) === 0 ? 0 : 1);
