// Standalone development check. All requests are intercepted locally.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const asset = file => readFileSync(join(__dirname, '../app/src/main/assets', file), 'utf8');
const script = asset('portal.js') + '(' + JSON.stringify(asset('portal.css')) + ');';
const site = 'https://admissaomz.co.mz/client/dashboard';
const pageBody = `
  <div class="client-dashboard">
    <header class="client-header">
      <div class="client-header-main-inner"><div>Admissão MZ</div><div class="client-header-actions"></div></div>
      <nav class="client-header-mobile-nav">
        <button class="client-nav-link"><i class="bi-bank"></i>Universidades</button>
        <a class="client-nav-link" href="#exams">Exames</a>
      </nav>
    </header>
    <div class="dashboard-layout">
      <aside class="student-sidebar"><nav class="sidebar-nav"><button class="sidebar-item">Área de estudo</button></nav></aside>
      <main class="explore-content">
        <section class="explore-hero"><h1>Onde quer estudar?</h1></section>
        <div class="explore-toolbar">Procurar universidade</div>
        <article class="university-card"><h3>Universidade Eduardo Mondlane</h3></article>
      </main>
    </div>
  </div>`;
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <style>
    *{box-sizing:border-box}body{margin:0}
    .client-header{position:sticky;top:0}.client-header-main-inner{display:grid}
    .client-header-mobile-nav{display:none}.dashboard-layout{display:flex;align-items:flex-start}
    .student-sidebar{flex-shrink:0;width:212px}.explore-content{flex:1;min-width:0}
    .university-card{padding:16px;overflow-wrap:anywhere}
    @media(max-width:992px){.student-sidebar{width:100%}}
  </style><div id="app">${pageBody}</div>`;

async function check() {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    try {
        const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: {width: 375, height: 720} });
        page.setDefaultTimeout(2400);
        await page.route('**/*', route => route.fulfill({contentType: 'text/html', body: html}));
        await page.goto(site);
        const card = page.locator('.university-card');
        assert((await card.boundingBox()).x >= 375, 'The fixture must reproduce the offset first');
        await page.evaluate(script);
        await page.evaluate(script);
        assert.equal(await page.locator('#mz-android-layout').count(), 1);
        assert.equal(await page.locator('.mz-app-toggle').count(), 2);
        for (const width of [320, 360, 375, 393, 430, 568, 768, 992, 1024, 1280, 360]) {
            await page.setViewportSize({width, height: width >= 568 ? 380 : 780});
            const side = await page.locator('.student-sidebar').boundingBox();
            const main = await page.locator('main').boundingBox();
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
            if (width <= 992) {
                assert(main.y >= side.y + side.height && main.x === 0);
                assert((await card.boundingBox()).width >= width - 32);
            } else {
                assert.equal(main.x, side.width);
                assert(await page.locator('.sidebar-item').isVisible());
            }
        }
        const menu = page.getByRole('button', {name: 'Menu'});
        await menu.tap();
        assert(await page.getByText('Universidades', {exact: true}).isVisible());
        await page.keyboard.press('Escape');
        assert.equal(await menu.getAttribute('aria-expanded'), 'false');
        await page.getByText('Atalhos de estudo').tap();
        assert(await page.locator('.sidebar-item').isVisible());
        await page.evaluate(markup => { document.getElementById('app').innerHTML = markup; }, pageBody);
        await menu.waitFor();
        assert.equal(await page.locator('.mz-app-toggle').count(), 2);
        await page.goto('https://example.invalid/');
        await page.evaluate(script);
        assert.equal(await page.locator('#mz-android-layout').count(), 0);
        console.log('Disposição, menus, mudança de página e domínio confirmados.');
    } finally {
        await browser.close();
    }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
