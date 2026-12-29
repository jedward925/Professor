import { _electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import electron from 'electron'
import { start } from './fake.ts'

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
  const step = async (n, f) => { try { await f(); console.log('ok   ' + n) } catch (e) { await shot('failure'); console.log('FAIL ' + n); throw e } }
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
    await btn('Take this course').click(); await p.getByLabel('First day').fill(await p.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 9); return d.toLocaleDateString('en-CA') })); await shot('05-take')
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
  })
  await step('writes a formula, and the video gets out of the way of the window', async () => {
    await notes.press('End'); await p.keyboard.press('Enter'); await btn('Formula').click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(200); assert.equal((await pane()).on, false)
    await btn('Fraction').click(); await p.getByRole('dialog').getByRole('textbox').fill('L = \\frac{1}{2} \\rho v^2 S C_L'); await p.locator('.preview .katex').waitFor(); const f = await p.getByRole('dialog').boundingBox(); assert(Math.abs(f.x + f.width / 2 - 640) < 3); await shot('12-formula'); await btn('Add formula').click()
    await notes.locator('.katex').first().waitFor(); await p.waitForTimeout(200); assert.equal((await pane()).on, true)
  })
  await step('makes a card at a moment in the video', async () => {
    await p.getByRole('radio', { name: 'Cards' }).click(); await btn('New card').click(); await p.getByText('From Lecture 1: Lift 1, 12:34').waitFor()
    await p.getByRole('textbox', { name: 'Question' }).fill('What gives a kite lift?'); await p.getByRole('textbox', { name: 'Answer' }).fill('Turning moving air'); await shot('13-card'); await btn('Save card').click(); await p.locator('.cards li', { hasText: 'What gives a kite lift?' }).waitFor()
  })
  await step('remembers the note and the place in the video', async () => { await openCourse(); assert.equal(await pane(), null); await lesson('Lecture 1'); await notes.getByText('Lift comes from turning air').waitFor(); await notes.locator('.katex').first().waitFor(); assert.match((await web('1')).url, /start=754/) })
  await step('reads a PDF, highlights it and makes a blank', async () => {
    await lesson('Reading 1'); const line = p.locator('[data-page="1"] .textLayer span', { hasText: 'The line pulls' }); await line.waitFor(); assert.equal(await pane(), null)
    const b = await line.boundingBox(); await p.mouse.move(b.x + 1, b.y + b.height / 2); await p.mouse.down(); await p.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 6 }); await p.mouse.up()
    await btn('Highlight in green').waitFor(); await shot('14-pdf'); await btn('Highlight in green').click(); await p.locator('.inks .green').waitFor()
    await p.mouse.click(b.x + 40, b.y + b.height / 2); await btn('Make a card').click(); const s = p.getByRole('textbox', { name: 'Sentence' }); await s.getByText('The line pulls the kite').waitFor()
    await btn('Save card').click(); await p.getByText('Select the words to hide, then press Hide.').last().waitFor()
    await s.dblclick({ position: { x: 24, y: 16 } }); await p.getByRole('button', { name: 'Hide' }).click(); await s.getByText('{{c1::').waitFor(); await btn('Save card').click(); await p.locator('.cards li', { hasText: 'The line pulls' }).waitFor()
    await p.locator('.pages').evaluate(e => { e.scrollTop = e.querySelector('[data-page="3"]').offsetTop + 20 }); await p.waitForTimeout(1100); await openCourse(); await lesson('Reading 1'); await p.getByText('3 of 3').waitFor(); await p.locator('.inks .green').waitFor({ state: 'attached' })
  })
  await step('reads a web page, quotes it and follows its PDF link', async () => {
    await openCourse(); await p.locator('details').nth(1).locator('summary').click(); await p.locator('.items').getByRole('button', { name: 'Reading 2', exact: true }).click()
    await web('getSelection().selectAllChildren(document.querySelector("#one"))'); await btn('Add to notes').click(); await notes.getByText('A longer tail adds drag').waitFor(); await shot('15-page')
    await web('document.querySelector("#more").click()'); await btn('Back to the page').waitFor(); await p.getByText('1 of 3').waitFor(); await p.waitForTimeout(200); assert.equal((await pane()).on, false); await btn('Back to the page').click(); await p.waitForTimeout(300); assert.equal((await pane()).on, true)
  })
  await step('keeps the answers shut until the work is done', async () => {
    await openCourse(); const hw = p.locator('.items > li', { hasText: 'Homework 1' })
    await hw.getByText('Official answers open when you finish').waitFor(); assert.equal(await hw.getByRole('button', { name: 'Official answers' }).count(), 0)
    await hw.getByRole('button', { name: 'Homework 1', exact: true }).click(); await p.getByText('The official answers open when you mark this as done.').waitFor(); await btn('Mark as done').click(); await p.getByRole('tab', { name: 'Official answers' }).click(); await p.locator('.textLayer span', { hasText: 'sol1.pdf, page 1' }).waitFor(); await shot('16-answers')
    await p.getByRole('button', { name: 'Open in browser' }).click(); await p.waitForTimeout(200); assert.deepEqual(opened, ['https://kites.example.edu/kites/sol1.pdf'])
  })
  await step('reviews cards from the keyboard', async () => {
    await btn('Back to The Physics of Kites').click(); await nav('Today'); await p.getByText('2 cards to review').waitFor(); await btn('Review').click()
    await p.getByText('What gives a kite lift?').waitFor(); await p.keyboard.press('Space'); await p.getByText('Turning moving air').waitFor(); await shot('17-review'); await p.keyboard.press('4')
    await p.locator('.cloze', { hasText: '[...]' }).waitFor(); await p.keyboard.press('Meta+z'); await p.getByText('What gives a kite lift?').waitFor(); await p.keyboard.press('Space'); await p.keyboard.press('4'); await p.locator('.cloze').waitFor(); await p.keyboard.press('Space'); await shot('18-blank'); await p.keyboard.press('4'); await p.getByText('You are caught up').waitFor(); await shot('19-done')
  })
  await step('lists cards and notes and finds them', async () => {
    await nav('Cards'); await p.getByText('Nothing to review').waitFor(); await shot('20-cards'); await p.getByLabel('Search cards').fill('turning'); await p.getByText('What gives a kite lift?').waitFor(); assert.equal(await p.locator('.line').count(), 1)
    await p.locator('.line button').click(); await p.getByRole('dialog').getByRole('button', { name: 'Delete card' }).click(); await p.getByText('No card matches').waitFor(); await btn('Undo').click(); await p.getByText('What gives a kite lift?').waitFor()
    await nav('Notes'); await p.getByText('Lift comes from turning air').waitFor(); await p.getByText('A longer tail').waitFor(); await p.locator('.notes .katex').first().waitFor(); await shot('21-notes'); await p.getByLabel('Search notes').fill('tail'); await p.waitForFunction(() => document.querySelectorAll('.notes article').length === 1); await btn('Open lesson').click(); await p.locator('.desk').waitFor(); await btn('Back to The Physics of Kites').click()
  })
  await step('sends a reminder', async () => { await btn('Settings').click(); await p.getByLabel('New cards each day').fill('15'); await btn('Send one now').click(); await p.getByText('Reminder sent').waitFor(); assert.match(said.join(''), /would remind \d things? to catch up on/); await shot('22-reminders') })
  await step('shows the week on Today', async () => { await p.getByRole('navigation').getByRole('button', { name: 'Today' }).click(); await p.getByRole('heading', { name: 'To catch up on' }).waitFor(); await p.getByRole('heading', { name: 'This week' }).waitFor(); await p.getByText('No real one exists').waitFor(); await shot('07-today') })
  await step('shifts the schedule', async () => { await p.getByRole('navigation').getByRole('button', { name: 'Courses' }).click(); await p.locator('.line > button').first().click(); await btn('Shift my schedule').click(); await shot('08-shift'); await btn('Shift').click(); await p.getByText('Schedule shifted').waitFor(); assert.equal(await p.getByText('Was due').count(), 0) })
  await step('leaves a course and undoes it', async () => { await btn('Leave course').click(); await p.getByRole('dialog').getByRole('button', { name: 'Leave course' }).click(); await p.getByText('not taking any courses').waitFor(); await btn('Undo').click(); await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor() })
  await step('explains a refusal', async () => { await search('refuse me'); await p.getByText('Claude declined to help').waitFor() })
  await step('dark, small window', async () => { await btn('Settings').click(); await p.getByRole('radio', { name: 'Light' }).click(); await p.waitForFunction(() => !matchMedia('(prefers-color-scheme: dark)').matches); await p.getByRole('radio', { name: 'Dark' }).click(); await p.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches); await shot('09-dark-settings'); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(820, 700)); await p.getByRole('navigation').getByRole('button', { name: 'Find a course' }).click(); await p.getByRole('button', { name: /^Kites/ }).click(); await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor(); await shot('10-dark'); assert(await p.evaluate(() => { const m = document.querySelector('main'); return m.scrollWidth <= m.clientWidth })); await lesson('Reading 1'); await p.locator('.textLayer span').first().waitFor(); await shot('23-dark-pdf'); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) })
  assert.deepEqual(errors, [])
  console.log('all steps passed')
} finally { await app.close(); fake.stop(); rmSync(dir, { recursive: true, force: true }) }
