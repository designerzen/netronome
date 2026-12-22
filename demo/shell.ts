const paths: Record<string, string> = {
    sync: 'M8 3H4v4M4 3l6 6M16 21h4v-4m0 4-6-6M3 12a9 9 0 0 0 9 9M12 3a9 9 0 0 1 9 9',
    sliders: 'M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m8 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
    tap: 'M9 10V6a3 3 0 0 1 6 0v5m-6-1v5l-3-2a2 2 0 0 0-2 3l5 5h9l2-7a3 3 0 0 0-2-4l-3-1M5 8a7 7 0 1 1 14 0',
    timer: 'M9 2h6m-3 0v3m6 2 2-2m-8 5v4l3 2m5-3a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
    speaker: 'M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12',
    plus: 'M12 5v14M5 12h14', play: 'M6 4v16l13-8z', stop: 'M5 5h14v14H5z',
    moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
    sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1m-2 7a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
    bin: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
    pulse: 'M2 12h4l3-9 5 18 3-9h5', download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    code: 'm8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18',
}
export const icon = (name: string) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${['play','stop'].includes(name) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`

const pages = [['studio', './', 'Studio'], ['multi', './multi-timer.html', 'Multi-timer'], ['lab', './lab.html', 'Timing lab']]
const header = document.querySelector('#site-header')!
header.innerHTML = `<div class="topbar">
    <a class="brand" href="./"><span>${icon('pulse')}</span>Netronome</a>
    <nav aria-label="Demo pages">${pages.map(([id, href, label]) =>
        `<a href="${href}" ${document.body.dataset.page === id ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="utilities">
        <a href="https://github.com/designerzen/netronome" title="Source on GitHub" aria-label="Source on GitHub">${icon('code')}</a>
        <button id="theme-toggle" type="button"></button>
    </div>
</div>`
for (const node of document.querySelectorAll<HTMLElement>('[data-icon]')) node.outerHTML = icon(node.dataset.icon!)
const theme = document.querySelector<HTMLButtonElement>('#theme-toggle')!
function setTheme(dark: boolean) {
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = document.documentElement.style.colorScheme
    theme.innerHTML = icon(dark ? 'sun' : 'moon')
    theme.title = `Use ${dark ? 'light' : 'dark'} theme`
    theme.setAttribute('aria-label', theme.title)
    window.dispatchEvent(new Event('colorscheme-change'))
}
setTheme((localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark')
theme.onclick = () => {
    setTheme(document.documentElement.style.colorScheme !== 'dark')
    localStorage.setItem('theme', document.documentElement.style.colorScheme)
}
