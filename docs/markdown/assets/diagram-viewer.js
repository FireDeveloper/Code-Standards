/**
 * @file Give committed diagram SVGs the same pan/zoom viewer mermaid gets.
 *
 * docmd's mermaid plugin wraps its generated <svg> in a `.mermaid-wrapper` and hangs
 * zoom, reset, fullscreen and pan controls off it. A committed SVG - a PlantUML or
 * WaveDrom render referenced as an <img> - gets none of that, so a dense diagram is
 * a fixed picture the reader cannot look into.
 *
 * That viewer cannot be reused directly: init-mermaid.js selects
 * `.mermaid:not([data-processed])`, reads the element's textContent as mermaid source
 * and replaces its innerHTML, so handing it an existing image is not a thing it does.
 * This builds the same structure around an <img> instead, under its own class names,
 * styled by docs.css. Borrowing docmd's `.mermaid-*` rules worked - they sit in the
 * core theme, not the plugin - but it made the viewer depend on a feature a project
 * may never enable.
 *
 * No imports, deliberately: a committed SVG exists so the page needs no network, and
 * a viewer that fetched a pan/zoom library would give that away again.
 */

//& Configuration
//? Every generated-diagram directory in the canonical layout. A photograph or a logo
//? is not a diagram and must not become draggable, so this matches on path, not on
//? "any img".
const DIAGRAM_PATHS = ['/assets/diagrams/', '/assets/waves/'];

//? mermaid draws inline rather than into a file, so it is matched by container instead
//? of by path. One viewer over both kinds is the point: a reader should not find that
//? zoom works on the committed diagrams and not on the drawn ones.
const INLINE_SELECTOR = '.main-content .docmd-mermaid-rendered > svg';

const ZOOM_STEP = 1.25;                     // one click of zoom in or out
const ZOOM_MIN = 0.5;                       // below this the labels are unreadable anyway
const ZOOM_MAX = 8;                         // past this a vector diagram is just texture
const PAN_STEP = 60;                        // pixels per click of a pan button

//? Matches the size, radius and palette init-mermaid.js sets inline on its own
//? buttons, so the two viewers are indistinguishable on the page.
const BUTTON_STYLE = [
    'width:28px', 'height:28px', 'padding:4px', 'border-radius:6px',
    'border:1px solid var(--border-color)', 'background:var(--bg-color)',
    'color:var(--text-muted, var(--text-color))', 'cursor:pointer',
    'display:inline-flex', 'align-items:center', 'justify-content:center',
].join(';');

//& Icons
//? Stroked paths on currentColor, so they follow the theme with no second palette.
const ICONS = {
    'Zoom in': '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M11 8v6M8 11h6"/>',
    'Zoom out': '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/>',
    'Reset view': '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    'Fullscreen': '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    'Pan up': '<path d="M12 19V5M5 12l7-7 7 7"/>',
    'Pan down': '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    'Pan left': '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    'Pan right': '<path d="M5 12h14M12 5l7 7-7 7"/>',
};

/**
 * Build one control button.
 *
 * @param {string} label   Tooltip text, and the key into ICONS.
 * @param {Function} onTap What the button does.
 * @returns {HTMLButtonElement} The button, styled and wired.
 */
function viewer_button(label, onTap) {
    const button = document.createElement('button');
    button.type = 'button';                                  // never submit an enclosing form
    button.title = label;                                    // the only affordance a reader gets
    button.setAttribute('aria-label', label);                // ...and what a screen reader gets
    button.setAttribute('style', BUTTON_STYLE);              // matched to docmd's own controls
    button.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"`
        + ` stroke="currentColor" stroke-width="2" stroke-linecap="round"`
        + ` stroke-linejoin="round">${ICONS[label]}</svg>`;   // icon inherits the button colour
    //! Selection begins on mousedown, so preventing it on click is already too late.
    //? A quick second click on a control was starting a selection of whatever the
    //? button sits on - the image beneath it in fullscreen, a word of mermaid label
    //? text otherwise. This is the event that has to be refused; `click` still runs
    //? the action, it just cannot stop the selection.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
        event.preventDefault();                              // a button in prose must not scroll the page
        onTap();
    });
    return button;
}

