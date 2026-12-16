#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const scriptPath = path.resolve(process.argv[1] ?? "deploy/scripts/generate-icons.mjs");
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..", "..");
const outputDirectory = path.join(repositoryRoot, "desktop", "build");
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ICO_SIZES = [256, 48, 32, 16];
const MACOS_HIG_CONTENT_SCALE = 824 / 1024;
const WINDOWS_ICO_CONTENT_SCALE = 0.92;

const crcTable = new Uint32Array(256);
for (let index = 0; index < crcTable.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  crcTable[index] = value >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBuffer.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 8 + data.length);
  return chunk;
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const targetOffset = y * (stride + 1);
    scanlines[targetOffset] = 0;
    rgba.copy(scanlines, targetOffset + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", zlib.deflateSync(scanlines, { level: 9 })),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp(value, minimum = 0, maximum = 1) {
  return Math.min(maximum, Math.max(minimum, value));
}

function mix(start, end, amount) {
  return start + (end - start) * amount;
}

function roundedRectSdf(x, y, left, top, right, bottom, radius) {
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  const halfWidth = (right - left) / 2;
  const halfHeight = (bottom - top) / 2;
  const qx = Math.abs(x - centerX) - (halfWidth - radius);
  const qy = Math.abs(y - centerY) - (halfHeight - radius);
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    radius
  );
}

function composite(base, color, alpha) {
  const opacity = clamp(alpha);
  return {
    r: mix(base.r, color[0], opacity),
    g: mix(base.g, color[1], opacity),
    b: mix(base.b, color[2], opacity),
  };
}

