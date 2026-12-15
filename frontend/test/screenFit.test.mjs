import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {usableWidth, pageWidth, pixelDensity, paperScale, savePosition, restorePosition, vFitPaper} from '../src/utils/screenFit.js'

const read = p => readFileSync(new URL('../'+p, import.meta.url),'utf8').replace(/\r\n/g,'\n')
const css = read('src/styles/responsive.css')
const runner = read('src/views/client/ClientExamRunner.vue')

test('Ecrãs com recorte e ampliação do utilizador', () => {
    assert.match(read('index.html'), /width=device-width, initial-scale=1, viewport-fit=cover/)
    assert.doesNotMatch(read('index.html'), /user-scalable\s*=\s*(?:no|0)|maximum-scale\s*=/i)
    assert.match(read('src/main.js'), /client-theme\.css[\s\S]+responsive\.css/)
    for (const dir of ['top','bottom','left','right']) assert(css.includes('safe-area-inset-'+dir))
    assert(css.includes('100dvh') && css.includes('100vh'))
    assert.equal(css.split('{').length, css.split('}').length)
    assert.doesNotMatch(css, /(?:^|\n)\s*(?:body|html|#app)\s*\{[^}]*overflow-x:\s*hidden/)
})

test('A largura da prova respeita o espaço disponível, o zoom e a densidade', () => {
    for (let clientWidth=192; clientWidth<=3840; clientWidth++) {
        const width = usableWidth({clientWidth}, {paddingLeft:'4.25px',paddingRight:'6.75px'})
        assert.equal(pageWidth(width,1),clientWidth-11)
        for (const scale of [1,1.25,1.5,2,2.5]) {
            const w = pageWidth(width,scale), h = w*842/595
            assert.equal(w, Math.floor((clientWidth-11)*scale))
            const density = pixelDensity(w,h,3)
            assert(density>0 && density<=2 && w*h*density*density<=2800001)
            assert(Math.max(w,h)*density <= 4096.001)
        }
    }
    assert.equal(usableWidth({clientWidth:0},{}),0)
    assert.equal(pageWidth(200,0),200)
    assert.equal(pageWidth(200,20),500)
    assert.equal(pixelDensity(300,400,1),1)
})

test('O leitor usa a mesma escala para a página e para as alíneas', () => {
    assert(!runner.includes('Math.max(320, container.clientWidth'))
    for (const part of ['pageWidth(available, pdfZoom.value)', 'scaleFactor = width / baseViewport.width',
        'getViewport({ scale: scaleFactor })','scaleFactor: page.scaleFactor','pixelDensity(',
        'changePdfZoom(1)','restorePosition(container, previousPosition)']) assert(runner.includes(part),part)
    const answers=runner.split('class="document-responses"')[1].split('class="pdf-sync-caption"')[0]
    assert(answers.includes('selectOption(activeQuestion, option)'))
    assert(answers.includes('aria-pressed'))
    assert(answers.includes('goToQuestion(activeQuestionIndex + 1)'))
})

test('Conserva a posição na página após mudar a orientação do ecrã', () => {
    const p = {dataset:{pdfPage:'1'},offsetWidth:400,offsetHeight:560,offsetTop:6}
    const q = {dataset:{pdfPage:'2'},offsetWidth:400,offsetHeight:560,offsetTop:580}
    const el = {querySelectorAll:()=>[p,q],scrollLeft:100,scrollTop:720}
    const saved = savePosition(el)
    assert.deepEqual(saved,{number:'2',y:.25,x:.25})
    Object.assign(q,{offsetWidth:800,offsetHeight:1120,offsetTop:1140})
    restorePosition(el,saved)
    assert.equal(el.scrollTop,1420)
    assert.equal(el.scrollLeft,200)
    assert.equal(savePosition({querySelectorAll:()=>[]}),null)
    restorePosition(el,null)
})

test('Os menus indicam o estado e fecham com Escape', () => {
    for (const [file,id] of [
        ['components/client/ClientHeader','mz-student-nav'],
        ['components/client/ClientSidebar','mz-study-nav'],
        ['components/public/PublicHeader','publicNavbar'],
        ['layouts/AdminLayout','mz-admin-links']
    ]) {
        const source = read('src/'+file+'.vue')
        for (const marker of ['aria-controls="'+id+'"','id="'+id+'"',':aria-expanded=', '@keydown.esc'])
            assert(source.includes(marker),file+' '+marker)
    }
    assert.match(css,/--mz-hit:\s*44px/)
    assert(css.includes('.question-number') && css.includes('.answer-letter-button'))
})

test('A pré-visualização adapta a folha do CV sem aumentar o original A4', () => {
    const paper = {offsetWidth:794,offsetHeight:1123}
    const vars = {}, element = {clientWidth:320,querySelector:()=>paper,style:{setProperty:(k,v)=>vars[k]=v}}
    let fn, removed = false
    globalThis.window = {
        addEventListener:(_,f)=>{fn=f},
        removeEventListener:(_,f)=>{removed=f===fn},
        clearTimeout:()=>{}
    }
    globalThis.getComputedStyle = ()=>({paddingLeft:'8px',paddingRight:'8px'})
    try {
        vFitPaper.mounted(element)
        assert.equal(parseInt(vars['--mz-paper-width']),302)
        element.clientWidth=1400
        fn()
        assert.equal(+vars['--mz-paper-scale'],1)
        assert.equal(paperScale(455,794),453/794)
        vFitPaper.unmounted(element)
        assert(removed)
    } finally {
        delete globalThis.window
        delete globalThis.getComputedStyle
    }
    assert(read('src/views/client/ClientCv.vue').includes('v-fit-paper'))
    assert(!css.includes('@media print'))
})