/**
 * Size a diagram to fill its container, or restore it to the flow.
 *
 * @param {HTMLImageElement} image The diagram.
 * @param {boolean} filling       True while the container is the whole screen.
 * @returns {void}
 */
function viewer_fill(image, filling) {
    //? `object-fit` is ignored on an inline <svg>, which is not a replaced element -
    //? harmless, because an SVG with a viewBox already scales to its box the same way.
    //! `max-width` and `max-height` are caps: on their own they never enlarge anything.
    //? A diagram narrower than the screen stayed at its natural width in fullscreen -
    //? a 649px drawing in the middle of a 2560px black field. `object-fit: contain`
    //? over a 100% box is what actually grows it, and it keeps the aspect ratio
    //? whichever dimension runs out first, which setting an explicit height does not.
    image.style.width = filling ? '100%' : '';
    image.style.height = filling ? '100%' : '';
    image.style.objectFit = filling ? 'contain' : '';
    image.style.padding = filling ? '20px' : '';               // keep it off the screen edge
    image.style.boxSizing = filling ? 'border-box' : '';       // ...without overflowing
}

/**
 * Take one element fullscreen, or leave fullscreen if it is already there.
 *
 * @param {HTMLElement} wrapper The element to present.
 * @returns {void}
 */
function viewer_fullscreen(wrapper) {
    if (document.fullscreenElement === wrapper) {
        document.exitFullscreen();                             // the button is a toggle, not a one-way door
        return;
    }

    //- Not every engine exposes the unprefixed call, and Safari still needs its own
    const request = wrapper.requestFullscreen || wrapper.webkitRequestFullscreen;
    if (!request) {
        viewer_overlay(wrapper);                               // no API: present it ourselves
        return;
    }

    //? A rejected request is the normal outcome when the browser or an embedding page
    //? forbids fullscreen, so it needs a path rather than an unhandled rejection.
    Promise.resolve(request.call(wrapper)).catch(() => viewer_overlay(wrapper));
}

/**
 * Present an element over the page when the Fullscreen API is unavailable or refused.
 *
 * @param {HTMLElement} wrapper The element to present.
 * @returns {void}
 */
function viewer_overlay(wrapper) {
    const covering = wrapper.dataset.overlay === 'true';
    wrapper.dataset.overlay = covering ? 'false' : 'true';     // the same button closes it again
    wrapper.classList.toggle('is-fullscreen', !covering);

    //? Set inline rather than adding a stylesheet rule: this path is a fallback that
    //? most readers never reach, and it must not depend on the theme shipping any CSS.
    const cover = {
        position: 'fixed', inset: '0', zIndex: '2000',
        background: 'var(--bg-color)', maxHeight: 'none',
    };
    for (const [key, value] of Object.entries(cover)) {
        wrapper.style[key] = covering ? '' : value;             // apply on the way in, strip on the way out
    }
}

/**
 * Wrap one diagram image in the viewer.
 *
 * @param {HTMLImageElement} image The committed-diagram <img>.
 * @returns {void}
 */
