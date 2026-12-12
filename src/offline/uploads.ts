import { File, Paths } from "expo-file-system";
import { uploadPhoto } from "@/services/loans";

// Photos kept with an outbox item (Add Loan offline). The photo is stored in the encrypted
// outbox as base64 under payload.__uploads; before the save is sent, each one is uploaded and
// its file key is put into the payload field it belongs to. A photo already uploaded keeps its
// key (the item is updated after each upload), so a lost answer does not upload it again.
export interface PendingUpload { field: string; origin: string; uuid: string; base64: string }

export const hasUploads = (payload: any) => Array.isArray(payload?.__uploads) && payload.__uploads.length > 0;

export async function runUploads(payload: any, onProgress: (p: any) => Promise<void>, upload = uploadBase64): Promise<any> {
  let p = payload;
  while (hasUploads(p)) {
    const [u, ...rest] = p.__uploads as PendingUpload[];
    const key = await upload(u);
    p = { ...p, [u.field]: key, __uploads: rest };
    await onProgress(p);
  }
  const { __uploads: _drop, ...clean } = p;
  return clean;
}

async function uploadBase64(u: PendingUpload): Promise<string> {
  const f = new File(Paths.cache, `outbox-${u.uuid}-${u.field}.jpg`);
  await f.write(u.base64, { encoding: "base64" });
  try {
    return await uploadPhoto(f.uri, u.origin, u.uuid);
  } finally {
    try { f.delete(); } catch { /* already gone */ }
  }
}
