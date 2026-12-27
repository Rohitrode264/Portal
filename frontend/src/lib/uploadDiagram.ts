import { api } from './api';

/**
 * Extracts the first image File from a ClipboardEvent or DragEvent DataTransfer.
 */
export function extractImageFromDataTransfer(dt: DataTransfer | null | undefined): File | null {
  if (!dt) return null;

  if (dt.items) {
    for (let i = 0; i < dt.items.length; i++) {
      const item = dt.items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
  }

  if (dt.files) {
    for (let i = 0; i < dt.files.length; i++) {
      const file = dt.files[i];
      if (file.type.startsWith('image/')) return file;
    }
  }

  return null;
}

/**
 * Uploads a diagram image File (from file picker, drag-and-drop, or clipboard paste)
 * to AWS S3 using a backend presigned PUT URL and returns its public URL.
 */
export async function uploadDiagramToS3(file: File, maxSizeMb = 5): Promise<string> {
  const contentType = file.type && file.type.startsWith('image/') ? file.type : 'image/png';

  if (file.size > maxSizeMb * 1024 * 1024) {
    throw new Error(`Image must be smaller than ${maxSizeMb}MB`);
  }

  const mimeExt = contentType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
  const safeExt = mimeExt === 'jpeg' ? 'jpg' : mimeExt;
  const hasExtension = Boolean(file.name && /\.[a-z0-9]{2,5}$/i.test(file.name));
  const fileName = hasExtension
    ? file.name
    : `pasted-diagram-${Date.now()}.${safeExt}`;

  const presignRes = await api.post('/upload/presign', {
    contentType,
    fileName,
  });

  const { presignedUrl, publicUrl } = presignRes.data;

  const uploadRes = await fetch(presignedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
    },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error('Direct upload to S3 storage failed');
  }

  return publicUrl as string;
}
