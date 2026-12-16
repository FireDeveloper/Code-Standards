# Doc comments

The caller-facing contract written above a function or a type, or at the top of a file. It is a separate layer from the inline comments in `comments.md`: a doc comment states the contract, the inline comments describe the implementation. Both apply to the same function.

## Card: always

- Every function, type and file has a doc comment in the language's own format. Update it in the same edit as the code it describes, and put nothing between it and the declaration.

## Card

- A doc comment states the contract for a caller who will not read the body: the purpose, each parameter (direction, unit, range, nullability), the return value, every failure mode, and caveats such as side effects, thread-safety and ownership.
- Changing a function is a three-part edit: the code, its doc comment, and the labels at its call sites.
- Nothing sits between a doc comment and its declaration. A caller-facing note goes inside it; an implementation note goes into the body.
- Describe behavior once, where its doc comment lives. Elsewhere name the symbol (`see crc_update()`), so a rename breaks something visible.
- What a declaration is goes in its doc comment. A type takes one above it; a constant, global, field or enumerator is covered by its trailing label, or by a one-line doc comment when a label cannot hold it.
- The implementation narrative stays out: steps and reasons live in the body.

## Card: c

- Doxygen block form only: `/** ... */`. Never `///` or `//!`, which collide with the comment prefixes.
- A public function's block sits on its declaration in the header, and its definition carries none. A `static` function's block sits at its definition, and the private prototype stays bare. Never both.
- Tags: `@brief` (one imperative line), `@param[in|out]` for every parameter, `@return` unless the function is void, one `@retval` per distinct returned value, `@note` or `@warning` for what a caller must know.
- Every file opens with a `@file` and `@brief` banner.
- A type or macro takes a one-line `/** @brief ... */`.
- A tag's second sentence, or its overflow past 160 columns, continues on a line aligned under the tag's text.

## Function doc-blocks (C and C++)

```c
/**
 * @brief Seal an update request into the reset-persistent region.
 * @param[in] req Request to publish; must not be NULL.
 * @return Status code.
 * @retval BOOT_OK Request sealed and published.
 * @retval BOOT_ERR_PARAM @p req is NULL.
 * @note Call it last before the reset: nothing may write the region afterwards.
 */
boot_status_te boot_parameters_seal_request(const boot_update_request_ts* req);
```

- `@brief` - one imperative line.
- `@param[in|out] name` - every parameter, with its direction. Add the unit, the valid range and nullability where they matter.
- `@return` - what comes back and what it means. A void function has none.
- `@retval VALUE` - one per distinct returned value, error codes above all.
- `@note` / `@warning` - a caveat the caller must know.

**Placement follows the declaration a caller reads.** A public function's block sits on its declaration in the `.h`, because the header is what a consumer opens. Its definition in the `.c` carries no block. A `static` function has no declaration anywhere else, so its block sits at its definition and the `//& Private Function Prototypes` list stays bare. A contract written in both files is two contracts, and they drift.

## Types, constants and files

A type takes a one-line block above it. Its fields and enumerators are covered by their trailing labels:

```c
/** @brief One update request, laid out as the bootloader reads it from RAM. */
typedef struct __attribute__((__packed__)) {
    uint32_t magic;        // BOOT_REQUEST_MAGIC when the slot is populated
    uint8_t  command;      // action the bootloader takes after the reset
    uint32_t crc;          // CRC-32 over every field above
} boot_update_request_ts;
```

A constant, macro or global says what it is in its trailing label. When that takes a sentence, give it a one-line block instead:

```c
/** @brief Request slot the bootloader reads after the reset; kept out of .bss so startup does not clear it. */
static boot_update_request_ts s_shared __attribute__((section(".noinit")));
```

A `//?` is never the place to say what a declaration is; `//?` gives a reason (`comments.md`).

Every source and header file opens with a banner, and the `//&` regions follow it:

