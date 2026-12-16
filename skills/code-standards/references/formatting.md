# Formatting

Layout belongs to the formatter. Write the code, and let the tool for that language lay it out.

## Card: always

- The project's formatter owns layout and runs after each edit; do not hand-align. Source is ASCII, and the em and en dash are not used anywhere, docs included.

## Card

- Each language follows its own formatter: clang-format where a `.clang-format` sits above the file, gofmt for Go. A language with no formatter here is left as written.

## Card: c

- The `.clang-format` is one canonical file, shipped at the plugin root and copied into every project verbatim. Do not hand-write or trim one. A project copy whose settings differ is drift: report it and offer to sync, without overwriting it.
- One statement per line, however long: `ColumnLimit` is 0, so a statement you break stays broken. A macro stays on one line too.
- The opening `{` sits on the statement line, before the trailing label.
- A Cube file is formatted only inside its `USER CODE` blocks.

## The canonical `.clang-format`

There is one team `.clang-format`, and it ships at the plugin root:

```
<plugin root>/.clang-format
```

Every project uses that exact file. A project that has none - a new repo, a fresh Cube export - gets it copied to the repo root, byte for byte:

```
cp "<plugin root>/.clang-format" "<repo root>/.clang-format"
diff "<plugin root>/.clang-format" "<repo root>/.clang-format"   # must print nothing
clang-format --style=file --dump-config > /dev/null              # must load cleanly
```

A hand-written or reduced config drops most of the standard without saying so - the trailing-label alignment (`AlignTrailingComments`, `AlignConsecutive*`), `QualifierOrder`, `InsertBraces`, `NumericLiteralCase`, `SeparateDefinitionBlocks`, `EnumTrailingComma` - and two projects then format differently. Knowing a few of its keys is not a substitute for the file.

When a key has to change, change the canonical file in the plugin: a versioned, reviewed change for the whole team, never one project's copy.

Adding or syncing a `.clang-format` is a normal edit. Say you are doing it, and leave staging to the developer.

## Writing C and C++

- **Do not hand-align.** The config aligns consecutive assignments, declarations and trailing comments, which is what turns the labels into columns. Write the label after the statement and leave the spacing to the formatter.
- **One statement per line.** `ColumnLimit` is 0 and clang-format does not reflow, so a statement broken across lines stays broken. Write each statement on one line, however long: a call, an expression, a declaration, and a function signature with its parameter list. A wrapped signature is the common case and the one that looks deliberate, because clang-format aligns the continuation under the first parameter; that alignment is the formatter tidying a break you made.

```c
// write this (one line, however long):
uint32_t word = CRC_WORD_FROM_BYTES(b[i], b[i + 1U], b[i + 2U], b[i + 3U]);  // pack the quad into one feed word

// NOT this (hand-wrapped; clang-format leaves it broken):
uint32_t word = CRC_WORD_FROM_BYTES(b[i], b[i + 1U], b[i + 2U],
                                    b[i + 3U]);  // pack the quad into one feed word
```

A one-per-line aggregate initializer is a separate, deliberate style; a line ending in `{` or `\` is exempt. The rule is about C and C++ only: a language whose formatter reflows (prettier, gofmt, black) follows that formatter.

- **Macros stay on one line.** Use `\` only for a macro that really spans statements, such as a `do { ... } while (0)` body.

```c
// write this:
#define CRC32_CONFIG_ZLIB  {0x04C11DB7UL, 0xFFFFFFFFUL, ..., 0xFFFFFFFFUL}

// NOT this (needless continuation):
#define CRC32_CONFIG_ZLIB \
    {0x04C11DB7UL, 0xFFFFFFFFUL, ..., 0xFFFFFFFFUL}
```

- **The opening brace attaches.** Put `{` on the statement line, before the trailing label. clang-format will not move a brace across a comment, so a label followed by `{` on the next line stays that way.

```c
// write this:
if (req == NULL) {  // caller passed no request

// NOT this:
if (req == NULL)  // caller passed no request
{
```

## What runs after an edit

`hooks/post-edit.js` runs after every Write and Edit. It formats the file with the formatter for its language, then lints the lines the edit changed. It is best-effort, never blocks an edit, and is silent when there is nothing to say.

A C or C++ file is formatted when a `.clang-format` (or `_clang-format`) sits somewhere above it and a clang-format binary is found. A Go file is formatted with `gofmt` when it is on `PATH`. A file outside the project and outside any repository is left alone, and so is anything under `Drivers/` or `Middlewares/`.

The hook speaks up, once per session per issue, when something needs doing:

- **no `.clang-format` in the project** - formatting is off; the message names the canonical file and where to copy it;
- **a setting in the project's `.clang-format` differs from the canonical one** - reported with the settings that differ, and the edit is still formatted with the project's own config; comments, blank lines and line endings are not compared;
- **clang-format or gofmt not found**;
- **the formatter failed** - for clang-format, almost always a config the installed version cannot load.

### Which clang-format

1. The one bundled with the plugin, `bin/<platform>-<arch>/clang-format`, pinned to 22.1.8 so the whole team gets identical output.
2. `clang-format` on `PATH`.
3. The newest VS Code C/C++ extension bundle under `~/.vscode*/extensions/ms-vscode.cpptools-*/LLVM/bin/`.

The canonical config uses keys that need version 22 or later, so an older binary fails to load it. `win32-x64` and `linux-x64` ship today; the LLVM license is in `bin/LICENSE-clang-format.md`.

### Cube and generated files

- Files under `Drivers/` or `Middlewares/` are never formatted.
- A file with `USER CODE BEGIN` / `USER CODE END` markers is formatted only inside those blocks (`clang-format --lines=<start>:<end>`), so Cube can still regenerate the rest.
- A file under `Core/` with no markers is generated from top to bottom and is left alone.
- Any other file is formatted whole.
- Line endings stay as the file has them (`LineEnding: DeriveLF`), so formatting one block of a CRLF file cannot leave it mixed. What the repository stores is decided by its `.gitattributes`.

## By hand

```
clang-format -i --style=file <file>                          # a whole user file
clang-format -i --style=file --lines=<start>:<end> <file>    # the interior of one USER CODE block
```

## If formatting is not happening

The hook is registered when a session starts. After installing or updating the plugin, start a new session (in Claude Code, `/reload-plugins` does the same). Codex also asks you to approve the plugin's hooks in `/hooks` before it runs them.

Look for a `[code-standards]` message: the project has no `.clang-format`, its config differs from the canonical one, the binary is missing, or the config is invalid for the installed version. When it matters that a file is formatted, run `clang-format -i --style=file <file>` yourself.