function renderSupersampled(size, options = {}) {
  const {
    contentScale = MACOS_HIG_CONTENT_SCALE,
    dropShadow = true,
  } = options;
  const supersample = 2;
  const highSize = size * supersample;
  const high = Buffer.alloc(highSize * highSize * 4);
  const feather = 1.2 / (highSize * contentScale);
  const shadowBlur = 0.068;
  const shadowColor = [4, 8, 18];

  for (let yIndex = 0; yIndex < highSize; yIndex += 1) {
    const y = (yIndex + 0.5) / highSize;
    for (let xIndex = 0; xIndex < highSize; xIndex += 1) {
      const x = (xIndex + 0.5) / highSize;
      const offset = (yIndex * highSize + xIndex) * 4;
      const u = (x - 0.5) / contentScale + 0.5;
      const v = (y - 0.5) / contentScale + 0.5;
      const silhouetteSdf = roundedRectSdf(
        u,
        v,
        0.0,
        0.0,
        1.0,
        1.0,
        0.225,
      );
      const bodyAlpha = clamp(0.5 - silhouetteSdf / feather);
      let shadowAlpha = 0;

      if (dropShadow) {
        const shadowSdf = roundedRectSdf(
          u,
          v - 0.014,
          0.0,
          0.0,
          1.0,
          1.0,
          0.225,
        );
        const falloff = clamp(1 - Math.max(shadowSdf, 0) / shadowBlur);
        shadowAlpha =
          0.28 * falloff * falloff * (3 - 2 * falloff);
      }

      if (bodyAlpha <= 0 && shadowAlpha <= 0) {
        continue;
      }
      if (bodyAlpha <= 0) {
        high[offset] = shadowColor[0];
        high[offset + 1] = shadowColor[1];
        high[offset + 2] = shadowColor[2];
        high[offset + 3] = Math.round(clamp(shadowAlpha) * 255);
        continue;
      }

      const diagonal = clamp((u + v - 0.1) / 1.15);
      let color = {
        r: mix(9, 31, diagonal),
        g: mix(14, 38, diagonal),
        b: mix(27, 82, diagonal),
      };

      const ambientDistance = Math.hypot(u - 0.52, v - 0.43);
      const ambient = clamp(1 - ambientDistance / 0.72);
      color = composite(color, [35, 61, 104], ambient * 0.24);

      const borderDistance = Math.abs(silhouetteSdf);
      if (borderDistance < 0.008) {
        color = composite(color, [123, 164, 224], 0.28 * (1 - borderDistance / 0.008));
      }

      const ringCenterU = 0.5;
      const ringCenterV = 0.455;
      const ringRadius = 0.302;
      const ringHalfWidth = 0.0145;
      const ringDistance = Math.hypot(u - ringCenterU, v - ringCenterV);
      const ringOffset = Math.abs(ringDistance - ringRadius);
      const angle = Math.atan2(v - ringCenterV, u - ringCenterU);
      const colorProgress = (Math.sin(angle - Math.PI / 3) + 1) / 2;
      const ringColor = [
        mix(74, 157, colorProgress),
        mix(234, 112, colorProgress),
        255,
      ];

      const glowAlpha = 0.14 * clamp(1 - ringOffset / 0.055);
      color = composite(color, ringColor, glowAlpha);

      if (ringOffset <= ringHalfWidth) {
        const edgeSoftness = clamp((ringHalfWidth - ringOffset) / 0.0025);
        color = composite(color, ringColor, edgeSoftness);
      }

      const outerArcDistance = Math.abs(ringDistance - 0.365);
      if (outerArcDistance <= 0.0018) {
        const showArc =
          (angle > -Math.PI * 0.72 && angle < -Math.PI * 0.14) ||
          (angle > Math.PI * 0.2 && angle < Math.PI * 0.66);
        if (showArc) {
          color = composite(color, [112, 211, 255], 0.34);
        }
      }

      const headDistance = Math.hypot((u - 0.5) / 0.096, (v - 0.423) / 0.105);
      if (headDistance <= 1) {
        const headShade = clamp(1 - (v - 0.34) / 0.24);
        color = composite(
          color,
          [mix(222, 255, headShade), mix(235, 255, headShade), 255],
          0.98,
        );
      }

      const torsoU = (u - 0.5) / 0.19;
      const torsoV = (v - 0.72) / 0.18;
      const torsoDistance = torsoU * torsoU + torsoV * torsoV;
      if (torsoDistance <= 1 && v >= 0.515) {
        const torsoShade = clamp(1 - (v - 0.52) / 0.36);
        color = composite(
          color,
          [mix(167, 246, torsoShade), mix(193, 251, torsoShade), 255],
          0.96,
        );
      }

      const shadowWeight = shadowAlpha * (1 - bodyAlpha);
      const outputAlpha = bodyAlpha + shadowWeight;
      const outputRed =
        (color.r * bodyAlpha + shadowColor[0] * shadowWeight) / outputAlpha;
      const outputGreen =
        (color.g * bodyAlpha + shadowColor[1] * shadowWeight) / outputAlpha;
      const outputBlue =
        (color.b * bodyAlpha + shadowColor[2] * shadowWeight) / outputAlpha;

      high[offset] = Math.round(clamp(outputRed, 0, 255));
      high[offset + 1] = Math.round(clamp(outputGreen, 0, 255));
      high[offset + 2] = Math.round(clamp(outputBlue, 0, 255));
      high[offset + 3] = Math.round(clamp(outputAlpha) * 255);
    }
  }

  return resizeRgba(high, highSize, highSize, size, size);
}

