# Foldering and file placement

Where a file goes, and what the folders are called, is a design decision; treat it with the care you would give an API. A reader meets the tree before the code. If the folder names say where a feature lives, the codebase explains itself; if they do not, every change starts with a search.

Read this before creating a file or a folder, and before proposing a move. It pairs with `project-structure.md` (the tiers), `naming.md` (how names are spelled) and `structure.md` (what goes inside a file).

## Card

- A header lives beside its source in one module folder, which is the include path. No `include/`, `inc/`, `Inc/`, `headers/`, `public/` or `api/` tree, and no mirrored `src/` + `include/` layout.
- A C++ class is one snake_case `.hpp` / `.cpp` pair; a helper class gets its own pair beside it; inline and template bodies go in `.inl` / `.ipp` beside the header.
- Name a folder after the concept it owns, not after a bucket (`utils`, `common`, `misc`, `helpers`), a file type or a layer.
- Stay flat until nesting is earned: nest only for a sub-concept of two or more pairs, keep the depth at about 3 below the tier, and keep siblings the same kind of thing.
- Before creating a module or folder, state the placement: path, tier, flat or nested, and why.
- Flag a bad existing structure with a proposed move; do not restructure it unasked.

## A header lives beside its source

**A module's header and source sit in the same folder.** `.h` next to `.c`, `.hpp` next to `.cpp`. Always, in all user code, in every language that has the split.

```
Libraries/ring_buffer/
    ring_buffer.c
    ring_buffer.h        <- right here, next to its source
```

**Banned in user code:** a separate header tree of any name - `include/`, `inc/`, `Inc/`, `headers/`, `public/`, `api/` - and any mirrored layout that duplicates the directory structure twice (`src/foo/bar.c` + `include/proj/foo/bar.h`).

```
Libraries/sensor/        WRONG - the old style
    include/
        sensor.h
    src/
        sensor.c
```

Why the pair stays together:

- **One place to look.** Reading or changing a module means opening one folder, not hopping between two trees.
- **A module moves as a unit.** Rename, relocate, delete, or promote it to a submodule with one `git mv`; nothing is left behind in a parallel tree.
- **No tree to keep in sync.** A mirrored hierarchy silently drifts - a moved source with a stranded header is invisible until a build breaks.
- **The build gets simpler, not harder.** The module folder *is* the include path: `target_include_directories(<lib> PUBLIC <module dir>)`, and consumers write `#include "ring_buffer.h"`. Project and library headers use `"..."`; toolchain, CMSIS/HAL and vendor headers use `<...>`.

**Exempt, and not a pattern to copy:** `Core/` (Cube generates its own `Src/`+`Inc/` split), `Drivers/`, `Middlewares/`, and any tree carrying a `.codestyle-ignore`. Those are hands-off; their layout says nothing about ours.

A header with no source anywhere is fine - a pure interface, macro or template header is a legitimate single file.

## File pairs

### C

`<module>.c` + `<module>.h`, one cohesive concern per pair. Every function in the file carries the file-basename prefix (`ring_buffer_push`) - see `naming.md`.

### C++

**One class per file pair; snake_case file names, PascalCase class:**

```
Libraries/flash_driver/
    flash_driver.hpp     // class FlashDriver  - the library's public surface
    flash_driver.cpp
    flash_page.hpp       // class FlashPage    - internal, not public API
    flash_page.cpp
```

- File names stay snake_case (`naming.md`); the class inside is `PascalCase`. The file name is the class name in snake_case - `FlashDriver` -> `flash_driver.hpp`.
- Internal helper classes get their own pair **in the same module folder**. They are implementation, not API: keep them out of the umbrella header and behind an internal namespace (snake_case, per `naming.md`).
- **No `impl/` or `detail/` folder** for one module's internals - a namespace does that job without a folder that means nothing to a reader.
- Heavy inline or template bodies belong in `<name>.inl` / `<name>.ipp` **beside the header** that includes them - never in a separate tree.
- The library still exposes **one umbrella header** the consumer includes; the other pairs are internal (see the Library API contract in `project-structure.md`).

## Foldering is a design decision

There is no golden rule to follow here, so **think like the senior developer who hands this repo to a new colleague tomorrow.**

> The test: can someone who has never seen this repo find the code for a feature from the folder names alone, first try?

Work through it in this order:

1. **Tier first.** `Libraries/` if the code would work in another project given its config; `Application/` if it is this product's behavior or orchestration. The litmus test and the dependency rule are in `project-structure.md`.
2. **Name the concept, not the mechanism.** A folder is named after the domain thing it owns - `battery`, `display`, `bootloader`, `modbus`, `ota_update`. Never after a mechanism or a bucket (`utils`, `helpers`, `common`, `misc`, `managers`, `handlers`), and never after a file type or a layer (`headers`, `sources`, `models`, `controllers`).
3. **Stay flat until nesting is earned.** A folder exists when there is something to group. One pair with no internals does not need a folder of its own; a module with a public surface plus internal pairs does. Pick one convention per project and hold it - do not mix "flat pairs" and "folder per pair" in the same tier.
4. **Nest only for cohesion.** A subfolder is justified when it holds a sub-concept of 2+ file pairs that a reader would look for as a unit. A subfolder for one file is noise.
5. **Budget the depth.** Aim for at most ~3 levels below the tier folder. Deeper usually means a missing library boundary: that subtree wants to be its own `Libraries/` module.
6. **One folder, one nameable concept.** If naming it needs an "and", it is two folders.
7. **Keep siblings symmetrical.** Siblings should be the same *kind* of thing - all feature modules, or all libraries. A feature folder standing next to a file-type folder is a smell in both.
8. **Structure follows the code.** When a module outgrows its name or its home, rename or move it (with approval - see below). A stale folder name is a lie that costs every future reader.

