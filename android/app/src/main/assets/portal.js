(function (css) {
    'use strict';
    if (window !== window.top || !/^https:\/\/(www\.)?admissaomz\.co\.mz$/.test(location.origin)) return;
    const root = document.getElementById('app');
    if (!root || !document.head || document.getElementById('mz-android-layout')) return;
    const style = document.createElement('style');
    style.id = 'mz-android-layout';
    style.textContent = css;
    document.head.appendChild(style);

    // Use the portal's existing links, including their permission checks and Vue handlers.
    let active = null;
    function close() {
        if (!active) return;
        active.button.setAttribute('aria-expanded', 'false');
        active.list.classList.remove('mz-app-open');
        active = null;
    }
    function fold(host, list, id, icon, label) {
        if (!host || !list || list.classList.contains('mz-app-links')) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'mz-app-toggle';
        button.setAttribute('aria-expanded', 'false');
        if (!list.id) list.id = id;
        button.setAttribute('aria-controls', list.id);
        const glyph = document.createElement('i');
        glyph.className = 'bi ' + icon;
        glyph.setAttribute('aria-hidden', 'true');
        button.appendChild(glyph);
        button.appendChild(document.createTextNode(label));
        button.addEventListener('click', function () {
            const wasOpen = active && active.button === button;
            close();
            if (wasOpen) return;
            active = {button, list};
            button.setAttribute('aria-expanded', 'true');
            list.classList.add('mz-app-open');
        });
        host.insertBefore(button, host.firstChild);
        list.classList.add('mz-app-links');
    }
    function arrange() {
        if (active && !root.contains(active.button)) close();
        const header = root.querySelector('.client-header');
        if (header && !header.querySelector('.mz-menu-toggle')) {
            fold(header.querySelector('.client-header-actions'), header.querySelector('.client-header-mobile-nav'),
                'mz-app-menu', 'bi-list', 'Menu');
        }
        const side = root.querySelector('.student-sidebar');
        if (side && !side.querySelector('.mz-shortcuts')) {
            fold(side, side.querySelector('.sidebar-nav'), 'mz-app-shortcuts', 'bi-grid-1x2', 'Atalhos de estudo');
        }
    }
    // Older portal headers link to #courses-section, which can be missing in the dashboard.
    // Follow just the student's Universities tap, including while the catalogue is loading.
    let pending = null;
    function showCatalogue() {
        const toolbar = root.querySelector('.explore-content .explore-toolbar');
        if (!toolbar) return false;
        const icon = toolbar.querySelector('.explore-tabs button .bi-buildings');
        const tab = icon && icon.closest('button');
        if (tab && !tab.classList.contains('active')) tab.click();
        toolbar.scrollIntoView({block: 'start', inline: 'nearest'});
        return true;
    }
    function stopWaiting() {
        if (pending) {
            pending.observer.disconnect();
            clearTimeout(pending.timeout);
            pending = null;
        }
    }
    document.addEventListener('click', function (event) {
        stopWaiting();
        const link = event.target.closest('.client-header .client-nav-link');
        if (!link || !link.querySelector('.bi-bank') || document.getElementById('courses-section')) return;
        if (showCatalogue()) return;
        const observer = new MutationObserver(function () {
            if (showCatalogue()) stopWaiting();
        });
        observer.observe(root, {childList: true, subtree: true});
        pending = {observer, timeout: setTimeout(stopWaiting, 8000)};
    }, true);
    document.addEventListener('click', function (event) {
        if (!active || active.button.contains(event.target)) return;
        if (!active.list.contains(event.target) || event.target.closest('button,a')) close();
    });
    document.addEventListener('keydown', function (event) {
        if (active && event.key === 'Escape') {
            active.button.focus();
            close();
        }
    });
    // Only watch swaps of the routed page. Typing, timers and exam answers do not trigger scans.
    new MutationObserver(arrange).observe(root, {childList: true});
    arrange();
})
