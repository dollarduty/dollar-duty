/** Takes away the still of him index.html draws before the app loads (still.ts). Whatever the app draws first calls it. */
export const dropStill = () => document.getElementById('launch-still')?.remove();
