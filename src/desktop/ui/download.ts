// Hands files to the browser to save, as a download.
import type { ExportFile } from '../../engine/budget/reports';

export function download(files: ExportFile[]) {
  for (const f of files) {
    const url = URL.createObjectURL(new Blob([f.text], { type: f.type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
