# Professor

A Mac app for learning any subject the way a school teaches it. You type what you want to learn, and Professor finds real courses, textbooks, homework and exams that are already online, then arranges them into a week-by-week syllabus.

This is an early version. Finding courses, building a syllabus, studying, notes, flashcards and reminders work. Turning in work and grading are not built yet.

## What it does

- **Find a course.** Type any subject, from linear algebra to bread baking. Claude searches for university courses, open textbooks and lecture series, and Professor opens each page itself and counts what is there: videos, readings, homework sets and exams. Pages that do not exist are dropped.
- **Says what is missing.** Each option lists its gaps, such as a course with no exams or no published answers, and what you should already know before you start.
- **Builds a syllabus.** Choose a first day, your hours a week and a length. Scheduled items link to the real pages they come from. When a course publishes how it is graded, those weights are used. When it does not, Claude suggests weights and the app says so.
- **Real material first.** When nothing real exists for a needed assignment, the syllabus marks the gap, and each course shows what share of it is real. This version does not write the missing assignments.
- **Answers stay shut.** The official answers appear once you mark the work as done.
- **Today.** What is due this week and what you still have to catch up on, across all your courses. Nothing is marked down for being late, and you can shift a whole schedule forward.

## Studying

- **Watch and read inside the app.** Lectures, web pages and PDFs open beside your notes. Videos and PDFs remember where you stopped.
- **Notes.** Each lesson has its own note, saved as you type, with formulas and highlights. While a video plays, one button adds a link to that moment.
- **Highlights.** Select text in a PDF to highlight it, make a card from it, or add it to your notes. On a web page you can make cards and add to notes.
- **Flashcards.** You write the cards, as a question and answer or as a sentence with blanks. Professor brings each one back shortly before you are likely to forget it, using the [FSRS](https://github.com/open-spaced-repetition/ts-fsrs) schedule. It does not write cards for you.
- **Reminders.** One notification a day, at the time you choose, when something is due or a card needs review. Professor has to be running, and it can start when you log in.

## Where the material comes from

Professor links to material and does not host it. It knows the layout of MIT OpenCourseWare, OpenStax and YouTube playlists, and reads other sites as ordinary web pages. Each source keeps its own license and terms. Counts come from reading the pages, so a site with an unusual layout can be counted wrong.

## What it costs

Professor uses Claude Opus 5.6 through your own API key from the [Claude Platform](https://platform.claude.com), which bills your account. This is separate from a Claude subscription. In testing, finding courses for a subject was estimated at $0.34 to $0.60, and building a syllabus at about $0.30. Settings shows an estimate of what you have spent. Web search has to be turned on in your Claude Platform account.

## Install

You need a Mac with Apple silicon, macOS 14 or later, and [Node.js](https://nodejs.org) 24 or later.

```sh
git clone https://github.com/jedward925/Professor.git
cd Professor
npm install
npm run package
```

Then move `release/mac-arm64/Professor.app` to your Applications folder, open it, and paste your API key in Settings.

## Your data

Your courses are stored on your Mac. A backup is saved every day and the last 30 are kept. When you look for a course, the subject and your level go to Claude, the subject goes to the MIT course catalog, and Professor opens the course pages it finds. When you build a syllabus, the list of materials, your level and your hours a week go to Claude. PDFs you open are saved on your Mac so they open faster next time. Lectures and web pages load from their own sites, which can see your visit as in any browser. Notes, highlights and cards never leave your Mac. Your API key is encrypted by macOS.

## Development

```sh
npm start        # build and open
npm test         # unit tests
npm run build && npm run e2e   # walk through the app in a hidden window, with a stand-in for Claude
```
