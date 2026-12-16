# Naming

How things are named. The card holds the rules; the sections below hold the edge cases.

## Card

- A name says what the thing is or does; a good name makes a comment unnecessary. Its length follows its scope.
- Booleans read as predicates (`is_valid`, `has_access`), without a negative in the name.
- No encoded types (`str_name`) and no noise words (`data`, `info`, `manager`, `helper`).
- No abbreviation a newcomer would not recognise. Established acronyms keep their capitals.
- Follow the language's own casing idiom; consistency inside a file comes first.

## Card: c

- `lower_snake_case` for functions, variables, parameters and fields; `UPPER_SNAKE_CASE` for macros, constants and enumerators.
- C types are `snake_case` with a suffix: `_ts` for a struct, `_te` for an enum, `_t` for any other typedef. C++ classes are `PascalCase` and namespaces `snake_case`.
- Acronyms and proper nouns keep their capitals inside a snake name: `read_SD_block`, `verify_Acme_CRC`.
- Every C function is `<file-basename>_<verb>`: `backlight.c` holds `backlight_set_brightness`, static helpers included. A C++ method takes no prefix; its class names it.
- File names are snake_case; a C++ class file is the class name in snake_case.

## C and C++ casing

In `.c`, `.cpp`, `.h` and `.hpp`, words are separated with underscores. The case depends on the kind of identifier:

| Kind | Casing | Example |
|---|---|---|
| Functions, variables, parameters, struct fields | `lower_snake_case` | `spi_init`, `rx_buffer` |
| `#define` / macros / constants / enumerators | `UPPER_SNAKE_CASE` | `FLASH_SECTOR_TOTAL`, `STATUS_OK` |
| C struct type | `snake_case` + `_ts` | `boot_update_request_ts` |
| C enum type | `snake_case` + `_te` | `boot_status_te` |
| Any other C typedef (union, function pointer, scalar) | `snake_case` + `_t` | `crc_feed_t` |
| C++ classes / structs / enums / typedefs | `PascalCase` | `FlashDriver` |
| C++ namespaces | `snake_case` | `nvm_drv` |

C and C++ types differ on purpose: a C type carries a suffix that says what it is, a C++ type is `PascalCase`. In C++ keep the suffixes only for C-compatible typedefs shared with C headers. Functions, variables and methods are `snake_case` in both.

### Acronyms and proper nouns keep their capitals

```c
read_SD_block();
SPI_transfer();
verify_Acme_CRC();
UART_send_byte();
```

Established acronyms: `SPI`, `UART`, `USART`, `I2C`, `SD`, `USB`, `DMA`, `ADC`, `DAC`, `GPIO`, `CRC`, `PWM`, `HEX`, `NVM`, `RTC`, `PLL`. An abbreviation a newcomer would not recognise is not on the list: spell it out.

### Files

File names are snake_case: `sensor_frame.c`, `ring_buffer.h`. A file named after an acronym keeps its capitals (`UART.c`).

A C++ class file is the class name in snake_case, and the pair sits in one folder: `class FlashDriver` lives in `flash_driver.hpp` and `flash_driver.cpp`. One class per pair. Where the pair goes is in `foldering.md`.

## Functions

A C function is named `<file-basename>_<verb-phrase>`. The prefix says where the symbol comes from at every call site, and it covers every function in the file, `static` helpers included.

- `backlight.c` holds `backlight_init`, `backlight_on`, `backlight_set_brightness`.
- `ext_flash.c` holds `ext_flash_read`, `ext_flash_erase_sector`.
- `UART.c` holds `UART_send_byte`.

After the prefix comes a verb, and the result where it helps (`backlight_set_brightness`, not `backlight_brightness`). A function that only reads does not sound like it writes, and the reverse.

The prefix is a C free-function rule. A C++ method is already named by its class (`FlashDriver::read_page`), so it takes none; free functions and C-compatible APIs in a `.cpp` still do.

A library with state or config also exposes `_init` and `_deinit` (`project-structure.md`).

## Principles

- **What it is, not how it is stored.** `elapsed_ms`, not `t`; `retry_count`, not `n`.
- **Length follows scope.** `i` is fine in a three-line loop; a module-level name is spelled out.
- **Predicates.** `is_empty`, `has_access`, `can_retry`; prefer `is_enabled` to `is_not_disabled`.
- **No name that lies.** A `get_x` that also writes, or a `list` that is a set.
- **One meaning per name** within a scope.

## Other languages

Outside C and C++, follow the language's own idiom:

- `camelCase` - variables and functions in JS/TS, Java, C#.
- `PascalCase` - types and classes; exported identifiers in Go; C# methods.
- `snake_case` - variables and functions in Python and Rust.
- `SCREAMING_SNAKE_CASE` - constants in most languages.
