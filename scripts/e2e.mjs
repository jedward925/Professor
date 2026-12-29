import { _electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import electron from 'electron'
import { start } from './fake.ts'

const dir = mkdtempSync(join(tmpdir(), 'professor-e2e-')), fake = await start(), errors = [], opened = []
mkdirSync('shots', { recursive: true })
const app = await _electron.launch({ executablePath: electron, args: ['.'], colorScheme: 'no-override', env: { ...process.env, PROFESSOR_TEST: '1', PROFESSOR_DIR: dir, PROFESSOR_API: fake.url, PROFESSOR_WEB: fake.url + '/web?u=' } })
app.process().stdout.on('data', d => { for (const m of String(d).matchAll(/would open (\S+)/g)) opened.push(m[1]) })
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
  await step('keeps the answers shut until the work is done', async () => {
    const hw = p.locator('.items > li', { hasText: 'Homework 1' })
    await hw.getByText('Official answers open when you finish').waitFor(); assert.equal(await hw.getByRole('link', { name: 'Official answers' }).count(), 0)
    await hw.getByRole('checkbox').click(); await hw.locator('input:checked').waitFor(); await hw.getByRole('link', { name: 'Official answers' }).click(); await p.waitForTimeout(200)
    assert.deepEqual(opened, ['https://kites.example.edu/kites/sol1.pdf'])
  })
  await step('shows the week on Today', async () => { await p.getByRole('navigation').getByRole('button', { name: 'Today' }).click(); await p.getByRole('heading', { name: 'To catch up on' }).waitFor(); await p.getByRole('heading', { name: 'This week' }).waitFor(); await p.getByText('No real one exists').waitFor(); await shot('07-today') })
  await step('shifts the schedule', async () => { await p.getByRole('navigation').getByRole('button', { name: 'Courses' }).click(); await p.locator('.line > button').first().click(); await btn('Shift my schedule').click(); await shot('08-shift'); await btn('Shift').click(); await p.getByText('Schedule shifted').waitFor(); assert.equal(await p.getByText('Was due').count(), 0) })
  await step('leaves a course and undoes it', async () => { await btn('Leave course').click(); await p.getByRole('dialog').getByRole('button', { name: 'Leave course' }).click(); await p.getByText('not taking any courses').waitFor(); await btn('Undo').click(); await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor() })
  await step('explains a refusal', async () => { await search('refuse me'); await p.getByText('Claude declined to help').waitFor() })
  await step('dark, small window', async () => { await btn('Settings').click(); await p.getByRole('radio', { name: 'Light' }).click(); await p.waitForFunction(() => !matchMedia('(prefers-color-scheme: dark)').matches); await p.getByRole('radio', { name: 'Dark' }).click(); await p.waitForFunction(() => matchMedia('(prefers-color-scheme: dark)').matches); await shot('09-dark-settings'); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(820, 700)); await p.getByRole('navigation').getByRole('button', { name: 'Find a course' }).click(); await p.getByRole('button', { name: /^Kites/ }).click(); await p.getByRole('heading', { name: 'The Physics of Kites' }).waitFor(); await shot('10-dark'); assert(await p.evaluate(() => { const m = document.querySelector('main'); return m.scrollWidth <= m.clientWidth })) })
  assert.deepEqual(errors, [])
  console.log('all steps passed')
} finally { await app.close(); fake.stop(); rmSync(dir, { recursive: true, force: true }) }
