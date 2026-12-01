# ClassLog 🎙️

**A voice-first student observation log for school teachers.**

After class, a teacher speaks a short note like *"Ravi ko fractions mein dikkat hai, he forgets to find the common denominator"*. ClassLog works out the student, topic, specific mistake, severity and follow-up, reads it back for confirmation, and adds a row to that student's own sheet. No typing and no API keys.

Built for teachers of grades 5–10 in India who handle classes of 40–60 students, mix English, Hindi and a regional language in one sentence, and record notes on a phone in a noisy staffroom.

---

## Run it (one command)

```bash
docker compose up --build
```

Then open **http://localhost:8080** in **Chrome or Edge** and allow the microphone.

Without Compose:

```bash
docker build -t classlog . && docker run --rm -p 8080:80 classlog
```

- No secret keys, no `.env` and no external services to set up.
- Sample data (10 students in class 8B and 3 notes) loads on first open, so the demo works right away.
- The microphone works on `localhost` or any HTTPS address. To test on a phone, use the live link (GitHub Pages / Vercel) or open the app through an HTTPS tunnel.

Without Docker: `npx serve public -l 8080` (or any static file server pointed at `public/`).

Run the parser tests: `node test/run.js`

---

## Try this voice flow

Tap the big mic once. ClassLog then listens hands-free until you say "done".

| You say | ClassLog says |
|---|---|
| "Class 8B, maths" | "Class 8B, Maths. Ready." |
| "Ravi struggled with adding fractions, forgot common denominator, needs extra practice" | "Ravi Kumar, roll 14. Fractions. Forgot common denominator. Save?" |
| "change topic to decimals" | "Changed. … Save?" |
| "save" | "Saved." |
| "Priya and Aman both mixed up area and perimeter" → "yes" | Saves **two rows**, one per student |
| "Ravine forgot to carry over" | "Did you mean Ravin Das or Ravi Kumar?" |
| "Kabir forgot the formula for area" | "I don't have a student named Kabir. Add as new, or pick from the list?" |
| "forgot to put the decimal point" | "Which student was this about?" (it does not guess) |
| "Arjun ko integers mein bahut dikkat hai, minus sign baar baar galat karta hai" → "haan" | Severity is **Serious**, and the reply comes back in Hindi |
| "undo" / "delete that" | Removes the last saved note, or discards the current draft |
| "done" | "7 notes saved for 6 students." and the session list is shown |
| "What problems does Ravi have?" | Answers aloud and shows a table |
| "Who struggled with fractions this week?" | Lists the students and their notes |
| "Most common mistakes" | Class-level summary |

Every reply is also shown on screen as text, and every step has a tap button as backup (Save, Delete, pick a student). A text box is there for browsers without speech input.

---

## Features mapped to the brief

| Requirement | How ClassLog does it |
|---|---|
| Voice-first, big mic | One large mic button starts a hands-free loop: listen → understand → speak back → listen again |
| Roster setup (typed, one time) | ⚙ → add students, paste lines `Name, Roll, Section, nick1/nick2`, or upload a CSV. Nicknames and alternate spellings are stored |
| Extraction | On-device parser (`public/js/nlu.js`) finds students, subject, topic (60+ school topics), the specific mistake, severity (Minor / Needs practice / Serious) and follow-up |
| Confirm before saving | Nothing is saved until the teacher says "save" / "yes" / "haan" or taps Save |
| Edit by voice | "change topic / student / mistake / severity / follow-up to …", "undo", "delete that" |
| Multiple students | "Priya and Aman both …" creates one row per student |
| Accents | Names are matched by **sound**, not spelling (b/v, w/v, sh/s, aspirates, vowel length), and nicknames are included |
| Similar names | Close candidates trigger "Did you mean A or B?", answered by voice ("Ravin Das", "the first one", "doosra") |
| Mixed languages | Hinglish in Latin or Devanagari script. Saves the **original words** plus a **clean English version** |
| Reply language | Replies in Hindi or English, matching the language the teacher last used |
| Background noise | If speech confidence is low: "I couldn't hear that clearly, please repeat." It is **never saved automatically**, and the audio is kept under "Unclear" for replay |
| Unknown student | "Add as new, or pick from the list?" |
| Incomplete note | Asks one specific question: "Which student was this about?" or "What mistake did Ravi make in fractions?" |
| No internet | The mic records audio locally. Notes are marked **Pending** and processed when the connection returns. The app shell works offline (service worker) |
| Audio replay | Each note keeps its voice clip (▶ on every row) |
| Student sheets | Columns: Date, Subject, Topic, Mistake, Severity, Follow-up, Original voice note |
| Export | **Excel**: one sheet per student, plus "All notes" and "Class summary". **CSV**: all notes or one student |
| Class view | Most common mistakes and topics for this week, this month or all time |
| Privacy | All data stays in the teacher's browser (localStorage + IndexedDB). No server and no accounts. Teachers can delete a note, a student, or all data |
| Three screens | Record · Review · Student Sheets (plus ⚙ roster) |

---

## How it works

```
mic ──► Web Speech API (en-IN / hi-IN / regional) ──► transcript + confidence
                                                         │
                         ┌───────────────────────────────┘
                         ▼
           nlu.js (runs in the browser, no keys)
   commands · Devanagari→Latin · sound-based name match
   topic dictionary · mistake / follow-up spans · severity
   Hinglish → English rewrite
                         │
                         ▼
        conversation state (confirm · disambiguate · ask)
                         │
         speechSynthesis reply + same text on screen
                         │
                         ▼
     localStorage (roster, notes) + IndexedDB (audio clips)
                         │
                         ▼
        Student Sheets · Review · Excel/CSV export
```

- **Speech to text:** the browser's built-in Web Speech API, so no API key is needed. Chrome sends audio to its speech service (Google) for transcription. ClassLog stores nothing on any server.
- **Understanding:** deterministic rules plus fuzzy phonetic matching, so results are explainable and the app runs offline once the text is available.
- **Tech:** plain HTML, CSS and JavaScript with no build step. SheetJS is vendored for Excel export. Served by nginx in Docker.

## Project structure

```
public/
  index.html        three screens + settings
  css/styles.css    mobile-first, high contrast
  js/nlu.js         language understanding (also runs in Node for tests)
  js/store.js       local storage + audio store
  js/app.js         voice loop, conversation, screens, export
  sw.js             offline app shell
  vendor/xlsx.full.min.js
test/run.js         parser tests
Dockerfile · docker-compose.yml · nginx.conf
```

## Known limits (prototype)

- Live voice input needs Chrome or Edge (desktop or Android). Safari's support varies. Typing always works.
- The browser can recognise one language setting at a time. The default **English (India)** handles Hinglish well. Regional languages can be selected in ⚙, but the topic dictionary is English/Hindi first.
- Offline clips are transcribed when the connection returns: newer Chrome transcribes the clip directly, and older versions play it back through the speaker. Teachers can always replay the clip and say the note again.
- The parser uses rules, not an LLM. It covers common classroom phrasing well, and the confirmation step catches the rest.

## Success test

Five observations in under two minutes without touching the keyboard. Each one is a single sentence plus "save" (about 10–15 seconds per note), all in one hands-free session.

## License

MIT
