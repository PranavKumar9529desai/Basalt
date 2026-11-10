# Fixture — one instance of every construct

Minimal by design: each construct appears once, with no long prose, so a
measurement run is fast and the values are stable enough to diff.

---

## Headings

# Heading 1

## Heading 2

### Heading 3

#### Heading 4

##### Heading 5

###### Heading 6

## Inline text

Plain text with **bold**, _italic_, _**bold italic**_, ~~strike~~, ==highlight==,
`inline code`, and a [markdown link](https://example.com).

## Wiki links

[[Fixture Target]] and [[Fixture Target|Aliased link]] and ![[Fixture Target]].

## Lists

- bullet one
- bullet two
  - nested bullet

1. ordered one
2. ordered two

- [ ] open task
- [x] done task

## Quote

> A quoted paragraph.
> A second quoted line.

## Callout

> [!note] Callout title
> Callout body text.

## Code

```js
const x = 1;
function f() {
  return x;
}
```

```
plain fenced block
```

## Table

| Left | Center | Right |
| :--- | :----: | ----: |
| a    |   b    |     c |
| d    |   e    |     f |

## Math

Inline math $a^2 + b^2 = c^2$ and display math:

$$
\int_0^1 x^2 dx
$$

## Rule

---

## Escape

An escaped \*asterisk\* and an escaped \_underscore\_.
