import { expectSuccess, type EndpointTables } from "@workspace/platform";
import type { CalendarModel } from "../types";

/** Parse calendar text through the injected endpoint table. */
export function parseCalendarPreview(
  content: string,
  endpoints: EndpointTables,
): Promise<CalendarModel> {
  return endpoints.queries
    .parse_calendar_content({ content })
    .then(expectSuccess);
}