function resizeRgba(source, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  const target = Buffer.alloc(targetWidth * targetHeight * 4);
  const scaleX = sourceWidth / targetWidth;
  const scaleY = sourceHeight / targetHeight;

  for (let targetY = 0; targetY < targetHeight; targetY += 1) {
    const sourceTop = targetY * scaleY;
    const sourceBottom = (targetY + 1) * scaleY;
    const startY = Math.floor(sourceTop);
    const endY = Math.min(sourceHeight, Math.ceil(sourceBottom));

    for (let targetX = 0; targetX < targetWidth; targetX += 1) {
      const sourceLeft = targetX * scaleX;
      const sourceRight = (targetX + 1) * scaleX;
      const startX = Math.floor(sourceLeft);
      const endX = Math.min(sourceWidth, Math.ceil(sourceRight));
      let weightTotal = 0;
      let alphaTotal = 0;
      let redTotal = 0;
      let greenTotal = 0;
      let blueTotal = 0;

      for (let sourceY = startY; sourceY < endY; sourceY += 1) {
        const yWeight =
          Math.min(sourceBottom, sourceY + 1) - Math.max(sourceTop, sourceY);
        if (yWeight <= 0) {
          continue;
        }
        for (let sourceX = startX; sourceX < endX; sourceX += 1) {
          const xWeight =
            Math.min(sourceRight, sourceX + 1) - Math.max(sourceLeft, sourceX);
          if (xWeight <= 0) {
            continue;
          }
          const weight = xWeight * yWeight;
          const sourceOffset = (sourceY * sourceWidth + sourceX) * 4;
          const alpha = (source[sourceOffset + 3] ?? 0) / 255;
          weightTotal += weight;
          alphaTotal += alpha * weight;
          redTotal += (source[sourceOffset] ?? 0) * alpha * weight;
          greenTotal += (source[sourceOffset + 1] ?? 0) * alpha * weight;
          blueTotal += (source[sourceOffset + 2] ?? 0) * alpha * weight;
        }
      }

      const targetOffset = (targetY * targetWidth + targetX) * 4;
      if (weightTotal === 0 || alphaTotal === 0) {
        continue;
      }
      target[targetOffset] = Math.round(redTotal / alphaTotal);
      target[targetOffset + 1] = Math.round(greenTotal / alphaTotal);
      target[targetOffset + 2] = Math.round(blueTotal / alphaTotal);
      target[targetOffset + 3] = Math.round((alphaTotal / weightTotal) * 255);
    }
  }

  return target;
}

function makeIco(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let imageOffset = header.length;
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    const entryOffset = 6 + index * 16;
    header[entryOffset] = image.size >= 256 ? 0 : image.size;
    header[entryOffset + 1] = image.size >= 256 ? 0 : image.size;
    header[entryOffset + 2] = 0;
    header[entryOffset + 3] = 0;
    header.writeUInt16LE(1, entryOffset + 4);
    header.writeUInt16LE(32, entryOffset + 6);
    header.writeUInt32LE(image.png.length, entryOffset + 8);
    header.writeUInt32LE(imageOffset, entryOffset + 12);
    imageOffset += image.png.length;
  }

  return Buffer.concat([header, ...images.map((image) => image.png)]);
}

function makeIcnsChunk(type, png) {
  const chunk = Buffer.alloc(8 + png.length);
  chunk.write(type, 0, 4, "ascii");
  chunk.writeUInt32BE(chunk.length, 4);
  png.copy(chunk, 8);
  return chunk;
}

function makeIcnsFromChunks(chunks) {
  const body = Buffer.concat(
    chunks.map(([type, png]) => makeIcnsChunk(type, png)),
  );
  const header = Buffer.alloc(8);
  header.write("icns", 0, 4, "ascii");
  header.writeUInt32BE(header.length + body.length, 4);
  return Buffer.concat([header, body]);
}

function makeIcns(png512) {
  return makeIcnsFromChunks([["ic09", png512]]);
}

function runCommand(command, args) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `${command} failed (${result.status}): ${(result.stderr || result.stdout || "").trim()}`,
    );
  }
}

