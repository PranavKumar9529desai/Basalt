const TASK_DATE_FIELDS: readonly string[] = Object.freeze([
  "due",
  "scheduled",
  "start",
  "created",
  "completion",
]);

export const DATE_PRESETS: readonly { label: string; days: number | null }[] = [
  { label: "Today", days: 0 },
  { label: "Tomorrow", days: 1 },
  { label: "Next week", days: 7 },
  { label: "Clear", days: null },
];

export function isTaskDateField(field: string): boolean {
  return TASK_DATE_FIELDS.includes(field);
}

export function presetDateValue(
  propType: string,
  draft: string,
  days: number,
): string {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`;
  if (propType !== "datetime") return date;
  const time = draft.match(/T(\d{2}:\d{2})/)?.[1] ?? "09:00";
  return `${date}T${time}`;
}
