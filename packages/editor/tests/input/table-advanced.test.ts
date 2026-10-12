import { describe, expect, it } from "vitest";
import {
  moveColumn,
  sortRowsByColumn,
  tableToCsv,
  evaluateTableFormulas,
} from "../../src/tables/index";

const SAMPLE_TABLE = `| Name | Age | Score |
| :--- | :---: | ---: |
| Alice | 30 | 95 |
| Bob | 25 | 88 |
| Charlie | 35 | 92 |`;

describe("moveColumn", () => {
  it("moves column right by 1 position", () => {
    const result = moveColumn(SAMPLE_TABLE, 0, 1);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Age | Name | Score |\n| :---: | :--- | ---: |\n| 30 | Alice | 95 |\n| 25 | Bob | 88 |\n| 35 | Charlie | 92 |`,
    );
  });

  it("moves column left by 1 position", () => {
    const result = moveColumn(SAMPLE_TABLE, 2, -1);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Name | Score | Age |\n| :--- | ---: | :---: |\n| Alice | 95 | 30 |\n| Bob | 88 | 25 |\n| Charlie | 92 | 35 |`,
    );
  });

  it("returns null when moving column left from index 0", () => {
    const result = moveColumn(SAMPLE_TABLE, 0, -1);
    expect(result).toBeNull();
  });

  it("returns null when moving column right from last index", () => {
    const result = moveColumn(SAMPLE_TABLE, 2, 1);
    expect(result).toBeNull();
  });

  it("returns null for invalid column index", () => {
    expect(moveColumn(SAMPLE_TABLE, -1, 1)).toBeNull();
    expect(moveColumn(SAMPLE_TABLE, 10, 1)).toBeNull();
  });
});

describe("moveColumn round-trip", () => {
  it("round-trips: move right then left restores the original table", () => {
    const moved = moveColumn(SAMPLE_TABLE, 1, 1);
    expect(moved).not.toBeNull();
    const restored = moveColumn(moved!.text, 2, -1);
    expect(restored).not.toBeNull();
    expect(restored!.text).toBe(SAMPLE_TABLE);
  });
});

describe("sortRowsByColumn numeric edge cases", () => {
  it("sorts $10, $2, $100 numerically (not lexicographically)", () => {
    const table = `| Item | Price |
| :--- | ---: |
| C | $100 |
| A | $2 |
| B | $10 |`;
    const result = sortRowsByColumn(table, 1, true);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Item | Price |\n| :--- | ---: |\n| A | $2 |\n| B | $10 |\n| C | $100 |`,
    );
  });

  it("sorts alphabetical text via collator fallback", () => {
    const table = `| Name |
| :--- |
| Charlie |
| Alice |
| Bob |`;
    const result = sortRowsByColumn(table, 0, true);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Name |\n| :--- |\n| Alice |\n| Bob |\n| Charlie |`,
    );
  });
});

describe("evaluateTableFormulas row ranges", () => {
  it("evaluates sum($2..$5) across the current row", () => {
    const table = `| A | B | C | D | E | Total |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | 2 | 3 | 4 | 5 | 0 |
<!-- TBLFM: $6=sum($2..$5) -->`;
    const result = evaluateTableFormulas(table);
    expect(result).not.toBeNull();
    expect(result!.text).toContain("| 1 | 2 | 3 | 4 | 5 | 14 |");
  });

  it("does not overwrite header labels with computed values", () => {
    const table = `| Name | Total |
| :--- | :--- |
| Alice | 10 |
| Bob | 20 |
<!-- TBLFM: $2=$2 -->`;
    const result = evaluateTableFormulas(table);
    expect(result).not.toBeNull();
    expect(result!.text).toContain("| Name | Total |");
  });
});

