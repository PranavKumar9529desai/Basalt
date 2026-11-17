/** Platform string probes shared by packages that cannot import the host. */
export function isMacUserAgent(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
}
