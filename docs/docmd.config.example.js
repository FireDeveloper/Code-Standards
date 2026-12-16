//& <PROJECT> documentation site
//? The config is JavaScript rather than JSON for one reason: `url` has to be
//? read from the environment. GitLab Pages serves most projects from a
//? subdirectory (e.g. group.gitlab.io/project), and CI_PAGES_URL is the
//? predefined variable holding that full URL. Deriving it rather than
//? hard-coding it means the site is correct whether it is built in CI,
//? served locally, or opened straight off disk.

export default {
    title: '<PROJECT>', // TODO: rename this file to docmd.config.js and fill in every <PLACEHOLDER>
    url: process.env.CI_PAGES_URL || 'http://localhost:3000',

    src: 'markdown',
    out: 'public', //? Lands at docs/public/; the pages job publishes it with GitLab's pages.publish keyword

    engine: 'js',
    autoTitleFromH1: false, //? Titles come from frontmatter; the H1s are numbered section headings
    minify: true,
    copyCode: true,
    pageNavigation: true,

    layout: {
        spa: true,
        header: { enabled: true },
        sidebar: { collapsible: true, defaultCollapsed: false },
        optionsMenu: {
            position: 'sidebar-top',
            components: { search: true, themeSwitch: true },
        },
        footer: {
            style: 'minimal',
            content: '<PROJECT> documentation',
            branding: false,
        },
    },

    theme: {
        name: 'default',
        appearance: 'system',
        codeHighlight: true,
        customCss: ['/assets/docs.css'],
    },

    //& Diagram viewer
    //? Gives a committed SVG the pan/zoom controls docmd's mermaid plugin builds for
    //? its own output. That viewer cannot be reused: it renders from an element's text,
    //? so it has nothing to do with an existing image. This script builds the same
    //? controls around an <img> and imports nothing, so a diagram that needed no
    //? network to render still needs none to read.
    customJs: ['/assets/mermaid-elk.js', '/assets/diagram-viewer.js'],

    //& Sidebar
    //? Grouped by what a reader is trying to do rather than by file number.
    //? This is a minimal example showing the shape (nesting, icons, an
    //? external link) - replace it with this project's own pages.
    navigation: [
        { title: '<PROJECT>', path: '/', icon: 'home' },
        {
            title: 'Example section',
            icon: 'book-open',
            children: [
                { title: 'Example page', path: '/example-page/', icon: 'file-text' },
            ],
        },
        {
            title: 'Source',
            path: 'https://example.com/CHANGE-ME',
            icon: 'gitlab',
            external: true,
        },
    ],

    plugins: {
        search: {},
        seo: { defaultDescription: '<PROJECT>: one sentence a search result can show.' },
        sitemap: {},
        mermaid: {},
        llms: {},
    },
};
