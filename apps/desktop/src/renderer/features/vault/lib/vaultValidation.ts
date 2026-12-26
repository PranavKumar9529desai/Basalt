const FORBIDDEN_CHARS_REGEX = /[\\/:*?"<>|]/;

function hasForbiddenChars(str: string): boolean {
  if (FORBIDDEN_CHARS_REGEX.test(str)) return true;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) <= 31) return true;
  }
  return false;
}

const WINDOWS_RESERVED_NAMES: Record<string, true> = Object.freeze({
  CON: true,
  PRN: true,
  AUX: true,
  NUL: true,
  COM1: true,
  COM2: true,
  COM3: true,
  COM4: true,
  COM5: true,
  COM6: true,
  COM7: true,
  COM8: true,
  COM9: true,
  LPT1: true,
  LPT2: true,
  LPT3: true,
  LPT4: true,
  LPT5: true,
  LPT6: true,
  LPT7: true,
  LPT8: true,
  LPT9: true,
});

export function validateVaultName(name: string): string | null {
  if (name.length === 0) return null;
  if (hasForbiddenChars(name)) {
    return 'Vault name cannot contain special characters (\\, /, :, *, ?, ", <, >, |)';
  }
  if (name === "." || name === ".." || name.includes("..")) {
    return "Vault name cannot contain relative path segments (..)";
  }
  if (name.endsWith(".") || name.endsWith(" ")) {
    return "Vault name cannot end with a dot or space";
  }
  if (name.length > 255) {
    return "Vault name is too long (maximum 255 characters)";
  }
  const stem = name.split(".")[0]?.toUpperCase() ?? "";
  if (WINDOWS_RESERVED_NAMES[stem]) {
    return `Vault name cannot use reserved system device name "${stem}"`;
  }
  return null;
}