function generateDarwinIcns(masterPng1024) {
  const sourcePath = path.join(outputDirectory, ".personacast-icon-1024.png");
  const iconsetPath = path.join(outputDirectory, "icon.iconset");
  const outputPath = path.join(outputDirectory, "icon.icns");
  const iconsetEntries = [
    ["icon_16x16.png", 16],
    ["icon_16x16@2x.png", 32],
    ["icon_32x32.png", 32],
    ["icon_32x32@2x.png", 64],
    ["icon_128x128.png", 128],
    ["icon_128x128@2x.png", 256],
    ["icon_256x256.png", 256],
    ["icon_256x256@2x.png", 512],
    ["icon_512x512.png", 512],
    ["icon_512x512@2x.png", 1024],
  ];
  let usedFallback = false;

  try {
    writeFileSync(sourcePath, masterPng1024);
    rmSync(iconsetPath, { recursive: true, force: true });
    mkdirSync(iconsetPath, { recursive: true });

    for (const [fileName, size] of iconsetEntries) {
      runCommand("sips", [
        "-z",
        String(size),
        String(size),
        sourcePath,
        "--out",
        path.join(iconsetPath, fileName),
      ]);
    }

    try {
      runCommand("iconutil", [
        "-c",
        "icns",
        iconsetPath,
        "-o",
        outputPath,
      ]);
    } catch (error) {
      usedFallback = true;
      console.warn(
        `iconutil unavailable in this environment; writing a standards-compliant PNG-backed ICNS instead. ${error instanceof Error ? error.message : error}`,
      );
      const icnsInputs = [
        ["icp4", "icon_16x16.png"],
        ["icp5", "icon_32x32.png"],
        ["icp6", "icon_32x32@2x.png"],
        ["ic07", "icon_128x128.png"],
        ["ic08", "icon_256x256.png"],
        ["ic09", "icon_512x512.png"],
        ["ic10", "icon_512x512@2x.png"],
      ].map(([type, fileName]) => [
        type,
        readFileSync(path.join(iconsetPath, fileName)),
      ]);
      writeFileSync(outputPath, makeIcnsFromChunks(icnsInputs));
    }
  } finally {
    rmSync(sourcePath, { force: true });
    rmSync(iconsetPath, { recursive: true, force: true });
  }

  return { outputPath, usedFallback };
}

function main() {
  mkdirSync(outputDirectory, { recursive: true });

  const macosMaster1024 = renderSupersampled(1024, {
    contentScale: MACOS_HIG_CONTENT_SCALE,
    dropShadow: true,
  });
  const windowsMaster1024 = renderSupersampled(1024, {
    contentScale: WINDOWS_ICO_CONTENT_SCALE,
    dropShadow: false,
  });
  const png1024 = encodePng(1024, 1024, macosMaster1024);
  const png512 = encodePng(
    512,
    512,
    resizeRgba(macosMaster1024, 1024, 1024, 512, 512),
  );

  const iconPngPath = path.join(outputDirectory, "icon.png");
  writeFileSync(iconPngPath, png512);

  const icoImages = ICO_SIZES.map((size) => ({
    size,
    png: encodePng(
      size,
      size,
      resizeRgba(windowsMaster1024, 1024, 1024, size, size),
    ),
  }));
  const iconIcoPath = path.join(outputDirectory, "icon.ico");
  writeFileSync(iconIcoPath, makeIco(icoImages));

  let iconIcnsPath;
  let iconIcnsMethod;
  if (process.platform === "darwin") {
    const generated = generateDarwinIcns(png1024);
    iconIcnsPath = generated.outputPath;
    iconIcnsMethod = generated.usedFallback
      ? "sips iconset with PNG-backed ICNS fallback"
      : "sips + iconutil";
  } else {
    iconIcnsPath = path.join(outputDirectory, "icon.icns");
    writeFileSync(iconIcnsPath, makeIcns(png512));
    iconIcnsMethod = "ic09 PNG";
  }

  console.log(`Generated ${iconPngPath}`);
  console.log(`Generated ${iconIcoPath} (${ICO_SIZES.join(", ")} px PNG entries)`);
  console.log(`Generated ${iconIcnsPath} (${iconIcnsMethod})`);
}

try {
  main();
} catch (error) {
  console.error(`generate-icons failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
