import { markdown } from "@codemirror/lang-markdown";
import { Language, LanguageSupport, ParseContext } from "@codemirror/language";
import {
  Parser,
  type Input,
  type PartialParse,
  type Tree,
  type TreeFragment,
} from "@lezer/common";

const PARSE_LEAD_CHARS = 2000;

type ParseRange = { from: number; to: number };

class BoundedParse implements PartialParse {
  private reported: number;

  constructor(
    private readonly parse: PartialParse,
    private readonly limit: number,
    length: number,
  ) {
    this.reported = length;
    parse.stopAt(limit);
  }

  get parsedPos(): number {
    return this.parse.parsedPos;
  }

  get stoppedAt(): number | null {
    return this.reported;
  }

  advance(): Tree | null {
    return this.parse.advance();
  }

  stopAt(pos: number): void {
    this.reported = Math.max(this.reported, pos);
    const current = this.parse.stoppedAt;
    if (current !== null && pos >= current) return;
    this.parse.stopAt(Math.min(pos, this.limit));
  }
}

class WindowedParser extends Parser {
  constructor(private readonly base: Parser) {
    super();
  }

  createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly ParseRange[],
  ): PartialParse {
    const parse = this.base.createParse(input, fragments, ranges);
    const context = ParseContext.get();
    if (!context || context.viewport.from === 0) return parse;
    const limit = Math.min(input.length, context.viewport.from + PARSE_LEAD_CHARS);
    return limit < input.length
      ? new BoundedParse(parse, limit, input.length)
      : parse;
  }
}

export function windowedParser(base: Parser): Parser {
  return new WindowedParser(base);
}

export function windowedMarkdown(
  config: Parameters<typeof markdown>[0] = {},
): LanguageSupport {
  // Basalt owns the list/quote keymap (`listEditingKeymap`); keeping the
  // language support out of the keymap stack stops its own high-precedence
  // `markdownKeymap` from running ahead of Basalt's bindings.
  const support = markdown({ ...config, addKeymap: false });
  const language = new Language(
    support.language.data,
    windowedParser(support.language.parser),
    [],
    support.language.name,
  );
  return new LanguageSupport(language, support.support);
}
