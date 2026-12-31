# Welcome to Feuillet

Write Markdown and see it formatted **as you type**. Put the cursor on an *italic* word or a heading to see its symbols again.

[TOC]

## Text

**Bold**, *italic*, ~~struck~~, ==highlighted==, `code`, H~2~O and x^2^. A [link to Typora](https://typora.io) opens with Ctrl+click. Type `:tada:` for :tada:, and hover a footnote[^1] to read it.

> A quote, for a change of tone.

- A bullet list
  - with a second level
- Tab and Shift+Tab change the level

1. First
2. Second

- [x] Install Feuillet
- [ ] Write something

## An editable table

Click a cell, then press Tab to move on.

| Fruit  | Quantity | Price |
| ------ | :------: | ----: |
| Apple  | 4        | €2.40 |
| Cherry | 30       | €5.10 |

## Code and math

```python
def greet(name: str) -> str:
    return f"Hello {name}!"  # an example
```

Euler's identity is $e^{i\pi} + 1 = 0$, and an integral:

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

## A diagram

```mermaid
flowchart LR
  Idea --> Draft --> Review --> Publish
```

---

[^1]: Footnotes are gathered at the end of the exported document.
