"use client";

import type { UploadImage } from "./types";

function readUpload(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Image file read nahi ho saki."));
    reader.readAsDataURL(file);
  });
}

function decodeUpload(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Ye valid image file nahi hai."));
    image.src = src;
  });
}

export async function prepareUpload(file: File): Promise<UploadImage> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Sirf PNG, JPEG ya WebP floor plan image upload karein.");
  }
  if (file.size > 25_000_000) {
    throw new Error(
      "Image 25 MB se bari hai. Chhoti image choose karein.",
    );
  }
  const original = await readUpload(file);
  const image = await decodeUpload(original);
  if (image.naturalWidth < 64 || image.naturalHeight < 64) {
    throw new Error(
      "Floor plan image minimum 64 × 64 pixels honi chahiye.",
    );
  }
  let width = image.naturalWidth;
  let height = image.naturalHeight;
  let dataUrl = original;
  if (dataUrl.length > 7_500_000 || Math.max(width, height) > 3000) {
    let scale = Math.min(1, 3000 / Math.max(width, height));
    let compressed: { dataUrl: string; width: number; height: number } | null =
      null;
    for (let attempt = 0; attempt < 8 && !compressed; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.84, 0.74]) {
        const candidate = canvas.toDataURL("image/jpeg", quality);
        if (candidate.length <= 7_500_000) {
          compressed = {
            dataUrl: candidate,
            width: canvas.width,
            height: canvas.height,
          };
          break;
        }
      }
      scale *= 0.82;
    }
    if (!compressed) {
      throw new Error(
        "Image compress nahi ho saki. Chhoti/clear floor plan image try karein.",
      );
    }
    ({ dataUrl, width, height } = compressed);
  }
  return { dataUrl, width, height, name: file.name || "floor-plan" };
}
