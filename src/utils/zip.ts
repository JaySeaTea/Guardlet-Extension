export interface ZipEntryInput {
  filename: string;
  content: string | Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeUtf8(value: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value);
  }
  return Uint8Array.from(Buffer.from(value, 'utf8'));
}

function writeUint16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value & 0xffff, true);
}

function writeUint32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value >>> 0, true);
}

/**
 * Generates an uncompressed (STORE) PKZIP archive valid across macOS, Windows, Linux, and Chrome.
 */
export function createZipBytes(entries: ZipEntryInput[]): Uint8Array {
  const prepared = entries.map((entry) => {
    const nameBytes = encodeUtf8(entry.filename);
    const dataBytes =
      typeof entry.content === 'string' ? encodeUtf8(entry.content) : entry.content;
    return {
      nameBytes,
      dataBytes,
      checksum: crc32(dataBytes),
      offset: 0,
    };
  });

  let localTotal = 0;
  for (const item of prepared) {
    item.offset = localTotal;
    localTotal += 30 + item.nameBytes.length + item.dataBytes.length;
  }

  let centralTotal = 0;
  for (const item of prepared) {
    centralTotal += 46 + item.nameBytes.length;
  }

  const totalSize = localTotal + centralTotal + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // Local file headers + payloads
  let cursor = 0;
  for (const item of prepared) {
    writeUint32(view, cursor, 0x04034b50); // Local file header signature
    writeUint16(view, cursor + 4, 20); // Version needed
    writeUint16(view, cursor + 6, 0x0800); // UTF-8 filename flag
    writeUint16(view, cursor + 8, 0); // Method: STORE
    writeUint16(view, cursor + 10, 0); // Mod time
    writeUint16(view, cursor + 12, 0x5d96); // Mod date
    writeUint32(view, cursor + 14, item.checksum);
    writeUint32(view, cursor + 18, item.dataBytes.length);
    writeUint32(view, cursor + 22, item.dataBytes.length);
    writeUint16(view, cursor + 26, item.nameBytes.length);
    writeUint16(view, cursor + 28, 0); // Extra len
    output.set(item.nameBytes, cursor + 30);
    output.set(item.dataBytes, cursor + 30 + item.nameBytes.length);
    cursor += 30 + item.nameBytes.length + item.dataBytes.length;
  }

  // Central directory entries
  const centralStart = cursor;
  for (const item of prepared) {
    writeUint32(view, cursor, 0x02014b50); // Central directory signature
    writeUint16(view, cursor + 4, 20); // Version made by
    writeUint16(view, cursor + 6, 20); // Version needed
    writeUint16(view, cursor + 8, 0x0800); // UTF-8 filename flag
    writeUint16(view, cursor + 10, 0); // Method: STORE
    writeUint16(view, cursor + 12, 0); // Mod time
    writeUint16(view, cursor + 14, 0x5d96); // Mod date
    writeUint32(view, cursor + 16, item.checksum);
    writeUint32(view, cursor + 20, item.dataBytes.length);
    writeUint32(view, cursor + 24, item.dataBytes.length);
    writeUint16(view, cursor + 28, item.nameBytes.length);
    writeUint16(view, cursor + 30, 0); // Extra len
    writeUint16(view, cursor + 32, 0); // Comment len
    writeUint16(view, cursor + 34, 0); // Disk number
    writeUint16(view, cursor + 36, 0); // Internal attrs
    writeUint32(view, cursor + 38, 0); // External attrs
    writeUint32(view, cursor + 42, item.offset);
    output.set(item.nameBytes, cursor + 46);
    cursor += 46 + item.nameBytes.length;
  }

  // End of central directory record
  writeUint32(view, cursor, 0x06054b50);
  writeUint16(view, cursor + 4, 0);
  writeUint16(view, cursor + 6, 0);
  writeUint16(view, cursor + 8, prepared.length);
  writeUint16(view, cursor + 10, prepared.length);
  writeUint32(view, cursor + 12, centralTotal);
  writeUint32(view, cursor + 16, centralStart);
  writeUint16(view, cursor + 20, 0);

  return output;
}

export function triggerZipDownload(entries: ZipEntryInput[], zipFilename: string): void {
  const bytes = createZipBytes(entries);
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/zip',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