Tests and examples live with their module (`crc/tests/`, `crc/example/`) unless the project already has a test tree - then match what exists. Matching a project's established structure always beats importing a "better" one.

## Smells and their fixes

| Smell | Why it hurts | Fix |
|-------|--------------|-----|
| `include/` / `inc/` / `headers/` tree | pair split across two trees; drifts | header beside its source |
| `utils/`, `common/`, `misc/`, `helpers/` | means nothing; becomes a dumping ground | name the concept, or fold into the module that uses it |
| `models/`, `controllers/`, layer folders | layering is not the domain in embedded code | group by feature/domain |
| A folder per single file, repeated | all structure, no content | keep those pairs flat |
| A folder that only contains folders | a pass-through level to click past | collapse it, or give it real content |
| Flat folder that reads as two concepts | the split was never made | split it once the second concept is real |
| Same concept in two tiers (`Application/flash/` + `Libraries/flash/`) | nobody can tell which is which | rename to the role (`flash_map` vs `ext_flash`) or merge |
| `config/` inside a `Libraries/` module | project config in a shared submodule | the filled-in config lives in `Application/`; the library ships an example (`project-structure.md`) |
| Depth of 5+ under a tier | a library boundary is missing | promote the subtree to its own module |

## Declare, then create

Placement is part of the work, not an afterthought:

- **Creating a new module or folder:** say the decision first, in a line or two - the path, the tier and why, and why flat vs nested. Then write the files.

  ```
  Adding a CRC codec:
    -> src/proj/Libraries/crc/crc.c | crc.h
       Libraries: reusable, self-contained, no Application dependency.
       Flat: one concern, one pair, no internals - a subfolder would be noise.
  ```

- **Adding to an existing, well-structured module:** no ceremony. Match what is there.
- **Never invent a new top-level folder silently.** A new tier-level folder is a structural change: propose it.
- **Never split a header from its source**, whatever the surrounding project does outside the exempt trees.

## Existing structure: flag, propose, do not restructure

Finding a bad layout is not permission to fix it.

- **Flag it** with the concrete problem and the proposed target path.
- **Wait for approval** before moving anything. Restructuring rewrites paths for every other developer and every build script.
- **Move with `git mv`** so history follows the file, and update the includes and build files in the same change.
- A `Libraries/` submodule is a **separate repo**: a move there is a commit in that repo - and per the workflow rule, only when the user explicitly asks.
- **Never restructure `Core/`, `Drivers/`, `Middlewares/`** or a `.codestyle-ignore` tree.

## Worked example

Bad - old style, layers and buckets, headers split off:

```
src/proj/
  Application/
    include/                  # header tree away from the sources
      app.h
      state_machine.h
    src/
      app.cpp
      state_machine.cpp
    utils/                    # dumping ground
      helpers.cpp
      helpers.h
  Libraries/
    drivers/                  # named after a mechanism, holds unrelated things
      flash/
        include/flash.h
        src/flash.cpp
      sensor_stuff/
        include/sensor.h
        src/sensor.cpp
```

Good - pairs together, concepts named, flat until nesting is earned:

```
src/proj/
  Application/
    app.cpp                   # entry point + wiring, at the top
    app.hpp
    charging/                 # a feature: 2+ pairs, earns its folder
      charge_state.cpp
      charge_state.hpp
      charge_limits.cpp
      charge_limits.hpp
    config/                   # filled-in library configs, board/pin map
      ext_flash_config.h
  Libraries/
    ext_flash/                # one library, one concept
      ext_flash.cpp           # umbrella public API
      ext_flash.hpp
      flash_page.cpp          # internal pair, same folder
      flash_page.hpp
      ext_flash_config.example.h
    crc/                      # one pair, flat - no folder-per-file ceremony
      crc.c
      crc.h
```

What changed and why: the header trees collapsed into their modules; `utils/` disappeared (its code went to the module that actually used it); `drivers/` (a mechanism) became named libraries (`ext_flash`); `sensor_stuff` got a real name; the charging feature earned a folder because it has two cohesive pairs, while `crc` did not.

## See also

- `project-structure.md` - tiers, `Application/` vs `Libraries/`, the library API contract, the config workflow, detection precedence.
- `naming.md` - snake_case file names, acronym capitalization, the `<file-basename>_<verb>` function prefix.
- `structure.md` - in-file order, header guards, `extern "C"`.
- `formatting.md` - the canonical `.clang-format` every project copies verbatim.
