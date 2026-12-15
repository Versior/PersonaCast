const BASE64_CHUNK_SIZE = 0x8000;

export function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

export function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = [];

  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
    const chunk = bytes.subarray(offset, offset + BASE64_CHUNK_SIZE);
    parts.push(String.fromCharCode(...chunk));
  }

  return btoa(parts.join(""));
}

export function decodePcm16LEBase64(value: string): Int16Array {
  const bytes = decodeBase64(value);
  if (bytes.byteLength % 2 !== 0) {
    throw new Error("PCM Base64 解码后字节数必须为偶数");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Int16Array(bytes.byteLength / 2);

  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = view.getInt16(index * 2, true);
  }

  return samples;
}

export function encodePcm16LEBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples.length; index += 1) {
    view.setInt16(index * 2, samples[index], true);
  }
  return encodeBase64(bytes);
}

export function pcm16leBase64ToFloat32(value: string): Float32Array {
  return Float32Array.from(decodePcm16LEBase64(value), (sample) => sample / 0x8000);
}
