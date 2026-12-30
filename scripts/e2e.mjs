import { _electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import electron from 'electron'
import { start } from './fake.ts'
import { execFileSync, spawn } from 'node:child_process'

const PART = process.env.PART
if (!PART) { const codes = await Promise.all(['study', 'work'].map(part => new Promise(ok => spawn(process.execPath, [import.meta.filename], { env: { ...process.env, PART: part }, stdio: 'inherit' }).on('close', ok)))); process.exit(codes.some(Boolean) ? 1 : 0) }

const dir = mkdtempSync(join(tmpdir(), 'professor-e2e-')), fake = await start(), errors = [], opened = [], said = []
mkdirSync('shots', { recursive: true })
const app = await _electron.launch({ executablePath: electron, args: ['.'], colorScheme: 'no-override', env: { ...process.env, PROFESSOR_TEST: '1', PROFESSOR_DIR: dir, PROFESSOR_API: fake.url, PROFESSOR_WEB: fake.url + '/web?u=' } })
app.process().stdout.on('data', d => { said.push(String(d)); for (const m of String(d).matchAll(/would open (\S+)/g)) opened.push(m[1]) })
try {
  const p = await app.firstWindow()
  p.setDefaultTimeout(5000)
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  p.on('pageerror', e => errors.push(String(e)))
  const shot = async n => { await p.waitForTimeout(200); await p.screenshot({ path: `shots/${n}.png` }) }
  const step = async (n, f, only) => { if (only && only !== PART) return; const t = Date.now(); try { await f(); console.log(`ok   ${PART}: ${n} (${((Date.now() - t) / 1000).toFixed(1)}s)`) } catch (e) { await shot('failure-' + PART); console.log(`FAIL ${PART}: ${n}`); throw e } }
  const btn = name => p.getByRole('button', { name, exact: true })
  const search = async s => { await p.getByRole('navigation').getByRole('button', { name: 'Find a course' }).click(); await p.getByLabel('What do you want to learn?').fill(s); await btn('Find courses').click() }

  await step('opens with nothing', async () => { await p.getByText('Pick any subject').waitFor(); await shot('01-empty') })
  await step('asks for a key before searching', async () => { await p.getByRole('navigation').getByRole('button', { name: 'Find a course' }).click(); await btn('Open Settings').waitFor(); await p.getByLabel('What do you want to learn?').fill('Kites'); assert(await btn('Find courses').isDisabled()); await shot('02-find'); await btn('Open Settings').click() })
  await step('refuses a wrong key and takes a good one', async () => { await p.getByLabel('API key').fill('bad'); await btn('Connect').click(); await p.getByText('Claude refused your API key').waitFor(); await shot('03-settings'); await p.getByLabel('API key').fill('good'); await btn('Connect').click(); await p.getByText('Connected.').waitFor() })
  await step('searches and shows real counts', async () => {
    await search('slow Kites'); await p.getByText('Reading the MIT, Yale').waitFor(); await btn('Stop').click(); await p.getByText('Stopped.').waitFor()
    await search('Kites')
    await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor({ timeout: 15000 })
    await p.getByText('Official answers for homework and exams').waitFor()
    assert.deepEqual(await p.locator('.counts dd').allTextContents(), ['3', '3', '3', '1'])
    assert.equal(await p.getByText('Gone').count(), 0)
    const page = fake.calls.find(c => JSON.stringify(c.messages).includes('Gone: this page does not exist'))
    assert(page && JSON.stringify(page.messages).includes('Homework answers: 3'))
    await shot('04-results')
  })
  await step('builds a syllabus', async () => {
    assert(await btn('Take this course').isDisabled()); await p.getByLabel('High school physics').click(); await p.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Take this course' && !b.disabled)); await btn('Take this course').click(); await p.getByLabel('First day').fill(await p.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 9); return d.toLocaleDateString('en-CA') })); await shot('05-take')
    await btn('Build my syllabus').click(); await p.getByText('Schedule', { exact: true }).waitFor()
    await p.getByText('91% real material').waitFor(); await p.getByText('Based on the weights the course published.').waitFor()
    assert.equal(await p.getByText('Invented lecture').count(), 0)
    await shot('06-course')
  })
  const web = (js, tries = 25) => app.evaluate(async ({ webContents }, { js, tries }) => { for (let i = 0; i < tries; i++) { const c = webContents.getAllWebContents().find(c => /^https:/.test(c.getURL()) && !c.isLoading()); if (c) return { url: c.getURL(), value: await c.executeJavaScript(js, true) }; await new Promise(r => setTimeout(r, 200)) } return null }, { js, tries })
  const pane = () => app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.at(-1); return v?.webContents && /^https:/.test(v.webContents.getURL()) ? { on: v.getVisible(), ...v.getBounds() } : null })
  const nav = n => p.getByRole('navigation').getByRole('button', { name: n, exact: true }).click()
  const openCourse = async () => { if (await p.locator('.desk').count()) await btn('Back to The Physics of Kites').click(); else { await nav('Courses'); await p.locator('.line > button').first().click() } await p.getByText('Schedule', { exact: true }).waitFor() }
  const lesson = async t => { await openCourse(); await p.locator('.items').getByRole('button', { name: t, exact: true }).first().click(); await p.locator('.desk').waitFor() }
  const notes = p.getByRole('textbox', { name: 'Notes' })

  await step('plays a lecture inside the app and takes timed notes', async () => {
    await lesson('Lecture 1')
    const w = await web('document.querySelector("video").currentTime = 754; document.title'); assert.match(w.url, /youtube-nocookie\.com\/embed\/kitelectur1\?.*start=0&autoplay=1/)
    await p.waitForTimeout(600); const at = await pane(), slot = await p.locator('.slot').boundingBox(); assert(at.on, JSON.stringify([at, slot, await p.locator(".slot").innerText()])); assert.deepEqual([at.x, at.y, at.width, at.height].map(Math.round), [slot.x, slot.y, slot.width, slot.height].map(Math.round))
    await notes.click(); await p.getByRole('button', { name: 'Time' }).click(); await p.keyboard.type('Lift comes from turning air')
    await notes.getByText('12:34').waitFor(); await shot('11-video')
    await web('document.querySelector("video").currentTime = 1500'); await notes.getByText('12:34').click(); await p.waitForTimeout(300); assert.equal((await web('document.querySelector("video").currentTime')).value, 754)
  }, 'study')
  await step('writes a formula, and the video gets out of the way of the window', async () => {
    await notes.press('End'); await p.keyboard.press('Enter'); await btn('Formula').click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(200); assert.equal((await pane()).on, false)
    await btn('Fraction').click(); await p.getByRole('dialog').getByRole('textbox').fill('L = \\frac{1}{2} \\rho v^2 S C_L'); await p.locator('.preview .katex').waitFor(); const f = await p.getByRole('dialog').boundingBox(); assert(Math.abs(f.x + f.width / 2 - 640) < 3); await shot('12-formula'); await btn('Add formula').click()
    await notes.locator('.katex').first().waitFor(); await p.waitForTimeout(200); assert.equal((await pane()).on, true)
  }, 'study')
  await step('makes a card at a moment in the video', async () => {
    await p.getByRole('radio', { name: 'Cards' }).click(); await btn('New card').click(); await p.getByText('From Lecture 1: Lift 1, 12:34').waitFor()
    await p.getByRole('textbox', { name: 'Question' }).fill('What gives a kite lift?'); await p.getByRole('textbox', { name: 'Answer' }).fill('Turning moving air'); await shot('13-card'); await btn('Save card').click(); await p.locator('.cards li', { hasText: 'What gives a kite lift?' }).waitFor()
  }, 'study')
  await step('remembers the note and the place in the video', async () => { await openCourse(); assert.equal(await pane(), null); await lesson('Lecture 1'); await notes.getByText('Lift comes from turning air').waitFor(); await notes.locator('.katex').first().waitFor(); assert.match((await web('1')).url, /start=754/) }, 'study')
  await step('reads a PDF, highlights it and makes a blank', async () => {
    await lesson('Reading 1'); const line = p.locator('[data-page="1"] .textLayer span', { hasText: 'The line pulls' }); await line.waitFor(); assert.equal(await pane(), null)
    const b = await line.boundingBox(); await p.mouse.move(b.x + 1, b.y + b.height / 2); await p.mouse.down(); await p.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 6 }); await p.mouse.up()
    await btn('Highlight in green').waitFor(); await shot('14-pdf'); await btn('Highlight in green').click(); await p.locator('.inks .green').waitFor()
    await p.mouse.click(b.x + 40, b.y + b.height / 2); await btn('Make a card').click(); const s = p.getByRole('textbox', { name: 'Sentence' }); await s.getByText('The line pulls the kite').waitFor()
    await btn('Save card').click(); await p.getByText('Select the words to hide, then press Hide.').last().waitFor()
    await s.dblclick({ position: { x: 24, y: 16 } }); await p.getByRole('button', { name: 'Hide' }).click(); await s.getByText('{{c1::').waitFor(); await btn('Save card').click(); await p.locator('.cards li', { hasText: 'The line pulls' }).waitFor()
    await p.locator('.pages').evaluate(e => { e.scrollTop = e.querySelector('[data-page="3"]').offsetTop + 20 }); await p.waitForTimeout(1100); await openCourse(); await lesson('Reading 1'); await p.getByText('3 of 3').waitFor(); await p.locator('.inks .green').waitFor({ state: 'attached' })
  }, 'study')
  await step('reads a web page, quotes it and follows its PDF link', async () => {
    await openCourse(); await p.locator('details').nth(1).locator('summary').click(); await p.locator('.items').getByRole('button', { name: 'Reading 2', exact: true }).click()
    await web('getSelection().selectAllChildren(document.querySelector("#one"))'); await btn('Add to notes').click(); await notes.getByText('A longer tail adds drag').waitFor(); await shot('15-page')
    await web('document.querySelector("#more").click()'); await btn('Back to the page').waitFor(); await p.getByText('1 of 3').waitFor(); await p.waitForTimeout(200); assert.equal((await pane()).on, false); await btn('Back to the page').click(); await p.waitForTimeout(300); assert.equal((await pane()).on, true)
  }, 'study')
  await step('keeps the answers shut until the work is done', async () => {
    await openCourse(); const hw = p.locator('.items > li', { hasText: 'Homework 1' })
    await hw.getByText('Official answers open when you finish').waitFor(); assert.equal(await hw.getByRole('button', { name: 'Official answers' }).count(), 0)
    await hw.getByRole('button', { name: 'Homework 1', exact: true }).click(); await p.getByText('The official answers open when you turn this in or mark it as done.').waitFor(); await btn('Mark as done').click(); await p.getByRole('tab', { name: 'Official answers' }).click(); await p.locator('.textLayer span', { hasText: 'sol1.pdf, page 1' }).waitFor(); await shot('16-answers')
    await p.getByRole('button', { name: 'Open in browser' }).click(); await p.waitForTimeout(200); assert.deepEqual(opened, ['https://kites.example.edu/kites/sol1.pdf'])
  }, 'study')
  await step('reviews cards from the keyboard', async () => {
    await btn('Back to The Physics of Kites').click(); await nav('Dashboard'); await p.getByText('2 cards to review').waitFor(); await btn('Review').click()
    await p.getByText('What gives a kite lift?').waitFor(); await p.keyboard.press('Space'); await p.getByText('Turning moving air').waitFor(); await shot('17-review'); await p.keyboard.press('4')
    await p.locator('.cloze', { hasText: '[...]' }).waitFor(); await p.keyboard.press('Meta+z'); await p.getByText('What gives a kite lift?').waitFor(); await p.keyboard.press('Space'); await p.keyboard.press('4'); await p.locator('.cloze').waitFor(); await p.keyboard.press('Space'); await shot('18-blank'); await p.keyboard.press('4'); await p.getByText('You are caught up').waitFor(); await shot('19-done')
  }, 'study')
  await step('lists cards and notes and finds them', async () => {
    await nav('Cards'); await p.getByText('Nothing to review').waitFor(); await shot('20-cards'); await p.getByLabel('Search cards').fill('turning'); await p.getByText('What gives a kite lift?').waitFor(); assert.equal(await p.locator('.line').count(), 1)
    await p.locator('.line button').click(); await p.getByRole('dialog').getByRole('button', { name: 'Delete card' }).click(); await p.getByText('No card matches').waitFor(); await btn('Undo').click(); await p.getByText('What gives a kite lift?').waitFor()
    await nav('Notes'); await p.getByText('Lift comes from turning air').waitFor(); await p.getByText('A longer tail').waitFor(); await p.locator('.notes .katex').first().waitFor(); await shot('21-notes'); await p.getByLabel('Search notes').fill('tail'); await p.waitForFunction(() => document.querySelectorAll('.notes article').length === 1); await btn('Open lesson').click(); await p.locator('.desk').waitFor(); await openCourse()
  }, 'study')
  const week = async (n, t) => { await openCourse(); const d = p.locator('.weeks details').nth(n - 1); if (!await d.evaluate(e => e.open)) await d.locator('summary').click(); await d.getByRole('button', { name: t, exact: true }).click(); await p.locator('.desk').waitFor() }
  const answers = p.getByRole('textbox', { name: 'Your answers' }), hand = async () => { await btn('Turn in').click(); await p.getByRole('dialog').getByRole('button', { name: 'Turn in' }).click() }
  await step('turns in homework with a photo and gets a suggested grade', async () => {
    await week(2, 'Homework 2'); await answers.click(); await p.keyboard.type('1. Turning moving air')
    const png = Buffer.from(await p.evaluate(async () => { const c = new OffscreenCanvas(3000, 1500), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 3000, 1500); x.fillStyle = '#123'; x.font = '200px Georgia'; x.fillText('2. L = 8', 300, 700); return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())] }))
    await p.getByLabel('Photos or files').setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: png }); await btn('Open page.jpg').waitFor(); await btn('Open page.jpg').click(); await p.locator('.photos img').waitFor(); assert.equal(await p.locator('.photos img').evaluate(async i => { await i.decode(); return i.naturalWidth }), 2200); await shot('24-work')
    await hand(); await p.getByText('Suggested, 16 of 20 points').waitFor(); await p.getByRole('tab', { name: 'Official answers' }).waitFor(); assert.equal(await p.getByRole('button', { name: 'Mark as done' }).count(), 0)
    const c = fake.calls.at(-1).messages[0].content; assert.deepEqual(c.map(x => x.type).filter(x => x !== 'text'), ['document', 'document', 'image']); await shot('25-suggested')
    await p.getByLabel('Points for 2').fill('7'); await btn('Confirm 85%').click(); await p.getByText('17 of 20 points').waitFor(); await p.getByText('Worth going back to').waitFor(); await shot('26-graded')
    await btn('Make a card').click(); await p.getByText('From Homework 2, 2').waitFor(); await btn('Save card').click(); await p.locator('.cards li', { hasText: 'Find the lift' }).waitFor()
    await openCourse(); await p.getByText('Your grade so far: 85%').waitFor(); await p.locator('.weeks details').nth(1).locator('summary').click(); await p.locator('.items .mark', { hasText: '85%' }).waitFor(); await shot('27-grades')
  }, 'work')
  await step('writes an assignment only where none exists', async () => {
    await week(2, 'Extra practice'); await p.getByText('No real assignment exists').waitFor(); await shot('28-gap'); await btn('Write this assignment').click(); await p.getByText('Why does a longer tail').waitFor(); await p.getByText('Written by AI').waitFor(); assert.equal(await p.getByRole('tab', { name: 'Answers' }).count(), 0)
    await answers.click(); await p.keyboard.type('Drag'); await hand(); await p.getByText('AI wrote both').waitFor(); await p.getByRole('tab', { name: 'Answers' }).click(); await p.getByText('It adds drag behind').waitFor(); await p.locator('.solved .katex').waitFor(); await shot('29-written')
    await btn('Do it again').click(); await p.getByRole('dialog').getByRole('button', { name: 'Do it again' }).click(); await answers.getByText('Drag').waitFor(); assert.equal(await p.getByRole('tab', { name: 'Answers' }).count(), 0)
  }, 'work')
  await step('sits a timed exam', async () => {
    await week(3, 'Final exam'); await btn('Start the clock').waitFor(); assert.equal(await p.locator('.textLayer').count(), 0); assert.equal(await p.getByRole('radio', { name: 'Notes' }).count(), 0); await shot('30-cover')
    await btn('Start the clock').click(); await p.getByRole('timer').waitFor(); await p.locator('.textLayer span', { hasText: 'final.pdf, page 1' }).waitFor(); assert.equal(await p.getByRole('radio', { name: 'Notes' }).count(), 0); await answers.click(); await p.keyboard.type('All of it'); await shot('31-exam')
    await openCourse(); await nav('Dashboard'); await p.getByText('Final exam is in progress').waitFor(); await btn('Continue').click(); await answers.getByText('All of it').waitFor(); await hand(); await p.getByText('Suggested, 16 of 20 points').waitFor()
    await openCourse(); await nav('Dashboard'); await p.getByText('Final exam is turned in and needs a grade').waitFor(); await shot('32-waiting')
  }, 'work')
  await step('stops at the monthly limit', async () => {
    await btn('Settings').click(); const box = p.getByLabel('Monthly limit in dollars'); assert.equal(await box.inputValue(), '10'); await shot('36-limit'); await box.fill('0.5'); await box.press('Enter'); await p.waitForTimeout(200)
    const n = fake.calls.length; await search('Kites over limit'); await p.getByText('would go over your monthly limit').waitFor(); assert.equal(fake.calls.length, n); await btn('Settings').click(); await box.fill('10'); await box.press('Enter')
  }, 'work')
  await step('works with the free model and no key', async () => {
    await btn('Settings').click(); await p.getByRole('radio', { name: 'Free model on this Mac' }).click(); await btn('Download').waitFor(); await shot('33-local'); await btn('Download').click(); await p.getByText('Ready.').waitFor()
    await search('Kites for free'); await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor({ timeout: 15000 })
    await week(3, 'Homework 3'); await answers.click(); await p.keyboard.type('Lift'); execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', 'shots/01-empty.png', '--out', join(dir, 'IMG_1.heic')], { stdio: 'ignore' }); await p.getByLabel('Photos or files').setInputFiles(join(dir, 'IMG_1.heic')); await btn('Open IMG_1.jpg').waitFor(); await hand(); await p.getByText('Suggested, 16 of 20 points').waitFor()
    const m = fake.calls.at(-1).messages.at(-1); assert.equal(m.images.length, 1); assert.match(m.content, /hw3\.pdf, page 1[^]*sol3\.pdf, page 3[^]*Typed answers[^]*Lift/); await shot('35-free')
    await openCourse(); await btn('Settings').click(); await p.getByRole('radio', { name: 'Claude' }).click(); await p.getByText('Connected.').waitFor()
  }, 'work')
  await step('sends a reminder', async () => { await btn('Settings').click(); await p.getByLabel('New cards each day').fill('15'); await btn('Send one now').click(); await p.getByText('Reminder sent').waitFor(); assert.match(said.join(''), /would remind \d things? to catch up on/); await shot('22-reminders') })
  await step('shows the week on the dashboard', async () => {
    await nav('Dashboard'); await p.getByRole('heading', { name: 'To catch up on' }).waitFor(); await p.getByRole('heading', { name: 'This week' }).waitFor(); await p.locator('.tile', { hasText: 'Week 2 of 3' }).waitFor(); await shot('07-dashboard')
    if (PART === 'work') { await p.locator('.marks li', { hasText: 'Homework 2' }).getByText('85%').waitFor() }
    const done = await p.locator('.tile progress').getAttribute('value'); await p.getByLabel('Lecture 2 is done').click(); await p.getByText('Lecture 2 is done').waitFor(); await p.waitForFunction(n => document.querySelector('.tile progress').getAttribute('value') === String(+n + 1), done); await btn('Undo').click(); await p.getByLabel('Lecture 2 is done').waitFor()
    await p.locator('.tile p .link').click(); await p.locator('.desk').waitFor(); await openCourse()
  })
  await step('adds a book, catalogs it and keeps what was learned', async () => {
    await nav('Books'); await p.getByText('Add educational books you have read').waitFor(); await btn('Add a book').click(); const d = p.getByRole('dialog'), box = d.getByLabel('Title, author or ISBN')
    await box.fill('nothing'); await btn('Look it up').click(); await p.getByText('No book matches').waitFor(); await box.fill('wind'); await btn('Look it up').click(); await d.locator('img.cover-art').waitFor(); await shot('37-add-book')
    await d.getByRole('button', { name: /The Wind and the Kite/ }).click(); await p.getByRole('heading', { name: 'The Wind and the Kite' }).waitFor(); await btn('Physics and astronomy').waitFor(); await btn('Lift and drag').waitFor(); await p.getByText('How a kite stays in the air').waitFor(); await p.getByText('Course. Both explain lift and drag').waitFor(); assert.equal(await p.locator('.sources li').count(), 1)
    assert.equal(await p.locator('.spine img').evaluate(async i => { await i.decode(); return i.naturalWidth }), 80)
    const box2 = p.getByRole('textbox', { name: 'What you learned' }); await box2.click(); await p.keyboard.type('A bridle sets the angle'); await nav('Books'); await p.locator('.covers button').click(); await box2.getByText('A bridle sets the angle').waitFor(); await p.getByLabel('Page or chapter').fill('Chapter 3'); await btn('Add').click(); await p.locator('.notes article', { hasText: 'Chapter 3' }).getByText('A bridle sets the angle').waitFor(); assert.equal((await box2.innerText()).trim(), '')
    await btn('Edit note').click(); await p.locator('.learn').nth(1).getByRole('textbox', { name: 'What you learned' }).click(); await p.keyboard.type(' of the kite'); await btn('Save').click(); await p.locator('.notes article').getByText('A bridle sets the angle of the kite').waitFor(); await shot('38-book')
    await btn('Delete note').click(); await p.waitForFunction(() => !document.querySelector('.notes article')); await btn('Undo').click(); await p.locator('.notes article').waitFor()
    await btn('Edit').click(); await p.getByLabel('Subject').selectOption('Engineering and technology'); await btn('Save').click(); await btn('Engineering and technology').waitFor()
    await nav('Books'); await btn('Add a book').click(); await box.fill('My own kite book'); await btn('Add it by hand').click(); await btn('Add book').click(); await p.getByRole('heading', { name: 'My own kite book' }).waitFor(); await btn('Aerodynamics').waitFor()
    await nav('Books'); await p.getByRole('heading', { name: 'Engineering and technology' }).waitFor(); await shot('39-books'); await p.getByLabel('Search books').fill('bridle'); await p.waitForFunction(() => document.querySelectorAll('.covers li').length === 1); await nav('Notes'); await p.getByText('A bridle sets the angle').waitFor()
    await nav('Books'); await p.getByRole('button', { name: /My own kite book/ }).click(); await btn('Remove').click(); await p.getByText('Removed My own kite book').waitFor(); await p.waitForFunction(() => document.querySelectorAll('.covers li').length === 1); await btn('Undo').click(); await p.getByRole('heading', { name: 'My own kite book' }).waitFor(); await nav('Dashboard'); await p.locator('.shelfrow img').waitFor(); await shot('40-dashboard-books')
  }, 'work')
  await step('shifts the schedule', async () => { await p.getByRole('navigation').getByRole('button', { name: 'Courses' }).click(); await p.locator('.line > button').first().click(); await btn('Shift my schedule').click(); await shot('08-shift'); await btn('Shift').click(); await p.getByText('Schedule shifted').waitFor(); assert.equal(await p.getByText('Was due').count(), 0) }, 'study')
  await step('leaves a course and undoes it', async () => { await btn('Leave course').click(); await p.getByRole('dialog').getByRole('button', { name: 'Leave course' }).click(); await p.getByText('not taking any courses').waitFor(); await btn('Undo').click(); await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor() }, 'study')
  await step('explains a refusal', async () => { await search('refuse me'); await p.getByText('Claude declined to help').waitFor() }, 'study')
  await step('dark, small window', async () => { await btn('Settings').click(); await p.getByRole('radio', { name: 'Light' }).click(); await p.waitForFunction(() => !matchMedia('(prefers-color-scheme: dark)').matches); await p.getByRole('radio', { name: 'Dark' }).click(); await p.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches); await shot('09-dark-settings'); await nav('Dashboard'); await p.locator('.tile').waitFor(); await shot('41-dark-dashboard'); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(820, 700)); await shot('42-small-dashboard'); assert(await p.evaluate(() => { const m = document.querySelector('main'); return m.scrollWidth <= m.clientWidth })); await p.getByRole('navigation').getByRole('button', { name: 'Find a course' }).click(); await p.getByRole('button', { name: /^Kites/ }).first().click(); await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor(); await shot('10-dark'); assert(await p.evaluate(() => { const m = document.querySelector('main'); return m.scrollWidth <= m.clientWidth })); await lesson('Reading 1'); await p.locator('.textLayer span').first().waitFor(); await shot('23-dark-pdf'); if (PART === 'work') { await week(2, 'Homework 2'); await p.getByText('17 of 20 points').waitFor(); await shot('34-dark-graded') } assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) })
  assert.deepEqual(errors, [])
  console.log(`all ${PART} steps passed`)
} finally { await app.close(); fake.stop(); rmSync(dir, { recursive: true, force: true }) }