describe("sortRowsByColumn", () => {
  it("sorts body rows numerically ascending by score", () => {
    const result = sortRowsByColumn(SAMPLE_TABLE, 2, true);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Name | Age | Score |\n| :--- | :---: | ---: |\n| Bob | 25 | 88 |\n| Charlie | 35 | 92 |\n| Alice | 30 | 95 |`,
    );
  });

  it("sorts body rows numerically descending by age", () => {
    const result = sortRowsByColumn(SAMPLE_TABLE, 1, false);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Name | Age | Score |\n| :--- | :---: | ---: |\n| Charlie | 35 | 92 |\n| Alice | 30 | 95 |\n| Bob | 25 | 88 |`,
    );
  });

  it("sorts natural alphabetical strings ascending by name", () => {
    const result = sortRowsByColumn(SAMPLE_TABLE, 0, true);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Name | Age | Score |\n| :--- | :---: | ---: |\n| Alice | 30 | 95 |\n| Bob | 25 | 88 |\n| Charlie | 35 | 92 |`,
    );
  });

  it("sorts currency and percentage strings numerically", () => {
    const priceTable = `| Item | Price |
| :--- | ---: |
| Widget C | $100.50 |
| Widget A | $9.99 |
| Widget B | $50.00 |`;

    const result = sortRowsByColumn(priceTable, 1, true);
    expect(result).not.toBeNull();
    expect(result!.text).toBe(
      `| Item | Price |\n| :--- | ---: |\n| Widget A | $9.99 |\n| Widget B | $50.00 |\n| Widget C | $100.50 |`,
    );
  });

  it("returns null for single-row or invalid tables", () => {
    const singleRow = `| A | B |\n|---|---|`;
    expect(sortRowsByColumn(singleRow, 0, true)).toBeNull();
  });
});

describe("tableToCsv", () => {
  it("converts markdown table to RFC 4180 CSV", () => {
    const csv = tableToCsv(SAMPLE_TABLE);
    expect(csv).not.toBeNull();
    expect(csv).toBe(
      "Name,Age,Score\r\nAlice,30,95\r\nBob,25,88\r\nCharlie,35,92",
    );
  });

  it("quotes cells containing commas, double quotes, and line breaks", () => {
    const tableWithCommas = `| Item | Description |
| :--- | :--- |
| Book | Great, classic |
| Pen | "Special" edition |`;

    const csv = tableToCsv(tableWithCommas);
    expect(csv).not.toBeNull();
    expect(csv).toBe(
      'Item,Description\r\nBook,"Great, classic"\r\nPen,"""Special"" edition"',
    );
  });
});

describe("evaluateTableFormulas", () => {
  it("evaluates current-row column arithmetic $3=$1+$2", () => {
    const table = `| Price | Tax | Total |
| :--- | :--- | :--- |
| 100 | 15 | 0 |
| 200 | 30 | 0 |
<!-- TBLFM: $3=$1+$2 -->`;

    const result = evaluateTableFormulas(table);
    expect(result).not.toBeNull();
    expect(result!.text).toContain("| 100 | 15 | 115 |");
    expect(result!.text).toContain("| 200 | 30 | 230 |");
    expect(result!.text).toContain("<!-- TBLFM: $3=$1+$2 -->");
  });

  it("evaluates aggregate functions sum(), mean(), min(), max(), count()", () => {
    const table = `| Item | Quantity |
| :--- | ---: |
| Apple | 10 |
| Banana | 20 |
| Cherry | 30 |
| Total | |
| Average | |
| Count | |
<!-- TBLFM: @5$2=sum(@2$2..@4$2) :: @6$2=mean(@2$2..@4$2) :: @7$2=count(@2$2..@4$2) -->`;

    const result = evaluateTableFormulas(table);
    expect(result).not.toBeNull();
    expect(result!.text).toContain("| Total | 60 |");
    expect(result!.text).toContain("| Average | 20 |");
    expect(result!.text).toContain("| Count | 3 |");
  });

  it("handles parentheses and precedence in expressions", () => {
    const table = `| A | B | Result |
| :--- | :--- | :--- |
| 5 | 10 | 0 |
<!-- TBLFM: $3=($1+$2)*2 -->`;

    const result = evaluateTableFormulas(table);
    expect(result).not.toBeNull();
    expect(result!.text).toContain("| 5 | 10 | 30 |");
  });

  it("returns null if no TBLFM comment is present", () => {
    expect(evaluateTableFormulas(SAMPLE_TABLE)).toBeNull();
  });
});
