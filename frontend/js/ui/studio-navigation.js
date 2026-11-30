/** Use the viewfinder as the transition while keeping the link native for other actions. */
export function animateStudioLink(link, viewfinder, onLeave) {
    let leaving = false;
    window.addEventListener('pageshow', () => {
        leaving = false;
        document.body.classList.remove('studio-leaving');
    });
    link.addEventListener('click', event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey
            || event.shiftKey || event.altKey || matchMedia('(prefers-reduced-motion: reduce)').matches
            || typeof viewfinder.animate !== 'function') return;
        event.preventDefault();
        if (leaving) return;
        leaving = true;
        onLeave();
        document.body.classList.add('studio-leaving');
        const target = link.href;
        const exit = viewfinder.animate([
            { transform: 'scale(1)', opacity: 1 },
            { transform: 'scale(1.09)', opacity: .65 },
        ], { duration: 410, easing: 'cubic-bezier(.19, 1, .22, 1)', fill: 'forwards' });
        exit.finished.catch(() => {}).then(() => {
            exit.cancel();
            location.assign(target);
        });
    });
}
