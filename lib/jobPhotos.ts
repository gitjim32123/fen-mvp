import { supabase } from "./supabase";
import type { JobPhoto } from "./types";

const JOB_PHOTO_BUCKET = "job-photos";
const MAX_JOB_PHOTOS = 3;
const SIGNED_URL_SECONDS = 60 * 30;

export type JobPhotoWithUrl = JobPhoto & {
  signedUrl: string;
};

function extensionForContentType(contentType: string) {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

function inferContentType(uri: string) {
  const clean = uri.split("?")[0]?.toLowerCase() || "";
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export async function uploadJobPhotos(jobId: string, imageUris: string[]): Promise<JobPhoto[]> {
  const uris = imageUris.filter(Boolean).slice(0, MAX_JOB_PHOTOS);
  if (uris.length === 0) return [];

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in before uploading job photos.");

  const uploadedPaths: string[] = [];
  const rows: Array<Omit<JobPhoto, "id" | "created_at">> = [];

  try {
    for (let index = 0; index < uris.length; index += 1) {
      const uri = uris[index];
      const contentType = inferContentType(uri);
      const extension = extensionForContentType(contentType);
      const storagePath = `${user.id}/${jobId}/${Date.now()}-${index}.${extension}`;
      const response = await fetch(uri);
      if (!response.ok) {
        throw new Error("Could not read one of the selected photos.");
      }
      const body = await response.blob();
      const { error: uploadError } = await supabase.storage
        .from(JOB_PHOTO_BUCKET)
        .upload(storagePath, body, { contentType, upsert: false });
      if (uploadError) throw uploadError;

      uploadedPaths.push(storagePath);
      rows.push({
        job_id: jobId,
        uploader_id: user.id,
        storage_path: storagePath,
        display_order: index,
        content_type: contentType,
      });
    }

    const { data, error } = await supabase
      .from("job_photos")
      .insert(rows)
      .select("id,job_id,uploader_id,storage_path,display_order,content_type,created_at");
    if (error) throw error;
    return (data ?? []) as JobPhoto[];
  } catch (error) {
    if (uploadedPaths.length > 0) {
      await supabase.storage.from(JOB_PHOTO_BUCKET).remove(uploadedPaths).catch(() => undefined);
    }
    throw error;
  }
}

export async function getJobPhotos(jobId: string): Promise<JobPhotoWithUrl[]> {
  const safeJobId = jobId.trim();
  if (!safeJobId) return [];

  const { data, error } = await supabase
    .from("job_photos")
    .select("id,job_id,uploader_id,storage_path,display_order,content_type,created_at")
    .eq("job_id", safeJobId)
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;

  const rows = (data ?? []) as JobPhoto[];
  const signedPhotos = await Promise.all(
    rows.map(async (photo) => {
      const { data: signedData, error: signedError } = await supabase.storage
        .from(JOB_PHOTO_BUCKET)
        .createSignedUrl(photo.storage_path, SIGNED_URL_SECONDS);
      if (signedError || !signedData?.signedUrl) return null;
      return { ...photo, signedUrl: signedData.signedUrl };
    })
  );

  return signedPhotos.filter((photo): photo is JobPhotoWithUrl => !!photo);
}
