# Comments

How comments are written, in every language. A language that comments with `#` uses `#` where C uses `//` (see *Per-language* below); nothing else changes.

There are three kinds of comment and they never combine in one comment: a **prefixed** comment on its own line, a **trailing label** after code, and a **tag** for deferred work. The full worked module is `examples/boot_parameters.h` and `examples/boot_parameters.c`.

## Card: always

- Own-line prefixes: `//&` file region, `//-` step inside a function, `//^` a group of two or more `//-`, `//?` the non-obvious why, `//!` a one-line hazard. `//?` and `//!` are rare.
- Every statement line ends with a plain `//` label that stands alone: what the line establishes, in the domain's words.
- Deferred work is a `// TODO:`, `// BUG:` or `// TEST:` tag.
- Comment wording: concrete and short, one sentence per line (wrap only at 160 columns), no filler, no count of what the repo contains.

## Card

- A prefixed comment stands on its own line; a plain `//` comment trails code. The prefix decides the shape.
- `//&` names a file region and sits between functions. `//-` and `//^` sit inside a function.
- `//-` heads each step of a function. A step is a purpose, not a statement: lines that serve one purpose share one header. Use `//^` only to group two or more `//-` steps in a long function.
- `//?` answers "why is it this way?": the reason a reader would otherwise change the code wrongly. If you cannot name the question it answers, write none. What a declaration is goes in its doc comment, not in a `//?`.
- `//!` marks a hazard: something breaks if the line is ignored. One line, with nothing explaining it underneath.
- Every statement line carries a trailing label: a claim about that line a reviewer can check against the code. It stands alone - no `likewise`, no `its ...`, no single word.
- What the label states depends on the line:
  - declaration, field, enumerator: what it holds, with unit or range;
  - assignment, call: the effect, in the domain's words;
  - `if`, loop header: what the condition means;
  - `return`, `break`, `continue`: the outcome and its cause (`reject: no such slot`);
  - a value or step taken from a spec: the clause or datasheet section.
- A statement line ends a statement or opens a block inside a body; fields and enumerators count. Lone braces, `else`, preprocessor lines, `case` labels, signatures and prototypes take no label.
- A label that needs "because" is a `//?` above the line.
- Deferred work is a tag (`// TODO:`, `// BUG:`, `// TEST:`), never a freeform note.
- Delete commented-out code unless a comment above it says why it stays, or it sits in `#if 0`.

## Card: prose

- Short, direct, concrete: name the real thing (register, flag, unit, state, error), present tense, one idea per comment.
- No filler and no first person (`basically`, `in order to`, `note that`, `we`, `this function`); never restate syntax or explain the language.
- One sentence per line; wrap only at 160 columns. No formatter rejoins a comment, so an early break is permanent.
- No count of what the repo contains (`three bitsets`). A number that is a value stays (a size, an offset, a timeout).

## The shapes

| Comment | Meaning | Where | Shape |
|---|---|---|---|
| `//&` | File **region** (`Public Variables`, `Private Variables`, `Private Function Prototypes`, `Public Functions`, `Private Functions`) | Between functions | Own line |
| `//-` | **Step** of a function | Inside a function | Own line, above the step |
| `//^` | **Group** of two or more `//-` steps | Inside a long function | Own line, above the group |
| `//?` | **Why**: the reason behind code a reader would otherwise change | Anywhere | Own line, above the code |
| `//!` | **Hazard**: something breaks if it is ignored | Anywhere | Own line, one line |
| plain `//` | **Label** on a statement line | After the statement | Trailing |
| `// TODO:` `// BUG:` `// TEST:` | **Tag** for deferred work | Anywhere | Own line or trailing |

A prefixed comment is never trailing, and a plain `//` is never on its own line (a tag is the one plain comment that may be). `//&` never appears inside a function; `//-` and `//^` never appear outside one.

## The trailing label

