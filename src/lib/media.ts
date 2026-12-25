import type { MediaAttachment, MediaKind } from "@/lib/llm/types";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 24 * 1024 * 1024;
export const INLINE_VIDEO_WARN_BYTES = 15 * 1024 * 1024;
export const MAX_TEXT_BYTES = 512 * 1024;
export const MAX_TEXT_CHARS = 12000;
export const SHARE_MAX_BYTES = 16 * 1024 * 1024;

export const TEXT_FILE_ACCEPT = ".txt,.md,.markdown,.json,.yaml,.yml,.xml,.html,.css,.js,.ts,.tsx,.jsx,.csv,.log";
export const VIDEO_FILE_ACCEPT = "video/*,.mp4,.webm,.mov,.mkv,.avi,.m4v,.3gp,.mpg,.mpeg,.wmv,.flv";

export function dataUrlToBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
}

export function dataUrlToMime(dataUrl: string): string {
  const match = dataUrl.match(/^data:([^;]+);base64,/);
  return match?.[1] ?? "application/octet-stream";
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function filesToAttachments(files: FileList | File[]): Promise<MediaAttachment[]> {
  const list = Array.from(files);
  const attachments: MediaAttachment[] = [];

  for (const file of list) {
    const kind = detectMediaKind(file.type, file.name);
    if (!kind) {
      continue;
    }

    if (kind === "image" && file.size > MAX_IMAGE_BYTES) {
      throw new Error(`${file.name} 超过 ${MAX_IMAGE_BYTES / 1024 / 1024}MB 图片限制。`);
    }

    if (kind === "video" && file.size > MAX_VIDEO_BYTES) {
      throw new Error(`${file.name} 超过 ${MAX_VIDEO_BYTES / 1024 / 1024}MB 视频限制。`);
    }

    if (kind === "text" && file.size > MAX_TEXT_BYTES) {
      throw new Error(`${file.name} 超过 ${MAX_TEXT_BYTES / 1024}KB 文本限制。`);
    }

    attachments.push({
      id: crypto.randomUUID(),
      name: file.name,
      mimeType: resolveMediaMimeType(file.type, file.name, kind),
      kind,
      dataUrl: await fileToDataUrl(file),
      size: file.size
    });
  }

  return attachments;
}

export function detectMediaKind(mimeType: string, fileName = ""): MediaKind | null {
  const normalizedMime = mimeType.trim().toLowerCase();
  if (normalizedMime.startsWith("image/")) {
    return "image";
  }
  if (normalizedMime.startsWith("video/")) {
    return "video";
  }
  if (normalizedMime.startsWith("text/") || normalizedMime === "application/json" || normalizedMime === "application/xml") {
    return "text";
  }
  if (VIDEO_EXTENSIONS.test(fileName)) {
    return "video";
  }
  return TEXT_EXTENSIONS.test(fileName) ? "text" : null;
}

const TEXT_EXTENSIONS = /\.(txt|md|markdown|json|ya?ml|xml|html?|css|js|ts|tsx|jsx|csv|log)$/i;
const VIDEO_EXTENSIONS = /\.(mp4|m4v|webm|mov|mkv|avi|3gp|mpeg|mpg|wmv|flv)$/i;

const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
  wmv: "video/x-ms-wmv",
  flv: "video/x-flv"
};

function resolveMediaMimeType(mimeType: string, fileName: string, kind: MediaKind): string {
  const trimmed = mimeType.trim();
  if (trimmed && trimmed.toLowerCase() !== "application/octet-stream") {
    return trimmed;
  }
  if (kind === "video") {
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    if (ext && VIDEO_MIME_BY_EXTENSION[ext]) {
      return VIDEO_MIME_BY_EXTENSION[ext];
    }
    return "video/mp4";
  }
  return defaultMimeForKind(kind);
}

function defaultMimeForKind(kind: MediaKind): string {
  if (kind === "image") return "image/png";
  if (kind === "video") return "video/mp4";
  return "text/plain";
}

export function dataUrlToText(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  const payload = comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
  const isBase64 = /;base64,/i.test(dataUrl);

  try {
    return isBase64 ? Buffer.from(payload, "base64").toString("utf8") : decodeURIComponent(payload);
  } catch {
    return "";
  }
}

const MEDIA_DB_NAME = "daydream-generator-media";
const MEDIA_DB_VERSION = 1;
const MEDIA_STORE_NAME = "media";

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
        db.createObjectStore(MEDIA_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveMediaToStore(key: string, media: MediaAttachment[]): Promise<void> {
  try {
    const db = await openMediaDb();
    const tx = db.transaction(MEDIA_STORE_NAME, "readwrite");
    tx.objectStore(MEDIA_STORE_NAME).put(media, key);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Best-effort: don't crash the app if IndexedDB is unavailable
  }
}

export async function loadMediaFromStore(key: string): Promise<MediaAttachment[]> {
  try {
    const db = await openMediaDb();
    const tx = db.transaction(MEDIA_STORE_NAME, "readonly");
    const request = tx.objectStore(MEDIA_STORE_NAME).get(key);
    const result = await new Promise<unknown>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (!Array.isArray(result)) return [];
    return result.filter((item): item is MediaAttachment =>
      typeof item === "object" && item !== null
      && typeof (item as MediaAttachment).id === "string"
      && typeof (item as MediaAttachment).name === "string"
      && typeof (item as MediaAttachment).mimeType === "string"
      && ((item as MediaAttachment).kind === "image" || (item as MediaAttachment).kind === "video" || (item as MediaAttachment).kind === "text")
      && typeof (item as MediaAttachment).dataUrl === "string"
      && typeof (item as MediaAttachment).size === "number"
    );
  } catch {
    return [];
  }
}

export async function clearMediaStore(key: string): Promise<void> {
  try {
    const db = await openMediaDb();
    const tx = db.transaction(MEDIA_STORE_NAME, "readwrite");
    tx.objectStore(MEDIA_STORE_NAME).delete(key);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Best-effort
  }
}

export function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof atob === "function") {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  return Uint8Array.from(Buffer.from(base64, "base64"));
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof btoa === "function") {
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  }

  return Buffer.from(bytes).toString("base64");
}
