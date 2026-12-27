// Hands files the app made to the person: the share sheet where the browser can share files (an iPhone: Save to Files,
// Dropbox, Mail), else a download of each.

export interface FileToShare {
  name: string;
  type: string;
  text: string;
}

/** 'shared' or 'downloaded' when the files left the app; 'cancelled' when the person closed the share sheet. */
export async function shareFiles(files: FileToShare[]): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const made = files.map((f) => new File([f.text], f.name, { type: f.type }));
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: made })) {
    try {
      await navigator.share({ files: made });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // Refused for another reason (no user gesture left, a type it won't take): download them instead.
    }
  }
  for (const file of made) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return 'downloaded';
}
