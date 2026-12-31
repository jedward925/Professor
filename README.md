# Professor

A Mac app for learning any subject the way a school teaches it. You type what you want to learn, and Professor finds real courses, textbooks, homework and exams that are already online, then arranges them into a week-by-week syllabus.

This is an early version. It covers the whole path from finding a course to confirming a grade, and it has been tested far more with made-up courses than with a full term of real study.

## What it does

- **Find a course.** Type any subject, from linear algebra to bread baking. An AI model searches for university courses, open textbooks and lecture series, and Professor opens each page itself and counts what is there: videos, readings, homework sets and exams. Pages that do not exist are dropped.
- **Says what is missing.** Each option lists its gaps, such as a course with no exams or no published answers, and what you should already know before you start. Professor does not set up a course, or spend anything on it, until you have ticked everything it expects you to know.
- **Builds a syllabus.** Choose a first day, your hours a week and a length. Scheduled items link to the real pages they come from. When a course publishes how it is graded, those weights are used. When it does not, the AI suggests weights and the app says so.
- **Real material first.** When nothing real exists for a needed assignment, the syllabus marks the gap, and each course shows what share of it is real. Only for those gaps can the app write an assignment, and it is always labeled as written by AI.
- **Supplements.** Press Supplements on a course, and Professor searches for real videos and articles that tell the story behind each week, such as how a discovery was made. It opens every link before showing it. They are optional and never count toward your progress or grade. You can take notes beside them and remove any you do not like. With Claude this is expected to cost 20 to 75 cents a course.
- **Answers stay shut.** The official answers appear once you turn the work in or mark it as done.
- **Dashboard.** A card for each course with your week, progress and next lesson, beside a list of what is due this week, what you still have to catch up on, and recent grades. Nothing is marked down for being late, and you can shift a whole schedule forward.

## Studying

