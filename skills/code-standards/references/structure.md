# Function and file structure, error handling

How a function is shaped, how a file is ordered, and how errors travel.

## Card: always

- Match the existing file's style, naming and structure before applying any rule here.

## Card

- One function, one responsibility, one level of abstraction; short and shallow (2-3 nesting levels at most).
- Validate inputs at the top with guard clauses that return an explicit error; the happy path stays unindented. A precondition folded into a loop or `if` condition skips the work and reports nothing.
- Surface errors explicitly, fail early, and release resources on every path.
- No dead code.

## Card: c

- `.c` order: `@file` banner, includes, types, `//& Public Variables`, `//& Private Variables`, `//& Private Function Prototypes`, `//& Public Functions`, `//& Private Functions`.
- Every `.h` has an `#ifndef <FILE>_H` guard (the basename in capitals plus `_H`) and an `extern "C"` block.
- Pack a struct whose layout is fixed by hardware, a wire frame, flash or DMA. Do not pack a plain in-memory struct: unaligned access can fault on Cortex-M0+.

## Functions

- **One responsibility, one level of abstraction.** If describing the function needs "and", consider splitting it.
- **Size.** Short enough to read on one screen. Length is a smell, not a limit: a long linear function can be fine, a short deeply nested one often is not.
- **Parameters.** Keep the list short. Past three or four, group related parameters into a struct.
- **Extract when a block needs a comment to say what it does.** The function name becomes the comment.

## Control flow

- **Guard clauses first.** Validate inputs and handle the error cases up front with early returns; the happy path stays at the lowest indentation.
- **Validate at the top, not in a loop or expression condition.** A precondition such as `buffer != NULL` belongs in a guard clause at function entry that returns an explicit error. Folded into a `for`, `while` or `if` condition it is re-checked every iteration, skips the work when it fails, and reports nothing.

```c
// WRONG - the guard hides in the loop; a NULL buffer runs zero iterations and reports success:
for (uint32_t i = 0U; (buffer != NULL) && (i < byte_count); i++) {  // every byte, when there is a buffer
    crc = crc_update(crc, buffer[i]);                               // fold one byte into the running CRC
}

// RIGHT - reject the bad input first, then a plain loop:
//- Input validation
if (buffer == NULL) {      // caller passed no buffer
    return CRC_ERR_PARAM;  // reject: nothing to hash
}

//- Hash each byte
for (uint32_t i = 0U; i < byte_count; i++) {  // every byte of the buffer
    crc = crc_update(crc, buffer[i]);         // fold one byte into the running CRC
}
```

An empty input (`byte_count == 0`) makes the loop run zero times. That is fine when empty is a valid no-op; when empty is an error, guard it too. Either way it is a deliberate guard clause.

- **Shallow nesting.** Two or three levels at most. Flatten with early returns, `continue`, `break`, or an extracted helper.
- **No dead code.** Delete unreachable branches. Commented-out code follows the table in `comments.md`.

## File organization

One concern per file. Group includes and remove the unused ones.

A `.c` file has a fixed order, so a reader meets the public API first and the helpers last:

1. `@file` banner, includes, then types and `#define`s.
2. `//& Public Variables`, then `//& Private Variables`.
3. `//& Private Function Prototypes` - forward declarations of the file's `static` functions, so the public functions can call them.
4. `//& Public Functions` - the exported definitions.
5. `//& Private Functions` - the `static` definitions.

```c
/**
 * @file backlight.c
 * @brief Backlight control.
 */
#include "backlight.h"

//& Private Variables
static uint8_t s_level;  // last brightness applied, in percent

//& Private Function Prototypes
static backlight_status_te backlight_apply(uint8_t pct);

//& Public Functions
backlight_status_te backlight_init(const backlight_cfg_ts* cfg) {
    //- Input validation
    ...
}

//& Private Functions
/**
 * @brief Push a duty-cycle percentage to the PWM channel.
 * @param[in] pct Duty cycle, 0..100.
 * @return Status code.
 */
static backlight_status_te backlight_apply(uint8_t pct) {
    ...
}
```

The public definition carries no doc-block: its contract is on the declaration in `backlight.h`. A `static` function's block sits at its definition, and its prototype above stays bare (`documentation.md`).

### Header files

Every `.h` has an include guard and an `extern "C"` block, so it can be included from C++:

```c
/**
 * @file backlight.h
 * @brief Backlight control API.
 */
#ifndef BACKLIGHT_H
#define BACKLIGHT_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/**
 * @brief Set up the backlight and its PWM sub-module.
 * @param[in] cfg Backlight configuration; must not be NULL.
 * @return Status code.
 * @retval BACKLIGHT_OK Backlight ready.
 * @retval BACKLIGHT_ERR_PARAM @p cfg is NULL.
 */
backlight_status_te backlight_init(const backlight_cfg_ts* cfg);

#ifdef __cplusplus
}
#endif

#endif  // BACKLIGHT_H
```

- The guard macro is the file basename in capitals plus `_H` (`ext_flash.h` gives `EXT_FLASH_H`), with no leading or trailing underscore: those are reserved identifiers.
- Order: `@file` banner, `#ifndef` / `#define`, includes, `extern "C"` open, the public declarations with their doc-blocks, `extern "C"` close, `#endif  // <GUARD>`.
- The header sits in the same folder as its source (`foldering.md`).

## Error handling

- **Surface, do not swallow.** No empty catch that hides a failure. An error ignored on purpose says why.
- **Fail early.** Validate at the boundaries - public entry points, parsing, I/O - so bad state does not travel.
- **A message helps the caller.** It says what failed and, where possible, which input was wrong or how to recover.
- **Exceptions are for exceptional cases.** Use return values or result types for expected outcomes where the language favors that.
- **Release resources on every path**, with the language's scoped mechanism (`finally`, `defer`, RAII, `with`, `using`).

## Packed structs

Some structs describe a byte layout fixed by an outside contract: a hardware register map, a wire or protocol frame, a flash or EEPROM record, a DMA descriptor. Such a struct is packed, because the compiler's default padding would move its fields:

```c
/** @brief One bootloader command frame, as it travels on the wire. */
typedef struct __attribute__((__packed__)) {
    uint8_t  command;  // operation the bootloader performs
    uint32_t address;  // target flash address; follows command with no padding
    uint16_t crc;      // CRC-16 over command and address
} boot_frame_ts;
```

- A plain in-memory struct is not packed. Packing forces unaligned access, which is slower and can hard-fault on Cortex-M0+.
- On Cortex-M0+, do not take a pointer to a packed member and dereference it as an aligned type; copy the field into a local first.