Every statement line carries a label. The label says what the programmer meant; the code is what happens. A difference between the two is the signal the labels exist to produce: either the code is wrong, or the reader would have misread it. That only works when each label is a claim that can be checked against its own line.

```c
boot_status_te boot_parameters_seal_request(const boot_update_request_ts* req) {
    //- Input validation
    if (req == NULL) {          // caller passed no request
        return BOOT_ERR_PARAM;  // reject: nothing to seal
    }

    //- Build the record locally
    //? The CRC must cover exactly the bytes the bootloader reads, so the record is sealed in a local copy before any of it is published.
    boot_update_request_ts local;                                // record under construction
    memset(&local, 0, sizeof(local));                            // clear every byte the CRC covers
    local.magic   = BOOT_REQUEST_MAGIC;                          // mark the slot populated
    local.command = req->command;                                // carry over the requested action
    local.flags   = req->flags;                                  // carry over the option bits
    memcpy(local.payload, req->payload, sizeof(local.payload));  // copy the update instructions
    local.crc = boot_parameters_crc(&local);                     // seal the record with its CRC

    //- Publish the record
    s_shared = local;  // hand the sealed record to the bootloader
    //! The reset must not overtake this store: keep the barrier.
    __DSB();         // drain the write buffer before the caller resets
    return BOOT_OK;  // request sealed and published
}
```

### A label stands alone

A label is read next to its line, often out of order, in a diff or a search result. It must make sense there. These are the labels that fail, with what the line needed:

| Line | Instead of | Write |
|---|---|---|
| `return;` | `// done` | `// frame complete: nothing left to parse` |
| `return STATUS_ERR_PARAM;` | `// refused` | `// reject: index past the slot table` |
| `saved_handler = engine_handler();` | `// likewise` | `// keep the report handler to restore after the run` |
| `size_t inner_length;` | `// its length` | `// bytes in the inner frame, header excluded` |
| `bench_settle();` | `// out` | `// let the queued frames leave the bus` |
| `CRC_reset();` | `// reset the CRC` | `// clear the accumulator the last frame left` |

A single word, `likewise`, or a pronoun pointing at the line above is a label that says nothing alone. If the line truly repeats the one above, say what this line establishes; there is always something, or the line would not be there.

### What the label states

| Line | The label states | Example |
|---|---|---|
| declaration, field, enumerator | what it holds, with unit or range | `uint16_t timeout_ms;  // idle time before the slot is freed, in ms` |
| assignment, call | the effect, in the domain's words | `slot->owner = client;  // bind the slot to this client` |
| `if`, loop header | what the condition means | `if (index >= slot_count) {  // index past the slot table` |
| `return`, `break`, `continue` | the outcome and its cause | `return STATUS_ERR_PARAM;  // reject: no such slot` |
| a value or step taken from a spec | the clause or datasheet section | `frame[1] = 0x03U;  // Read Holding Registers, Modbus Application Protocol 6.3` |

The label never restates syntax (`increment i`, `call sensor_read`) and never names what the line involves instead of what it does.

### Which lines take a label

A statement line ends a statement or opens a block inside a body. Fields and enumerators count too.

No label: a lone brace, `else`, a preprocessor line, a `case` label, a function signature, a prototype. A signature and a prototype are covered by their doc comment.

A label that needs "because" has become a reason. Move the reason into a `//?` above the line and leave the label to say what the line does.

Write the label after the statement and leave the columns to the formatter (`formatting.md`).

## Steps: `//-` and `//^`

A function body reads as a sequence of steps, each headed by a `//-` and separated from the next by a blank line. A reader scans the headers to see what the function does before reading any line of it.

A step is a purpose, not a statement. Lines that serve one purpose share one header, however many they are. A guard clause is a step; so is a one-line return when it is the function's whole result.

Wrong - a header per statement, so the outline lists every line and shows nothing:

