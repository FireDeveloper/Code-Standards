# Project structure and where the standard applies

Every embedded project shares one layout. Use it to decide which tier a file belongs to, and so how much of the standard applies to it.

## Card: always

- Generated and vendored code is off-limits: in a Cube project edit only inside `USER CODE` blocks, and nothing under `Drivers/` or `Middlewares/`.

## Card

- Tiers: `Application/` and `Libraries/` are user code and take the full standard. `Core/` is Cube-generated: only its `USER CODE` blocks are ours. `Drivers/` and `Middlewares/` are vendored.
- Which rule applies, first match wins: `USER CODE` markers, then the path tier, then `.codestyle-ignore`, otherwise user code.
- `Libraries/` holds reusable, self-contained modules: no dependency on `Application/`, one public umbrella header, `<lib>_init` and `<lib>_deinit` whenever there is state or config, and an example config kept in step with the config surface.
- `Application/` holds this project's glue, state machines, `app.c`, and the filled-in library configs.
- A submodule under `Libraries/` is a separate repository.

## Layout

```
<repo root>/
  src/                        # or src/<project>/ when one repository holds several projects
    Application/              # T1 - glue logic, state machines, features; entry point app.c / app.h
    Libraries/                # T1 - company libraries; most code lives here; may be git submodules
    Core/                     # T2 - Cube-generated; only USER CODE blocks
    Drivers/                  # T3 - vendor HAL / CMSIS
    Middlewares/              # T3 - vendored third-party
  docs/                       # T4 - documentation site (the docs-site skill)
  utilities/                  # T4 - scripts and tooling
  .gitlab-ci.yml              # T4 - pipeline index (the ci-pipelines skill)
  .gitlab/ci/*.yml            # T4 - one file per pipeline concern
  .github/workflows/*.yml     # T4 - the pipeline, where the project lives on GitHub
  ci/scripts/*.sh             # T4 - the shell those jobs run
```

Where a file goes inside `Application/` and `Libraries/`, and what the folders are called, is in `foldering.md`. Read it before creating a file or a folder.

## Tiers

- **T1 - user code, the full standard.** `Application/` and `Libraries/`. Written and reviewed in full: prefixes, a label on every statement line, doc comments.
- **T2 - Cube-generated, `USER CODE` blocks only.** `Core/`. The generated skeleton is left alone; only what sits between `/* USER CODE BEGIN X */` and `/* USER CODE END X */` is written or reviewed. A `Core/` file with no markers is generated from top to bottom.
- **T3 - vendored.** `Drivers/` and `Middlewares/`. Not written, not reviewed, not formatted.
- **T4 - docs, build, config.** The standard applies in the language's own comment syntax (`#` in CMake, shell, YAML).

No user file belongs directly under `Core/` or `Drivers/`. The `Src/` + `Inc/` split under `Core/` is Cube's own layout and not a pattern for user code.

## Which tier wins

First match wins:

1. **`USER CODE BEGIN` / `USER CODE END` markers** - the editable boundary inside any generated file.
2. **Path tier** - `Core/` (T2), `Drivers/` and `Middlewares/` (T3).
3. **`.codestyle-ignore`** - a file at a folder's root exempts that folder, for third-party code that landed under `Libraries/`.
4. **Otherwise** - user code (T1).

Third-party code under `Libraries/` is not skipped silently. In a review, still report what you would change; the developer applies it or adds a `.codestyle-ignore`.

## Application or Libraries

Both are user code. They hold different kinds of code.

The test: could this code be dropped into a different project and work, given its config? If so it belongs in `Libraries/`. If it is this product's behavior or orchestration, it belongs in `Application/`.

| Code | Folder |
|---|---|
| Bootloader flash, erase, verify; external-flash or sensor driver | `Libraries/` |
| CRC, ring buffer, protocol codec; RTOS or HAL wrapper | `Libraries/` |
| This product's state machine or feature orchestration | `Application/` |
| `app.c` / `app.h` entry and wiring | `Application/` |
| Board pin map, which SPI or UART instance, filled-in library config | `Application/` |

One-off code that will not be reused goes in `Application/`. Code designed to be reusable but used only here so far still goes in `Libraries/`.

### Libraries

Self-contained modules that could be copied into another project.

- A library may call the vendor HAL directly, but every board-specific binding - which SPI or UART instance, pins, timeouts, buffer sizes - comes from a config `#define`, never from a literal in the code:

```c
//? The bus is bound at build time through the library's config, so no SPI instance is named here.
HAL_SPI_Transmit(&EXT_FLASH_SPI, tx, len, EXT_FLASH_TIMEOUT_MS);  // clock the command out on the configured bus
```

- A library depends on other libraries, the HAL and its own config, and not on `Application/`. A comment in a library must therefore make sense without the application around it.

### Library API contract

- **One public umbrella header.** Consumers include a single `<lib>.h`. Other files in the library (`pwm.c` / `pwm.h`) are internal; their functions carry their own file prefix (`naming.md`) and are not the library's API.
- **Lifecycle, whenever there is state or config.** The library exposes `_init` and `_deinit`, both returning the library's status type:

```c
backlight_status_te backlight_init(const backlight_cfg_ts* cfg);
backlight_status_te backlight_deinit(void);
```

`cfg` carries the runtime config; build-time bindings still come from config `#define`s. A stateless library - a pure CRC or math helper - may have neither. Handling setup or config any other way (an implicit first-call init, a bespoke `setup()`, a global `configure_x()`) is wrong.

- **Sub-module lifecycle.** An internal file gets its own `_init` and `_deinit` only when it needs them. The library's `_init` calls them, and `_deinit` calls the matching ones in reverse order:

```c
backlight_status_te backlight_init(const backlight_cfg_ts* cfg) {
    //- Input validation
    if (cfg == NULL) {               // caller passed no configuration
        return BACKLIGHT_ERR_PARAM;  // reject: nothing to configure
    }

    //- Bring up sub-modules in dependency order
    pwm_status_te st = pwm_init(&cfg->pwm);  // start the PWM the backlight drives
    if (st != PWM_OK) {                      // the PWM did not start
        return BACKLIGHT_ERR_PWM;            // reject: no PWM to drive the backlight
    }
    return BACKLIGHT_OK;                     // backlight ready
}

backlight_status_te backlight_deinit(void) {
    //- Tear down sub-modules in reverse order
    (void)pwm_deinit();   // stop the PWM that backlight_init() started
    return BACKLIGHT_OK;  // backlight released
}
```

### Application

- Entry point `app.c` / `app.h`; state machines, feature wiring and orchestration, organized by feature.
- It depends on the libraries and wires them together for this product.
- It holds the project-specific config: the filled-in library configs, and the board, pin and peripheral-instance definitions.

### Config workflow

A library may be a shared submodule, so its project-specific config does not live in it:

1. The library ships an example config header (`<lib>_config.example.h`).
2. The project copies it into `Application/` (`Application/config/<lib>_config.h`) and sets the `#define`s. The library finds it through the include path.

When a library changes its config surface - adds, renames or removes a `#define` - update its example config in the same edit. A stale example breaks every project that copies it.

## Submodules

A submodule under `Libraries/` is company code and takes the full standard. It is also a separate repository: an edit there changes another repo and needs its own commit, which the user has to ask for (`git-workflow.md`).

`Middlewares/` is normally vendored. A company-owned middleware belongs in `Libraries/`.
