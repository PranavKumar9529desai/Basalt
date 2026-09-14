export function taskStatusChar(status: string): string {
  switch (status) {
    case "in_progress":
      return "/";
    case "done":
      return "x";
    case "on_hold":
      return "?";
    case "cancelled":
      return "-";
    default:
      return " ";
  }
}