```c
//- Declare the record
boot_update_request_ts local;      // record under construction
//- Clear the record
memset(&local, 0, sizeof(local));  // clear every byte the CRC covers
//- Set the magic
local.magic = BOOT_REQUEST_MAGIC;  // mark the slot populated
```

Right - one header for the purpose those lines share: `//- Build the record locally`, as in the function above.

`//^` groups steps. It is correct only when it has two or more `//-` steps beneath it; a block with no `//-` of its own is a `//-`, however large it is.

```c
//^ Assemble the update record
//- Build the record locally
...
//- Validate the payload bounds
...
//^ Commit the record to flash
//- Erase the target slot
...
//- Write back and verify
...
```

Headers are short phrases with a capital first letter and no full stop.

## `//?` and `//!`

`//?` answers one question: why is it this way? It carries the reason a reader would otherwise change the code wrongly - a hardware quirk, a constraint, a deliberate trade-off. Name the question before writing one. If you cannot state it in a sentence, the code needs no `//?`.

`//!` marks a hazard: if a reader ignores this line, something breaks. Most files have none. Between the two, a comment that explains is a `//?`; that settles which prefix it takes, not whether it should exist.

Wrong - `//!` used as a title for the explanation beneath it:

```c
//! Reset the CRC unit before each frame
//? The accumulator is not auto-cleared, so a stale seed fails valid frames
CRC_reset();  // clear the accumulator the last frame left
```

Right - one hazard line, nothing beneath it:

```c
//! A stale CRC accumulator fails valid frames: reset it before each one.
CRC_reset();  // clear the accumulator the last frame left
```

Wrong - an explanation marked as a hazard, and several lines of it:

```c
//! Endianness used to pack byte/halfword arrays into the wider CRC feed unit.
//! CRC_ENDIAN_LITTLE / CRC_ENDIAN_BIG come from crc_endian.h (included before this file).
//! Use CRC_ENDIAN_LITTLE (the Cortex-M0+ native order) so the u8/u16/u32 entry points agree.
#define CRC_ENDIAN CRC_ENDIAN_LITTLE
```

Right - the reason, in one line; the option table belongs in the config header's doc comment:

```c
//? LITTLE is the Cortex-M0+ native order, so the u8/u16/u32 entry points agree.
#define CRC_ENDIAN CRC_ENDIAN_LITTLE
```

Wrong - a `//?` that says what a declaration is:

```c
//? One connection slot in the server's table.
typedef struct {
```

Right - that is the declaration's doc comment (`documentation.md`):

```c
/** @brief One connection slot in the server's table. */
typedef struct {
```

A `//?` in a library must still make sense when the library is lifted into another project: it never leans on context that exists only in `Application/`.

## Tags

| Tag | Meaning |
|---|---|
| `// TODO:` | Unfinished work to come back to |
| `// BUG:` | A known defect, flagged in place |
| `// TEST:` | A test gap |

The list is complete. A tag is `// TAG: text`, on its own line or trailing a statement, and never carries a prefix. It is written with the space because that is how the formatter leaves it.

Any "come back to this" note is a tag, so it can be listed and found: `// TODO: validate on hardware`, not `/* validate on hardware */`.

## Wording

A comment is read by someone scanning fast.

- One idea per comment, present tense.
- Name the real thing - the register, flag, unit, state, error code, buffer - in the domain's words.
- No filler, no hedging, no first person. `hooks/lint-comments.js` holds the list and reports each use.
- Length follows content. A comment longer than the line it describes usually explains the wrong thing.

| Instead of | Write |
|---|---|
| `// Assign the local copy to the shared variable so it is visible` | `// hand the sealed record to the bootloader` |
| `// Make sure to commit to RAM before the caller performs a reset` | `// drain the write buffer before the caller resets` |
| `// This function basically handles the invalid input case` | `// reject: nothing to seal` |
| `// Loop over all the bytes in order to compute the checksum` | `// fold one byte into the running CRC` |
| `//? We utilize a local copy here for robustness` | `//? The CRC must cover exactly the bytes published, so the record is sealed in a local copy first.` |