function viewer_attach(image) {
    const wrapper = document.createElement('div');
    wrapper.className = 'docmd-diagram-viewer';                // styled by docs.css, not by docmd
    image.parentNode.insertBefore(wrapper, image);            // splice the wrapper in above the image
    wrapper.appendChild(image);                               // ...then adopt it

    let scale = 1;                                            // current zoom
    let easeTimer = 0;                                        // restores easing after a wheel flick
    let x = 0;                                                // current pan, horizontal
    let y = 0;                                                // current pan, vertical

    image.style.transformOrigin = 'center center';             // zoom about the middle, like mermaid
    image.style.transition = 'transform 0.12s ease-out';       // enough to read as motion, not lag
    image.draggable = false;                                   // the browser's own drag fights panning

    const apply = () => {
        image.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;  // one composite transform
    };
    //? Scaling alone pins the centre, because that is where transform-origin is: the
    //? point under the cursor slides away as the diagram grows, which is wrong for a
    //? wheel and merely unhelpful for a button. Keeping a point fixed means moving the
    //? translation to compensate. With `translate(t) scale(s)` about the centre, a
    //? pointer at offset m from the current visual centre stays put when
    //? t' = t + m(1 - k), for a scale ratio k. m is zero for the buttons, which is
    //? exactly the centred zoom they had before.
    const zoom = (factor, clientX, clientY) => {
        const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale * factor));
        const k = next / scale;
        if (k === 1) {
            return;                                            // already at a limit, nothing to move
        }

        if (clientX !== undefined) {
            //? The transformed box, so its centre is already the visual one. Reading it
            //? is only sound while no transition is in flight - the wheel handler turns
            //? easing off for exactly that reason. offsetLeft would avoid the question
            //? but does not exist on an inline <svg>, which is not an HTMLElement: it
            //? returns undefined, the arithmetic becomes NaN, and the browser rejects
            //? the whole transform - zoom dies silently on mermaid.
            const rect = image.getBoundingClientRect();
            x += (clientX - (rect.left + rect.width / 2)) * (1 - k);
            y += (clientY - (rect.top + rect.height / 2)) * (1 - k);
        }

        scale = next;
        apply();
    };
    const reset = () => {
        scale = 1; x = 0; y = 0;                              // back to how the page loaded
        apply();
    };

    //- The two control groups, in the order mermaid's viewer uses them
    const controls = document.createElement('div');
    controls.className = 'docmd-diagram-controls';
    const zoomGroup = document.createElement('div');
    const panGroup = document.createElement('div');
    for (const group of [zoomGroup, panGroup]) {
        group.setAttribute('style', 'display:flex;gap:4px');   // a row per group
        controls.appendChild(group);
    }

    zoomGroup.appendChild(viewer_button('Zoom in', () => zoom(ZOOM_STEP)));
    zoomGroup.appendChild(viewer_button('Zoom out', () => zoom(1 / ZOOM_STEP)));
    zoomGroup.appendChild(viewer_button('Reset view', reset));
    zoomGroup.appendChild(viewer_button('Fullscreen', () => viewer_fullscreen(wrapper)));

    panGroup.appendChild(viewer_button('Pan up', () => { y += PAN_STEP; apply(); }));
    panGroup.appendChild(viewer_button('Pan down', () => { y -= PAN_STEP; apply(); }));
    panGroup.appendChild(viewer_button('Pan left', () => { x += PAN_STEP; apply(); }));
    panGroup.appendChild(viewer_button('Pan right', () => { x -= PAN_STEP; apply(); }));

    wrapper.appendChild(controls);

    //- Dragging is what people actually reach for; the buttons are the accessible path
    //? A press is not yet a drag. Committing on pointerdown would mean suppressing the
    //? selection every press, which costs the reader the ability to select a label out
    //? of a mermaid diagram. Waiting for real movement keeps a click a click.
    const DRAG_THRESHOLD = 3;                                   // pixels before a press becomes a drag

    let pressed = false;
    let dragging = false;
    let originX = 0;
    let originY = 0;
    let pressX = 0;
    let pressY = 0;

    wrapper.addEventListener('pointerdown', (event) => {
        if (event.target.closest('button')) {
            return;                                            // a click on a control is not a drag
        }
        pressed = true;
        pressX = event.clientX;                                 // where the press landed, to measure from
        pressY = event.clientY;
        originX = event.clientX - x;                            // remember the grab offset, not the point
        originY = event.clientY - y;
        wrapper.setPointerCapture(event.pointerId);             // keep the drag if the pointer leaves
    });

    wrapper.addEventListener('pointermove', (event) => {
        if (!pressed) {
            return;                                            // not our gesture
        }
        if (!dragging) {
            const moved = Math.hypot(event.clientX - pressX, event.clientY - pressY);
            if (moved < DRAG_THRESHOLD) {
                return;                                        // still a click, not yet a drag
            }
            dragging = true;
            wrapper.classList.add('is-dragging');               // closes the hand, only now
            getSelection().removeAllRanges();                   // drop whatever the press started
            image.style.transition = 'none';                    // a transition during a drag reads as lag
        }
        x = event.clientX - originX;
        y = event.clientY - originY;
        apply();
    });

    const endDrag = () => {
        pressed = false;
        dragging = false;
        wrapper.classList.remove('is-dragging');                // back to the open hand
        image.style.transition = 'transform 0.12s ease-out';    // restore the eased feel for buttons
    };
    wrapper.addEventListener('pointerup', endDrag);
    wrapper.addEventListener('pointercancel', endDrag);

    //! A fullscreen class styles an element the browser has already made fullscreen.
    //? Fullscreen is the Fullscreen API, not a class: `is-fullscreen` only lays the
    //? content out once the browser is there, and carries no positioning of its own, so
    //? toggling it alone does nothing at all - which is exactly how the first version of
    //? this failed. Listening for fullscreenchange rather than reacting to the click
    //? also keeps the class right when F11 or Escape bypasses the button entirely.
    document.addEventListener('fullscreenchange', () => {
        const active = document.fullscreenElement === wrapper;
        wrapper.classList.toggle('is-fullscreen', active);
        viewer_fill(image, active);                                    // grow it, do not merely uncap it
        reset();                                                       // a stale pan disorients at a new size
    });

    //! A wheel that always zoomed would trap the page scroll under every diagram.
    //? In fullscreen there is no page behind the diagram, so the wheel is free to mean
    //? zoom and does. In the flow it is not free: the class diagram is 824px tall in
    //? the column, and a reader scrolling past it would stop dead the moment the
    //? cursor crossed it - the behaviour every embedded map is disliked for. There,
    //? zoom asks for Ctrl or Cmd, the convention every other image viewer uses.
    wrapper.addEventListener('wheel', (event) => {
        const filling = document.fullscreenElement === wrapper
            || wrapper.classList.contains('is-fullscreen');    // covers the overlay fallback too
        if (!filling && !event.ctrlKey && !event.metaKey) {
            return;                                            // let the page scroll
        }
        event.preventDefault();                                // ...otherwise the browser zooms too

        //! Easing and pointer-anchored zoom cannot both be live on a wheel.
        //? A wheel fires many times faster than 0.12s, so each step would measure the
        //? anchor against a box still animating from the last one and compensate wrongly
        //? - ten fast steps drifted the anchor 8% across the diagram. Off during the
        //? flick, back on shortly after so the buttons keep their eased feel.
        image.style.transition = 'none';
        clearTimeout(easeTimer);
        easeTimer = setTimeout(() => {
            image.style.transition = 'transform 0.12s ease-out';
        }, 150);

        zoom(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, event.clientX, event.clientY);
    }, { passive: false });
}