- **Watch and read inside the app.** Lectures, web pages and PDFs open beside your notes. Videos and PDFs remember where you stopped.
- **Rough notes.** Each lesson has its own note, saved as you type. Press `/` for headings, checklists, toggles, tables, callouts, pictures, code and formulas, or `@` to link a lesson, page, course or book. Drag a line by its handle to move it. Tab and Shift-Tab indent any line or bullet, including the first. In a video, `/time` links to the moment you are watching.
- **Highlights.** Select text in a PDF to highlight it, make a card from it, or add it to your notes. On a web page you can make cards and add to notes.
- **Flashcards.** You write the cards, as a question and answer or as a sentence with blanks. Professor brings each one back shortly before you are likely to forget it, using the [FSRS](https://github.com/open-spaced-repetition/ts-fsrs) schedule. It does not write cards for you.
- **Reminders.** One notification a day, at the time you choose, when something is due or a card needs review. Professor has to be running, and it can start when you log in.

## The notebook

- **One page for each week.** Your rough notes, PDF highlights and anything you wrote from memory are on one side, and a clean page is on the other. Drag a piece across or press its arrow, and it keeps a link to the lesson it came from. Your rough notes are never changed.
- **Memory first.** Before the week's rough notes open, Professor asks what you remember. You can skip it, or turn it off in Settings.
- **Check my page.** When you press it, Claude compares your page with that week's rough notes and lists what is missing or looks wrong. It does not rewrite anything. This is expected to cost 5 to 10 cents each time.
- **Quick thoughts.** Press Control-Option-N in any app while Professor is running to save a thought, then file it under a course, a book or the list of things you want to learn.
- **Copies you can open anywhere.** Choose a folder in Settings, and Professor keeps your notes there as Markdown files.

## What to learn next

- **After a course.** Professor suggests courses that go deeper, put the subject to use, or sit next to it. With Claude this is expected to cost 3 to 5 cents, once per finished course. A full course search runs only when you choose a suggestion and start it.
- **Books worth buying.** Suggested books are looked up in Open Library and dropped if they are not found. Each shows its public rating, how many readers rated it, and any of your courses or search results that assign it.
- **Knowledge map.** Your courses and books are drawn by subject, with lines between the ones that connect and a list of subjects next to what you know.
- **Weak spots.** Questions you missed and cards you keep forgetting are grouped by week, with the lesson to go back to.
- **Want to learn.** Save subjects for later. Courses you have finished count when a new course asks what you already know.

Command-K searches everything, and the dashboard has a button that takes you back to where you stopped.

## Books

- **Add a book** you have read, are reading or want to read, by its title, author or ISBN, or by hand. The cover, author, year and description come from [Open Library](https://openlibrary.org), and the library's own shelf number decides its subject. This part is free and needs no AI.
- **Cataloged with AI.** When an AI is connected, it checks the subject, picks topics, and links the book to related courses and books of yours. With Claude this is expected to cost about two cents a book. You can change anything it chose.
- **What you learned.** Write as many notes as you like for each book, with the page or chapter. Search covers titles, authors, topics and your notes.

## Turning in work

- **Type it or photograph it.** Answer in the app, or work on paper and add photos, including the ones an iPhone takes. PDFs, documents, code and recordings can be added too.
- **Graded against the official answers.** Professor compares your work with the professor's own answer key and suggests a grade, question by question, with your answer beside the official one. When no key was published, it says so.
- **You decide the grade.** Nothing counts until you confirm it, and you can change any score. Without an AI, you compare the work yourself and enter a score.
- **Learn from mistakes.** Turn a missed question into a flashcard, or follow a link back to the lesson that covers it. You can do any assignment again.
- **Timed exams.** The exam stays shut until you start the clock, and notes and cards close while you take it. Going over time is never marked down.
- **A grade for the course.** Confirmed grades add up using the course's weights. There is no GPA and no transcript.

Suggested grades can be wrong, most often with messy handwriting. Recordings are kept with your work but cannot be graded by the AI.

## Where the material comes from

Professor links to material and does not host it. It knows the layout of MIT OpenCourseWare, OpenStax and YouTube playlists, and reads other sites as ordinary web pages. Each source keeps its own license and terms. Counts come from reading the pages, so a site with an unusual layout can be counted wrong.

## Which AI it uses

You choose in Settings.

- **Claude Opus 5.6**, through your own API key from the [Claude Platform](https://platform.claude.com), which bills your account. This is separate from a Claude subscription. In testing, finding courses for a subject was estimated at $0.34 to $0.60, and building a syllabus at about $0.30. Settings shows an estimate of what you have spent. Professor stops before a monthly limit, which is $10 unless you change it. Web search has to be turned on in your Claude Platform account.
- **Inkling 2 Mini**, a free model that runs on your Mac through [Ollama](https://ollama.com). It needs no key or account, a 19 GB download, and works best with 32 GB of memory. This option is new and has been tested much less than Claude. By default it searches MIT OpenCourseWare, Open Yale Courses, OpenStax, the Open Textbook Library, Wikiversity and Wikibooks, which cover most school subjects and few hobbies or trades. With a key from an Ollama account it can search the whole web.

## Install

You need a Mac with Apple silicon, macOS 14 or later, and [Node.js](https://nodejs.org) 24 or later.

```sh
git clone https://github.com/jedward925/Professor.git
cd Professor
npm install
npm run package
```

Then move `release/mac-arm64/Professor.app` to your Applications folder, open it, and choose an AI in Settings.

## Your data

Your courses are stored on your Mac. A backup is saved every day and the last 30 are kept. When you look for a course, the subject goes to the MIT course catalog, and Professor opens the course pages it finds. With Claude, the subject, your level, the list of materials, your hours a week, and any work you ask it to grade go to Anthropic. With the free model all of that stays on your Mac, and only its searches go out, to the free catalogs or to Ollama if you added a search key. When you look up a book, what you type goes to Open Library, and Claude receives the book's details and the titles of your other books and courses. The names of your courses can also go to Open Library, to find their subject. Suggestions send Claude the titles of your courses, their weeks, your books and your saved subjects, and the suggested titles go to Open Library. PDFs you open are saved on your Mac so they open faster next time. Lectures and web pages load from their own sites, which can see your visit as in any browser. Check my page sends Claude that week's page and rough notes, and only when you press it. Apart from that, notes, highlights, cards and what you write about books stay on your Mac. If you choose a folder for copies and that folder syncs to a cloud service, the copies go there too. Keys are encrypted by macOS.

## Development

```sh
npm start        # build and open
npm test         # unit tests
npm run build && npm run e2e   # walk through the app in a hidden window, with a stand-in for the AI
```