## Counts

Do not write a number that counts what the repository contains - in a comment, in prose, in a heading or in a table cell. A count is a second copy of a fact the code already holds, and it is wrong the moment something is added or removed.

The test: would this number change if someone added or removed one? If so, drop it and name what enumerates the set (`the presets below`, `every channel in the table`). A number that is a value stays: a size, an offset, a timeout, a register width, a protocol constant.

The lint reports a suspected count. It cannot always tell `three bitsets` from `three bytes`, so judge each report against the test.

## Line breaks

One sentence per line, and a line wraps only when it reaches 160 columns (indent and prefix counted). No formatter rejoins a comment, so a line broken at column 80 stays broken.

An abbreviation (`e.g.`, `i.e.`, `etc.`) and a leading list marker (`2. `, `a) `) do not end a sentence:

```c
// NOT this - the marker and the abbreviation were treated as sentence ends:
// 2.
// Only C/C++ files.
 * @param[in] type_key The published type name, e.g.
 *            "switch".

// this:
// 2. Only C/C++ files.
 * @param[in] type_key The published type name, e.g. "switch".
```

A wrap does not strand a word or two on the last line; pull words down from the line above.

```c
// NOT this - one sentence chopped at ~90 columns:
//? Asked at every boundary rather than once at creation, because the answer decides
//? several different things: whether a default is applied, whether a write is
//? accepted, and whether the key appears in a document.

// this - wrapped only where it reaches 160:
//? Asked at every boundary rather than once at creation, because the answer decides several different things: whether a default is applied, whether a write is
//? accepted, and whether the key appears in a document.
```

In a doc comment, a tag's second sentence or its overflow continues on a line aligned under the tag's text, never as a bare `* ` line:

```c
/**
 * @note The capability arrives here rather than through a setter because it decides which keys exist, and init_storage() lays down every declared default the
 *       moment it runs.
 *       A setter would have to come before that, which is a constructor in all but name.
 */
```

## Commented-out code

| Situation | Action |
|---|---|
| Dead code in `//` or `/* */` with no explanation | Delete it |
| Dead code with a comment above saying why it stays | Keep it |
| Code disabled with `#if 0 ... #endif` | Keep it |

## Per-language

| Language family | Line token | Prefixes | Tags | Label |
|---|---|---|---|---|
| C, C++, JS/TS, Java, C#, Go | `//` | `//& //^ //- //! //?` | `// TODO:` `// BUG:` `// TEST:` | plain `//` |
| Python, shell, YAML, Dockerfile, Make, TOML | `#` | `#& #^ #- #! #?` | `# TODO:` `# BUG:` `# TEST:` | plain `#` |

Rust reads `//!` and `///` as its own doc comments, so the `//!` prefix is not used there. For a language with only block comments, use its nearest line-comment form.

## Scope

Where the standard applies - `USER CODE` blocks, the path tiers, `.codestyle-ignore` - is in `project-structure.md`.

## Why

- **Why a label on every line.** The label and the code are two statements of the same thing, written at the same moment. Reading them against each other is a review that costs nothing to set up: a mismatch is either a bug or a misreading caught early. Full coverage is what makes that work; a label that says nothing alone removes the check for its line while still costing a reader's attention, which is why filler is treated as a fault.
- **Why prefixes.** An editor extension colours each comment by the character after the comment token, so regions, steps, reasons and hazards are visible at a glance. The prefix also has to carry its meaning as plain text, for the reader who does not have the extension.
- **Why `//!` is rare.** An alarm that goes off on every file is ignored. The hazard prefix keeps its value only by being used for the few lines where ignoring it breaks something.
- **Why tags.** A separate tool lists every `TODO`, `BUG` and `TEST` in the project. A note written any other way is invisible to it.
