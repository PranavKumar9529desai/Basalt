export const DONE_RE = /^done(?=\s|$)/;
export const NOT_DONE_RE = /^not\s+done(?=\s|$)/;
export const STATUS_IS_RE =
  /^status(?:\s+is|\s*\.type\s+is)\s+(\w[\w\s]*)(?=\s|$)/i;
export const PRIORITY_ABOVE_RE = /^priority\s+above\s+(\w+)(?=\s|$)/;
export const PRIORITY_BELOW_RE = /^priority\s+below\s+(\w+)(?=\s|$)/;
export const PRIORITY_IS_RE = /^priority\s+is\s+(\w+)(?=\s|$)/;
export const NO_DATE_RE =
  /^no\s+(due|scheduled|start|created|happens|done|cancelled)\s+date(?=\s|$)/;
export const DATE_FIELD_PATTERN =
  "due|scheduled|start|created|happens|done|cancelled";
export const DATE_FIELD_PREFIX_RE = new RegExp(
  `^(?:${DATE_FIELD_PATTERN})\\s+`,
);
export const DATE_FIELDS_RE = new RegExp(`^(${DATE_FIELD_PATTERN})\\s+(.+)$`);
export const EMPTY_RE = /^is\s+empty$/;
export const EXISTS_RE = /^exists$/;
export const DATE_OP_RE = /^(before|on or before|on or after|after|on)\s+(.+)$/;
export const DESCRIPTION_RE = /^description\s+(includes|equals)\s+(.+)$/i;
export const TAG_RE = /^tags?\s+includes?\s+(.+)$/i;
export const PATH_RE = /^(path|folder|filename)\s+includes\s+(.+)$/i;
export const RECURRING_RE = /^is\s+recurring(?=\s|$)/;
export const NOT_RECURRING_RE = /^is\s+not\s+recurring(?=\s|$)/;
export const RECURRENCE_INCLUDES_RE = /^recurrence\s+includes\s+(.+)$/i;
export const BLOCKED_RE = /^is\s+blocked(?=\s|$)/;
export const NOT_BLOCKED_RE = /^is\s+not\s+blocked(?=\s|$)/;
export const SORT_RE = /^sort\s+by\s+([\w.]+)(\s+reverse)?(?=\s|$)/;
export const GROUP_RE = /^group\s+by\s+([\w.]+)(?=\s|$)/;
export const LIMIT_RE = /^limit\s+(\d+)(?=\s|$)/;
export const VALUE_INSTRUCTION_PREFIX_RE =
  /^(?:description\s+(?:includes|equals)|tags?\s+includes?|(?:path|folder|filename)\s+includes|recurrence\s+includes|status(?:\s+is|\s*\.type\s+is))\s+/i;
export const DISPLAY_RE =
  /^(?:hide\s+(?:priority|due\s+date|scheduled\s+date|start\s+date|created\s+date|recurrence\s+rule|tags|task\s+count|toolbar)|show\s+urgency|full\s+mode|short\s+mode|view\s+(?:list|table))(?=\s|$)/i;

export const FIXED_INSTRUCTION_PATTERNS = [
  DONE_RE,
  NOT_DONE_RE,
  PRIORITY_ABOVE_RE,
  PRIORITY_BELOW_RE,
  PRIORITY_IS_RE,
  NO_DATE_RE,
  RECURRING_RE,
  NOT_RECURRING_RE,
  BLOCKED_RE,
  NOT_BLOCKED_RE,
  SORT_RE,
  GROUP_RE,
  LIMIT_RE,
] as const;
