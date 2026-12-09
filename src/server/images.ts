import "server-only";
import sharp from "sharp";
import { ValidationError } from "./errors";
import { cleanName, type Upload } from "./files";

/** Unit photos (D-085): JPG, PNG or WebP up to 20 MB, stored as a JPEG at most 2000 px wide. */
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
export const PHOTO_ACCEPT = ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";

const isImage = (b: Uint8Array) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
  (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) ||
  (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50); // RIFF….WEBP

/** Check, turn upright and shrink one photo from a form. */
export async function readPhoto(value: FormDataEntryValue): Promise<Upload> {
  if (typeof value === "string" || value.size === 0) throw new ValidationError("Choose a photo.", "photos");
  if (value.size > MAX_PHOTO_BYTES) throw new ValidationError(`${value.name} is over 20 MB.`, "photos");
  const raw = new Uint8Array(await value.arrayBuffer());
  if (!isImage(raw)) throw new ValidationError(`${value.name} isn't a JPG, PNG or WebP photo. (iPhone HEIC photos: share them as JPG first.)`, "photos");
  try {
    const out = await sharp(raw, { limitInputPixels: 100_000_000 })
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return { bytes: new Uint8Array(out), kind: { mime: "image/jpeg", ext: "jpg" }, name: cleanName(value.name, "jpg") };
  } catch {
    throw new ValidationError(`${value.name} couldn't be read as a photo.`, "photos");
  }
}
