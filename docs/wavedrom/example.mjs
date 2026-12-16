/**
 * Starter diagram, so a fresh docs site has something to render on the very
 * first `pnpm docs:waves` - wavedrom-render.mjs fails loudly on an empty
 * docs/wavedrom/ directory, and an empty first run would look broken rather than
 * merely unconfigured.
 *
 * Delete this file (or rename it) once a real diagram exists. It documents
 * nothing about any real protocol - it is scaffolding, not a reference.
 *
 * WaveDrom syntax: https://wavedrom.com/tutorial.html
 */

export default {
    signal: [
        { name: 'clk', wave: 'p.......' },
        { name: 'req', wave: '0.1..0..', node: '..a..b..' },
        { name: 'ack', wave: '0...1.0.', node: '....c.d.' },
    ],
    edge: ['a~>c request seen', 'b~>d acknowledged'],
    head: { text: 'Example: a request/acknowledge handshake' },
    foot: { text: 'Replace this file with a real diagram, then delete it' },
    config: { hscale: 1 },
};
