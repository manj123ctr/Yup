/** Save a blob as a download (works on desktop and Android; iOS opens a preview with Save). */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Share a file through the OS share sheet (save to Photos, send to apps). */
export async function shareFile(blob: Blob, name: string): Promise<'shared' | 'unsupported' | 'cancelled'> {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files: [file] })) return 'unsupported';
  try {
    await nav.share({ files: [file], title: name });
    return 'shared';
  } catch {
    return 'cancelled';
  }
}

export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').trim() || 'KLYP export';
