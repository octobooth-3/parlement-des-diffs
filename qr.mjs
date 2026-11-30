const SIZE = 33;
const DATA_CODEWORDS = 80;
const ERROR_CODEWORDS = 20;

function multiply(a, b) {
  let result = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) result ^= a;
    b >>>= 1;
    a = (a << 1) ^ ((a >>> 7) * 0x11d);
  }
  return result;
}

function errorCorrection(data) {
  let generator = [1];
  let root = 1;
  for (let i = 0; i < ERROR_CODEWORDS; i++) {
    const next = new Array(generator.length + 1).fill(0);
    for (let j = 0; j < generator.length; j++) {
      next[j] ^= generator[j];
      next[j + 1] ^= multiply(generator[j], root);
    }
    generator = next;
    root = multiply(root, 2);
  }

  const message = [...data, ...new Array(ERROR_CODEWORDS).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = message[i];
    for (let j = 0; j < generator.length; j++) {
      message[i + j] ^= multiply(generator[j], factor);
    }
  }
  return message.slice(data.length);
}

function makeCodewords(text) {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length > 78) {
    throw new Error("L'adresse de vote est trop longue pour le QR code (78 octets maximum).");
  }
  const bits = [];
  function append(value, length) {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  }
  append(0b0100, 4);
  append(bytes.length, 8);
  for (const byte of bytes) append(byte, 8);
  const capacity = DATA_CODEWORDS * 8;
  const terminatorLength = Math.min(4, capacity - bits.length);
  for (let i = 0; i < terminatorLength; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(bits.slice(i, i + 8).reduce((value, bit) => (value << 1) | bit, 0));
  }
  for (let pad = 0; data.length < DATA_CODEWORDS; pad++) {
    data.push(pad % 2 === 0 ? 0xec : 0x11);
  }
  return [...data, ...errorCorrection(data)];
}

export function qrMatrix(text) {
  const codewords = makeCodewords(text);
  const modules = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));
  const reserved = Array.from({ length: SIZE }, () => new Array(SIZE).fill(false));

  function setFunction(x, y, dark) {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    modules[y][x] = dark;
    reserved[y][x] = true;
  }
  for (let i = 0; i < SIZE; i++) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [SIZE - 4, 3], [3, SIZE - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(cx + dx, cy + dy, distance !== 2 && distance !== 4);
      }
    }
  }
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      setFunction(26 + dx, 26 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  const formatData = 0b01000; // Error correction L, mask 0.
  let remainder = formatData;
  for (let i = 0; i < 10; i++) {
    remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  }
  const format = ((formatData << 10) | remainder) ^ 0x5412;
  const bit = (i) => ((format >>> i) & 1) !== 0;
  for (let i = 0; i <= 5; i++) setFunction(8, i, bit(i));
  setFunction(8, 7, bit(6));
  setFunction(8, 8, bit(7));
  setFunction(7, 8, bit(8));
  for (let i = 9; i < 15; i++) setFunction(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) setFunction(SIZE - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) setFunction(8, SIZE - 15 + i, bit(i));
  setFunction(8, SIZE - 8, true);

  let offset = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < SIZE; vertical++) {
      const y = ((right + 1) & 2) === 0 ? SIZE - 1 - vertical : vertical;
      for (let column = 0; column < 2; column++) {
        const x = right - column;
        if (reserved[y][x]) continue;
        const dataBit = offset < codewords.length * 8
          ? ((codewords[offset >>> 3] >>> (7 - (offset & 7))) & 1) !== 0
          : false;
        modules[y][x] = dataBit !== ((x + y) % 2 === 0);
        offset++;
      }
    }
  }
  return modules;
}

export function qrSvg(text) {
  const matrix = qrMatrix(text);
  const path = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (matrix[y][x]) path.push(`M${x + 4} ${y + 4}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 41 41" shape-rendering="crispEdges" role="img" aria-label="QR code de vote"><path fill="#fff" d="M0 0h41v41H0z"/><path fill="#111713" d="${path.join("")}"/></svg>`;
}