```c
/**
 * @file boot_parameters.c
 * @brief Update request handed from the application to the bootloader across a reset.
 */
```

`@file` and `@brief` are required. `@author`, `@date` and `@copyright` are added only where the project already uses them.

## Nothing between the doc comment and the declaration

The closing `*/` is followed by the declaration or definition line. No comment goes in between - not a plain `//`, not a `/* */`, not a prefixed one. The lint reports it.

| The note is... | Where it goes |
|---|---|
| Caller-facing: precondition, caveat, side effect, thread-safety, hazard | inside the block - `@note` / `@warning` |
| Implementation: why this order, why this constant, a hardware quirk | inside the body, at the line it applies to - a `//?`, the `//-` step or the trailing label |
| Deferred work | a `// TODO:` / `// BUG:` / `// TEST:` tag |

A `@file` banner is the exception in one way: a `//&` region header may follow it, because that is the file's structure. A loose note may not; put it in the banner as `@note`.

## What goes in, what stays out

In: the purpose, for a caller who will not read the body; each parameter's direction, unit, range and nullability; the return value and every `@retval`; the failure modes and when they occur; side effects, thread-safety, ownership, lifetime and re-entrancy.

Out: the step-by-step "how". That lives in the body as `//-` steps and trailing labels. Keep `@brief` to one line and do not restate the signature in prose.

## Keeping the contract bound to the code

A doc comment is a claim about code, and claims go stale.

- **Changing a function is a three-part edit**: the code, its doc comment, and the labels at its call sites, in the same edit. A signature change that leaves a caller's label saying the old thing is the drift that survives review.
- **Behavior is documented once**, where its doc comment lives. Another file that needs to mention it names the symbol (`see crc_update()`) and does not restate what it does. A restatement drifts silently; a named symbol breaks visibly when it is renamed or removed.
- **The mechanical half is checked for you.** `tools/check-comment-binding.js` runs at the end of each turn over what the turn changed, and over the whole repository in CI. It reports:
  - a `@param` that names no parameter, and a parameter with no `@param`;
  - `@return` on a void function, or a non-void function without one;
  - a `@retval` the body cannot produce;
  - a block on a definition whose header already declares the function;
  - a comment that still names a function, macro or variable the turn removed from the project.

Run it by hand with `node <plugin root>/tools/check-comment-binding.js --all`; the session-start block names the plugin root.

What it cannot judge is meaning: whether a label still describes what its line does. Before finishing an edit to a function, re-read its doc comment against the code.

## Per-language mapping

Doxygen is the form for C and C++. Other languages use their own doc format with the same content:

| Language | Doc format | Failure modes via |
|---|---|---|
| C / C++ | Doxygen `/** @brief @param[in\|out] @return @retval */` | `@retval` / `@throws` |
| JS / TS | JSDoc / TSDoc `/** @param @returns @throws */` | `@throws` |
| Python | Docstring (`"""..."""`), Google/NumPy/reST | `Raises:` |
| Rust | `///` rustdoc (Markdown) | `# Errors` / `# Panics` |
| Go | Sentence comment starting with the identifier name | prose |
| Java / C# | Javadoc / XML doc (`/** */`, `///`) | `@throws` / `<exception>` |

Avoiding `//!` and `///` is a C and C++ rule only: there those tokens collide with the comment prefixes.

## Line breaks

A doc comment follows the same rule as every comment: one sentence per line, wrapped only at 160 columns. A tag's second sentence or its overflow continues aligned under the tag's text, so the pad after `*` is as wide as `@note ` (or `@brief `, `@param[in] x `, `@retval FOO `). The worked example is under *Line breaks* in `comments.md`.

## Why

- **Why the header.** A contract is read by the person calling the function, and that person opens the header. Putting the block there, and only there, leaves one copy to keep true.
- **Why the same edit.** A doc comment that is updated "later" is updated never. The moment the signature changes is the only moment the author still knows exactly what changed.