/**
 * Find every committed diagram on the page and give it a viewer.
 *
 * @returns {void}
 */
function viewer_init() {
    const selector = DIAGRAM_PATHS.map((p) => `.main-content img[src*="${p}"]`)
        .concat(INLINE_SELECTOR).join(', ');
    for (const image of document.querySelectorAll(selector)) {
        if (image.closest('.docmd-diagram-viewer')) {
            continue;                                          // already wrapped, e.g. after an SPA swap
        }
        viewer_attach(image);
    }
}

//& Escape
//! The overlay fallback has no browser to press Escape against.
//? Real fullscreen is the browser's to leave: Escape and F11 already work, and the
//? fullscreenchange listener follows them. The fallback is ours, drawn as a fixed
//? overlay, and nothing but the button closes it - so a reader who reached it through
//? a refused requestFullscreen() had one way out and no reason to expect it. One
//? listener for the document, not one per diagram, which is how an earlier version of
//? this leaked a handler for every image on the page.
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') {
        return;
    }
    for (const open of document.querySelectorAll('.docmd-diagram-viewer[data-overlay="true"]')) {
        open.querySelector('button[title="Fullscreen"]').click();   // the same path that opened it
    }
});

//& Entry
//? docmd's layout runs this at the end of the body, but its SPA navigation replaces the
//? content without a fresh document, so a one-shot listener would cover the first page
//? only. Re-running on navigation is what keeps the viewer on every page.
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', viewer_init);
} else {
    viewer_init();
}
window.addEventListener('popstate', () => setTimeout(viewer_init, 50));
document.addEventListener('docmd:page-loaded', viewer_init);

//? mermaid-elk.js redraws on a theme change, which replaces the container's contents
//? and takes the wrapper with it. It says so when it has finished; without this the
//? controls disappear the first time a reader touches the theme toggle.
document.addEventListener('docmd:diagrams-drawn', viewer_init);
